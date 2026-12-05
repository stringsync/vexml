import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import type { Logger } from 'core/log';
import type { Fs, Ps } from 'core/system';
import { type Clock, SystemClock } from 'core/time';
import { ensureDocker } from './docker';

export interface TestOptions {
	/* Rewrite the screenshot baselines from this run instead of diffing against them. */
	update: boolean;
	/* Delete baselines no test claims any more. */
	clean: boolean;
	/* Filter tests by name (bun's -t). */
	pattern?: string;
	log: Logger;
	fs: Fs;
	ps: Ps;
	/** Defaults to `SystemClock`. */
	clock?: Clock;
}

export async function test(opts: TestOptions) {
	// Tests run in Docker for stable baselines; docker-in-docker isn't supported.
	if (await opts.fs.exists('/.dockerenv')) {
		throw new Error('already running inside Docker');
	}
	// No dir: bun discovers every *.test.ts (unit in packages/vexml + integration), skipping
	// node_modules. bun's -t filters tests by name.
	// bunfig.toml has no test timeout key, so the flag is the only place to raise bun's 5s default.
	// The renders are CPU-bound, and CI runners and busy dev hosts are several times slower.
	const testArgs = [
		'--timeout',
		'30000',
		...(opts.pattern ? ['-t', opts.pattern] : []),
	];

	// A ship's mirror runs this with nobody there to start Docker Desktop.
	await ensureDocker(opts);
	const vexmlDir = opts.ps.cwd();
	const root = await workspaceRoot(opts.fs, vexmlDir);
	const image = await ensureImage(root, vexmlDir, opts);

	const args = [
		'run',
		'--rm',
		// Chromium needs more than Docker's 64MB default /dev/shm when rendering tall scores concurrently.
		'--ipc=host',
		'-e',
		'FORCE_COLOR=1',
		'-e',
		'I_AM_RUNNING_TESTS_USING_VEX_TEST=1',
	];

	await appendWorkspaceMounts(args, opts.fs, root, vexmlDir);

	// Writable host mounts for baselines, diffs, and marks inside the read-only source mount.
	// Each folder is made first so Docker neither fails on the read-only parent nor creates it
	// root-owned.
	for (const dir of MOUNTED_DIRS) {
		const hostDir = join(vexmlDir, 'packages/integration', dir);
		await opts.fs.mkdir(hostDir);
		args.push('-v', `${hostDir}:/app/vexml/packages/integration/${dir}`);
	}
	if (opts.update) {
		args.push('-e', 'UPDATE_SCREENSHOTS=1');
	}
	if (opts.clean) {
		args.push('-e', 'CLEANUP_ORPHANED_SCREENSHOTS=1');
	}
	// Anything after the image is forwarded to the container's test command.
	args.push(image, ...testArgs);

	const { exitCode } = await opts.ps.spawn(['docker', ...args]);
	if (exitCode !== 0) {
		throw new Error('tests failed');
	}
}

/** Integration folders the tests write (new baselines, diffs, marks), shared with the host. */
const MOUNTED_DIRS = ['__screenshots__', '__diffs__', '__marks__'];

const SHARED_TAG = 'vexml-tests';

/**
 * Mounts workspace source read-only at run time so editing source never rebuilds the Docker
 * image, while overlaying each installed package's `node_modules` with an anonymous volume
 * so the container keeps its Linux-installed dependencies (and never sees host symlinks).
 */
async function appendWorkspaceMounts(
	args: string[],
	fs: Fs,
	root: string,
	vexmlDir: string,
): Promise<void> {
	const isMirror = root === vexmlDir;
	const packages = await packageDirs(fs, join(vexmlDir, 'packages'));

	if (isMirror) {
		// In a mirror, /app/vexml/node_modules holds the root .bun store, so mount packages/
		// and top-level config files individually rather than shadowing /app/vexml.
		args.push(
			'-v',
			`${join(vexmlDir, 'tsconfig.base.json')}:/app/vexml/tsconfig.base.json:ro`,
			'-v',
			`${join(vexmlDir, 'bunfig.toml')}:/app/vexml/bunfig.toml:ro`,
			'-v',
			`${join(vexmlDir, 'Dockerfile')}:/app/vexml/Dockerfile:ro`,
			'-v',
			`${join(vexmlDir, 'Dockerfile.dockerignore')}:/app/vexml/Dockerfile.dockerignore:ro`,
			'-v',
			`${join(vexmlDir, 'packages')}:/app/vexml/packages:ro`,
		);
	} else {
		args.push(
			'-v',
			`${join(root, 'tsconfig.base.json')}:/app/tsconfig.base.json:ro`,
			'-v',
			`${join(root, 'core/packages/core')}:/app/core/packages/core:ro`,
			'-v',
			`${join(root, 'mdom/packages/mdom')}:/app/mdom/packages/mdom:ro`,
			'-v',
			`${vexmlDir}:/app/vexml:ro`,
		);
		// Ensure host mountpoints exist so runc never tries to mkdir inside a read-only mount.
		for (const rel of ['core/packages/core', 'mdom/packages/mdom']) {
			await fs.mkdir(join(root, rel, 'node_modules'));
			args.push('-v', `/app/${rel}/node_modules`);
		}
	}

	for (const pkg of packages) {
		await fs.mkdir(join(vexmlDir, 'packages', pkg, 'node_modules'));
		args.push('-v', `/app/vexml/packages/${pkg}/node_modules`);
	}
}

/**
 * Returns the cached dependency/environment image tag for the current Dockerfile, fonts,
 * lockfile, and manifests, building it only when that content hash is not yet in Docker.
 *
 * Keying the tag by environment hash also keeps concurrent worktrees safe: worktrees with
 * the same environment share one image (mounting their own source at run time), while
 * worktrees with different manifests get distinct tags and never collide.
 */
async function ensureImage(
	root: string,
	vexmlDir: string,
	opts: TestOptions,
): Promise<string> {
	// CI pre-builds the vexml-tests image with layer caching, then sets this to
	// reuse it instead of rebuilding from scratch every run.
	if (opts.ps.env('VEX_TEST_SKIP_BUILD')) {
		opts.log.info('Skipping build (VEX_TEST_SKIP_BUILD set)');
		return SHARED_TAG;
	}
	const hash = await envHash(opts.fs, root, vexmlDir);
	const tag = `${SHARED_TAG}:env-${hash}`;

	const { exitCode: found } = await opts.ps.spawnCapture([
		'docker',
		'image',
		'inspect',
		tag,
	]);
	if (found === 0) {
		opts.log.info(`Using cached image ${tag}`);
		return tag;
	}

	opts.log.info(`Building ${tag}...`);
	const clock = opts.clock ?? new SystemClock();
	const start = clock.now();
	// Captured, not inherited: a successful build says nothing worth the scroll,
	// and a failed one prints everything it swallowed.
	const { exitCode, stdout, stderr } = await opts.ps.spawnCapture([
		'docker',
		'build',
		// Prints only the image ID on stdout; errors still go to stderr.
		'-q',
		'-t',
		tag,
		'-f',
		'Dockerfile',
		root,
	]);
	if (exitCode !== 0) {
		opts.log.error(stdout + stderr);
		throw new Error('docker build failed');
	}
	opts.log.info(`Built in ${(clock.now().subtract(start).secs).toFixed(1)}s`);
	return tag;
}

/**
 * Content hash of `Dockerfile` and every build-context file it `COPY`s (fonts, lockfile,
 * root and workspace manifests). Source edits never change this hash.
 */
export async function envHash(
	fs: Fs,
	root: string,
	vexmlDir: string,
): Promise<string> {
	const hash = createHash('sha256');
	const dockerfilePath = join(vexmlDir, 'Dockerfile');
	let dockerfileText = '';
	if (await fs.exists(dockerfilePath)) {
		const bytes = await fs.readBytes(dockerfilePath);
		hash.update('Dockerfile\0');
		hash.update(`${bytes.length}\0`);
		hash.update(bytes);
		dockerfileText = new TextDecoder().decode(bytes);
	}
	for (const rel of dockerfileCopySources(dockerfileText)) {
		const full = join(root, rel);
		hash.update(`${rel}\0`);
		if (await fs.exists(full)) {
			const bytes = await fs.readBytes(full);
			hash.update(`${bytes.length}\0`);
			hash.update(bytes);
		} else {
			hash.update('missing\0');
		}
	}
	return hash.digest('hex').slice(0, 12);
}

/**
 * Sorted unique build-context source paths copied by shell-form `COPY` instructions in a
 * Dockerfile, ignoring multi-stage `COPY --from=...` instructions.
 */
export function dockerfileCopySources(dockerfile: string): string[] {
	const joined = dockerfile.replace(/\\\r?\n/g, ' ');
	const sources = new Set<string>();
	for (const rawLine of joined.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.startsWith('#')) {
			continue;
		}
		const match = /^COPY\s+(.+)$/i.exec(line);
		if (!match) {
			continue;
		}
		const tokens = match[1]?.trim().split(/\s+/) ?? [];
		if (tokens.some((token) => token.toLowerCase().startsWith('--from='))) {
			continue;
		}
		const paths = tokens.filter((token) => !token.startsWith('--'));
		// Last token is the destination path inside the image.
		for (const source of paths.slice(0, -1)) {
			sources.add(source);
		}
	}
	return [...sources].sort();
}

/** Sorted names of subdirectories under `packagesRoot` that contain a `package.json`. */
async function packageDirs(fs: Fs, packagesRoot: string): Promise<string[]> {
	if (!(await fs.exists(packagesRoot))) {
		return [];
	}
	const entries = (await fs.readdir(packagesRoot)).sort();
	const dirs: string[] = [];
	for (const entry of entries) {
		if (await fs.exists(join(packagesRoot, entry, 'package.json'))) {
			dirs.push(entry);
		}
	}
	return dirs;
}

/** The nearest directory at or above `from` whose package.json declares workspaces. */
async function workspaceRoot(fs: Fs, from: string): Promise<string> {
	for (let dir = from; ; dir = dirname(dir)) {
		try {
			const manifest = JSON.parse(await fs.read(`${dir}/package.json`));
			if (manifest.workspaces !== undefined) {
				return dir;
			}
		} catch {
			// No readable manifest here: keep climbing.
		}
		if (dirname(dir) === dir) {
			throw new Error(`no workspace above ${from}`);
		}
	}
}
