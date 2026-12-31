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
	const shards = opts.ps.env('VEX_TEST_SHARDS');
	if (shards) {
		args.push('-e', `VEX_TEST_SHARDS=${shards}`);
	}
	// Run the mounted shard runner inside the container so full runs fan out across parallel
	// `bun test` workers without rebuilding or invalidating cached Docker images.
	args.push(
		'--entrypoint',
		'bun',
		image,
		'packages/vex/run-test-shards.ts',
		...testArgs,
	);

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
 * Content hash of `Dockerfile` and the vexml-relevant build-context files it `COPY`s
 * (fonts, config, copied workspace manifests, and the slice of `package.json` / `bun.lock`
 * reachable from those copied workspaces). Source edits and unrelated mono project
 * dependency changes never invalidate this hash.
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
	const sources = dockerfileCopySources(dockerfileText);
	const copiedWorkspaces = new Set<string>();
	const catalogRefs = new Set<string>();
	const fileBytes = new Map<string, Uint8Array | null>();

	for (const rel of sources) {
		const full = join(root, rel);
		const bytes = (await fs.exists(full)) ? await fs.readBytes(full) : null;
		fileBytes.set(rel, bytes);
		if (rel === 'package.json') {
			copiedWorkspaces.add('');
		} else if (rel.endsWith('/package.json')) {
			copiedWorkspaces.add(rel.slice(0, -'/package.json'.length));
		}
		if (bytes && (rel === 'package.json' || rel.endsWith('/package.json'))) {
			collectCatalogRefs(bytes, catalogRefs);
		}
	}

	for (const rel of sources) {
		hash.update(`${rel}\0`);
		const bytes = fileBytes.get(rel) ?? null;
		if (!bytes) {
			hash.update('missing\0');
			continue;
		}
		let normalized = bytes;
		if (rel === 'bun.lock') {
			normalized = scopedLockfileBytes(bytes, copiedWorkspaces, catalogRefs);
		} else if (rel === 'package.json') {
			normalized = scopedRootManifestBytes(bytes, catalogRefs);
		}
		hash.update(`${normalized.length}\0`);
		hash.update(normalized);
	}
	return hash.digest('hex').slice(0, 12);
}

const DEP_FIELDS = [
	'dependencies',
	'devDependencies',
	'optionalDependencies',
	'peerDependencies',
] as const;

function collectCatalogRefs(bytes: Uint8Array, refs: Set<string>): void {
	let parsed: unknown;
	try {
		parsed = JSON.parse(new TextDecoder().decode(bytes));
	} catch {
		return;
	}
	if (!isRecord(parsed)) {
		return;
	}
	for (const field of DEP_FIELDS) {
		const deps = parsed[field];
		if (!isRecord(deps)) {
			continue;
		}
		for (const [name, version] of Object.entries(deps)) {
			if (typeof version === 'string' && version.startsWith('catalog:')) {
				refs.add(name);
			}
		}
	}
}

function scopedRootManifestBytes(
	bytes: Uint8Array,
	catalogRefs: ReadonlySet<string>,
): Uint8Array {
	let parsed: unknown;
	try {
		parsed = JSON.parse(new TextDecoder().decode(bytes));
	} catch {
		return bytes;
	}
	if (!isRecord(parsed) || !isRecord(parsed.workspaces)) {
		return bytes;
	}
	const catalog = parsed.workspaces.catalog;
	if (!isRecord(catalog)) {
		return bytes;
	}
	const filteredCatalog = pickSorted(catalog, catalogRefs);
	const scoped = {
		...parsed,
		workspaces: {
			...parsed.workspaces,
			catalog: filteredCatalog,
		},
	};
	return new TextEncoder().encode(canonicalJson(scoped));
}

function scopedLockfileBytes(
	bytes: Uint8Array,
	copiedWorkspaces: ReadonlySet<string>,
	catalogRefs: ReadonlySet<string>,
): Uint8Array {
	let parsed: unknown;
	try {
		parsed = Bun.JSONC.parse(new TextDecoder().decode(bytes));
	} catch {
		return bytes;
	}
	if (
		!isRecord(parsed) ||
		!isRecord(parsed.workspaces) ||
		!isRecord(parsed.packages)
	) {
		return bytes;
	}
	const allWorkspaces = parsed.workspaces;
	const allPackages = parsed.packages;
	const selectedWorkspaces: Record<string, unknown> = {};
	const queue: string[] = [];
	const seenPackages = new Set<string>();
	const seenWorkspaces = new Set<string>();

	const enqueueWorkspace = (wsKey: string) => {
		if (seenWorkspaces.has(wsKey) || !(wsKey in allWorkspaces)) {
			return;
		}
		seenWorkspaces.add(wsKey);
		const entry = allWorkspaces[wsKey];
		selectedWorkspaces[wsKey] = entry;
		if (!isRecord(entry)) {
			return;
		}
		for (const field of DEP_FIELDS) {
			const deps = entry[field];
			if (!isRecord(deps)) {
				continue;
			}
			for (const dep of Object.keys(deps)) {
				queue.push(dep);
			}
		}
	};

	for (const wsKey of copiedWorkspaces) {
		enqueueWorkspace(wsKey);
	}

	// Bun stores hoisted-conflict overrides under `<parent>/<dep>`, which must travel with their parent.
	const nestedByParent = new Map<string, string[]>();
	for (const key of Object.keys(allPackages)) {
		const slash = key.startsWith('@')
			? key.indexOf('/', key.indexOf('/') + 1)
			: key.indexOf('/');
		if (slash > 0) {
			const parent = key.slice(0, slash);
			const list = nestedByParent.get(parent);
			if (list) {
				list.push(key);
			} else {
				nestedByParent.set(parent, [key]);
			}
		}
	}

	const selectedPackages: Record<string, unknown> = {};
	while (queue.length > 0) {
		const key = queue.pop();
		if (!key || seenPackages.has(key) || !(key in allPackages)) {
			continue;
		}
		seenPackages.add(key);
		const entry = allPackages[key];
		selectedPackages[key] = entry;

		const nested = nestedByParent.get(key);
		if (nested) {
			for (const child of nested) {
				queue.push(child);
			}
		}

		if (Array.isArray(entry)) {
			const spec = entry[0];
			if (typeof spec === 'string') {
				const wsIdx = spec.indexOf('@workspace:');
				if (wsIdx >= 0) {
					enqueueWorkspace(spec.slice(wsIdx + '@workspace:'.length));
				}
			}
			const meta = entry[2];
			if (isRecord(meta)) {
				for (const field of DEP_FIELDS) {
					const deps = meta[field];
					if (!isRecord(deps)) {
						continue;
					}
					for (const dep of Object.keys(deps)) {
						queue.push(dep);
						const scopedDep = `${key}/${dep}`;
						if (scopedDep in allPackages) {
							queue.push(scopedDep);
						}
					}
				}
			}
		}
	}

	const scoped: Record<string, unknown> = {
		lockfileVersion: parsed.lockfileVersion,
		configVersion: parsed.configVersion,
		overrides: parsed.overrides,
		patchedDependencies: parsed.patchedDependencies,
		trustedDependencies: parsed.trustedDependencies,
		workspaces: selectedWorkspaces,
		packages: selectedPackages,
	};
	if (isRecord(parsed.catalog)) {
		scoped.catalog = pickSorted(parsed.catalog, catalogRefs);
	}
	return new TextEncoder().encode(canonicalJson(scoped));
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pickSorted(
	source: Record<string, unknown>,
	keys: ReadonlySet<string>,
): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const key of [...keys].sort()) {
		if (key in source) {
			out[key] = source[key];
		}
	}
	return out;
}

function canonicalJson(value: unknown): string {
	if (Array.isArray(value)) {
		return `[${value.map(canonicalJson).join(',')}]`;
	}
	if (isRecord(value)) {
		const entries = Object.keys(value)
			.sort()
			.filter((k) => value[k] !== undefined)
			.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`);
		return `{${entries.join(',')}}`;
	}
	return JSON.stringify(value);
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
