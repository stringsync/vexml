import { describe, expect, it } from 'bun:test';
import { dirname } from 'node:path';
import { MemoryLogger } from 'core/log';
import { FakeFs, FakePs } from 'core/system/testing';
import { dockerfileCopySources, envHash, test } from './test';

describe('dockerfileCopySources', () => {
	it('extracts build-context COPY sources across continuations and skips --from', () => {
		expect(dockerfileCopySources(MONO_DOCKERFILE)).toEqual([
			'bun.lock',
			'bunfig.toml',
			'core/packages/core/package.json',
			'package.json',
			'vexml/packages/integration/package.json',
			'vexml/packages/vex/fonts/SourceSans3-Light.ttf',
			'vexml/packages/vex/fonts/SourceSans3-Regular.ttf',
			'vexml/packages/vexml/package.json',
		]);
	});
});

describe('envHash', () => {
	it('changes on Dockerfile, font, lockfile, or manifest edits, but not source edits', async () => {
		const { fs, root, vexmlDir } = await setup('mono');
		const baseline = await envHash(fs, root, vexmlDir);
		expect(baseline).toMatch(/^[0-9a-f]{12}$/);

		// Source-only edit does not invalidate the hash.
		await writeFile(
			fs,
			`${vexmlDir}/packages/vexml/index.ts`,
			'export const v = 1;',
		);
		expect(await envHash(fs, root, vexmlDir)).toBe(baseline);

		await writeFile(
			fs,
			`${vexmlDir}/packages/vexml/package.json`,
			'{"name":"@stringsync/vexml","version":"2.0.0"}',
		);
		const afterManifest = await envHash(fs, root, vexmlDir);
		expect(afterManifest).not.toBe(baseline);

		await writeFile(fs, '/mono/bun.lock', 'lock-v2');
		const afterLock = await envHash(fs, root, vexmlDir);
		expect(afterLock).not.toBe(afterManifest);

		await writeFile(
			fs,
			`${vexmlDir}/packages/vex/fonts/SourceSans3-Regular.ttf`,
			'font-regular-v2',
		);
		const afterFont = await envHash(fs, root, vexmlDir);
		expect(afterFont).not.toBe(afterLock);

		await writeFile(
			fs,
			`${vexmlDir}/Dockerfile`,
			`${MONO_DOCKERFILE}\n# changed`,
		);
		expect(await envHash(fs, root, vexmlDir)).not.toBe(afterFont);
	});

	it('ignores unrelated mono workspaces and catalog entries in bun.lock and root package.json', async () => {
		const { fs, root, vexmlDir } = await setup('mono');
		await writeFile(
			fs,
			'/mono/package.json',
			JSON.stringify({
				workspaces: {
					packages: ['*/packages/*'],
					catalog: {
						zod: '^4.4.3',
						'unrelated-ui': '^1.0.0',
					},
				},
			}),
		);
		await writeFile(
			fs,
			`${vexmlDir}/packages/vexml/package.json`,
			JSON.stringify({
				name: '@stringsync/vexml',
				dependencies: { vexflow: '5.12.0', zod: 'catalog:' },
			}),
		);
		interface LockVariants {
			unrelatedVersion: string;
			vexflowTransitiveVersion: string;
			unrelatedCatalogVersion: string;
		}
		const lockOf = (variants: LockVariants) =>
			JSON.stringify({
				lockfileVersion: 2,
				configVersion: 1,
				catalog: {
					zod: '^4.4.3',
					'unrelated-ui': variants.unrelatedCatalogVersion,
				},
				workspaces: {
					'': { name: 'mono' },
					'core/packages/core': { name: 'core' },
					'vexml/packages/vexml': {
						name: '@stringsync/vexml',
						dependencies: { vexflow: '5.12.0', zod: 'catalog:' },
					},
					'vexml/packages/integration': { name: '@vexml/integration' },
					'sound2score/packages/web': {
						name: '@sound2score/web',
						dependencies: { 'unrelated-pkg': variants.unrelatedVersion },
					},
				},
				packages: {
					vexflow: [
						'vexflow@5.12.0',
						'',
						{ dependencies: { 'vexflow-sub': '^1.0.0' } },
						'sha-vf',
					],
					'vexflow-sub': [
						`vexflow-sub@${variants.vexflowTransitiveVersion}`,
						'',
						{},
						'sha-sub',
					],
					zod: ['zod@4.4.3', '', {}, 'sha-zod'],
					'unrelated-pkg': [
						`unrelated-pkg@${variants.unrelatedVersion}`,
						'',
						{},
						'sha-unrel',
					],
				},
			});

		await writeFile(
			fs,
			'/mono/bun.lock',
			lockOf({
				unrelatedVersion: '1.0.0',
				vexflowTransitiveVersion: '1.0.0',
				unrelatedCatalogVersion: '^1.0.0',
			}),
		);
		const base = await envHash(fs, root, vexmlDir);

		await writeFile(
			fs,
			'/mono/package.json',
			JSON.stringify({
				workspaces: {
					packages: ['*/packages/*'],
					catalog: {
						zod: '^4.4.3',
						'unrelated-ui': '^2.0.0',
					},
				},
			}),
		);
		await writeFile(
			fs,
			'/mono/bun.lock',
			lockOf({
				unrelatedVersion: '2.0.0',
				vexflowTransitiveVersion: '1.0.0',
				unrelatedCatalogVersion: '^2.0.0',
			}),
		);
		expect(await envHash(fs, root, vexmlDir)).toBe(base);

		await writeFile(
			fs,
			'/mono/bun.lock',
			lockOf({
				unrelatedVersion: '2.0.0',
				vexflowTransitiveVersion: '1.0.1',
				unrelatedCatalogVersion: '^2.0.0',
			}),
		);
		expect(await envHash(fs, root, vexmlDir)).not.toBe(base);
	});
});

describe('test', () => {
	it('reuses the cached env-hashed image without calling docker build', async () => {
		const { ps, opts, fs, root, vexmlDir } = await setup('mono');
		const hash = await envHash(fs, root, vexmlDir);
		const tag = `vexml-tests:env-${hash}`;

		await test(opts);

		const ran = calls(ps);
		expect(ran).toEqual([
			`docker image inspect ${tag}`,
			expect.stringContaining(
				` --entrypoint bun ${tag} packages/vex/run-test-shards.ts --timeout 30000`,
			),
		]);
		expect(ran.some((call) => call.startsWith('docker build'))).toBe(false);
		expect(ran.some((call) => call.startsWith('docker image rm'))).toBe(false);
	});

	it('builds the env-hashed image from the mono root on cache miss and keeps it cached', async () => {
		const { ps, opts, fs, root, vexmlDir } = await setup('mono');
		const hash = await envHash(fs, root, vexmlDir);
		const tag = `vexml-tests:env-${hash}`;
		ps.simulate(async () =>
			ps.getCalls().at(-1)?.startsWith('docker image inspect ') ? 1 : 0,
		);

		await test(opts);

		const [inspect, build, run] = calls(ps);
		expect(inspect).toBe(`docker image inspect ${tag}`);
		expect(build).toBe(`docker build -q -t ${tag} -f Dockerfile /mono`);
		expect(run).toEndWith(
			` --entrypoint bun ${tag} packages/vex/run-test-shards.ts --timeout 30000`,
		);
		expect(calls(ps)).toHaveLength(3);
	});

	it('builds from its own root in a mirror on cache miss', async () => {
		const { ps, opts, fs, root, vexmlDir } = await setup('mirror');
		const hash = await envHash(fs, root, vexmlDir);
		const tag = `vexml-tests:env-${hash}`;
		ps.simulate(async () =>
			ps.getCalls().at(-1)?.startsWith('docker image inspect ') ? 1 : 0,
		);

		await test(opts);

		const [, build] = calls(ps);
		expect(build).toBe(`docker build -q -t ${tag} -f Dockerfile /mirror`);
	});

	it('propagates test failures without deleting the cached image', async () => {
		const { ps, opts } = await setup('mono');
		ps.simulate(async () =>
			ps.getCalls().at(-1)?.startsWith('docker run ') ? 1 : 0,
		);

		await expect(test(opts)).rejects.toThrow('tests failed');
		expect(calls(ps).some((call) => call.startsWith('docker image rm'))).toBe(
			false,
		);
	});

	it('runs the shared tag with source mounts when VEX_TEST_SKIP_BUILD is set', async () => {
		const { ps, opts } = await setup('mono');
		ps.setEnv({ VEX_TEST_SKIP_BUILD: '1' });

		await test(opts);

		const ran = calls(ps);
		expect(ran).toHaveLength(1);
		expect(ran[0]).toContain('-v /mono/vexml:/app/vexml:ro');
		expect(ran[0]).toEndWith(
			' --entrypoint bun vexml-tests packages/vex/run-test-shards.ts --timeout 30000',
		);
	});

	it('mounts mono source read-only, preserves package node_modules, and keeps integration outputs writable', async () => {
		const { ps, opts } = await setup('mono');
		await test(opts);

		const run = calls(ps)[1];
		expect(run).toContain('--ipc=host');
		expect(run).toContain(
			'-v /mono/tsconfig.base.json:/app/tsconfig.base.json:ro',
		);
		expect(run).toContain(
			'-v /mono/core/packages/core:/app/core/packages/core:ro',
		);
		expect(run).toContain(
			'-v /mono/mdom/packages/mdom:/app/mdom/packages/mdom:ro',
		);
		expect(run).toContain('-v /mono/vexml:/app/vexml:ro');

		expect(run).toContain('-v /app/core/packages/core/node_modules');
		expect(run).toContain('-v /app/mdom/packages/mdom/node_modules');
		expect(run).toContain('-v /app/vexml/packages/integration/node_modules');
		expect(run).toContain('-v /app/vexml/packages/vexml/node_modules');

		const base = '/mono/vexml/packages/integration';
		const target = '/app/vexml/packages/integration';
		expect(run).toContain(
			`-v ${base}/__screenshots__:${target}/__screenshots__`,
		);
		expect(run).toContain(`-v ${base}/__diffs__:${target}/__diffs__`);
		expect(run).toContain(`-v ${base}/__marks__:${target}/__marks__`);
		expect(run).not.toContain(`-v ${base}:`);
	});

	it('mounts mirror packages read-only without shadowing /app/vexml/node_modules', async () => {
		const { ps, opts } = await setup('mirror');
		await test(opts);

		const run = calls(ps)[1];
		expect(run).toContain(
			'-v /mirror/tsconfig.base.json:/app/vexml/tsconfig.base.json:ro',
		);
		expect(run).toContain('-v /mirror/bunfig.toml:/app/vexml/bunfig.toml:ro');
		expect(run).toContain('-v /mirror/Dockerfile:/app/vexml/Dockerfile:ro');
		expect(run).toContain(
			'-v /mirror/Dockerfile.dockerignore:/app/vexml/Dockerfile.dockerignore:ro',
		);
		expect(run).toContain('-v /mirror/packages:/app/vexml/packages:ro');
		expect(run).not.toContain('-v /mirror:/app/vexml');

		expect(run).toContain('-v /app/vexml/packages/core/node_modules');
		expect(run).toContain('-v /app/vexml/packages/integration/node_modules');
		expect(run).toContain('-v /app/vexml/packages/vexml/node_modules');

		const base = '/mirror/packages/integration';
		const target = '/app/vexml/packages/integration';
		expect(run).toContain(
			`-v ${base}/__screenshots__:${target}/__screenshots__`,
		);
		expect(run).toContain(`-v ${base}/__diffs__:${target}/__diffs__`);
		expect(run).toContain(`-v ${base}/__marks__:${target}/__marks__`);
	});

	it('forwards pattern, update, clean, and VEX_TEST_SHARDS into the container', async () => {
		const { ps, opts, fs, root, vexmlDir } = await setup('mono');
		const hash = await envHash(fs, root, vexmlDir);
		const tag = `vexml-tests:env-${hash}`;
		ps.setEnv({ VEX_TEST_SHARDS: '3' });

		await test({
			...opts,
			update: true,
			clean: true,
			pattern: 'stem_length',
		});

		const run = calls(ps)[1];
		expect(run).toContain('-e UPDATE_SCREENSHOTS=1');
		expect(run).toContain('-e CLEANUP_ORPHANED_SCREENSHOTS=1');
		expect(run).toContain('-e VEX_TEST_SHARDS=3');
		expect(run).toEndWith(
			` --entrypoint bun ${tag} packages/vex/run-test-shards.ts --timeout 30000 -t stem_length`,
		);
	});
});

/** What ran after the Docker check, which every run makes first. */
function calls(ps: FakePs) {
	return ps.getCalls().filter((call) => call !== 'docker info');
}

/** Writes a file and creates its parent directories so FakeFs.readdir sees it. */
async function writeFile(fs: FakeFs, file: string, content: string) {
	await fs.mkdir(dirname(file));
	await fs.write(file, content);
}

const MONO_DOCKERFILE = [
	'FROM mcr.microsoft.com/playwright:v1.61.1-jammy',
	'COPY vexml/packages/vex/fonts/SourceSans3-Regular.ttf \\',
	'\tvexml/packages/vex/fonts/SourceSans3-Light.ttf /usr/share/fonts/truetype/vexml/',
	'COPY --from=oven/bun:1 /usr/local/bin/bun /usr/local/bin/bun',
	'COPY package.json bun.lock bunfig.toml ./',
	'COPY core/packages/core/package.json core/packages/core/',
	'COPY vexml/packages/vexml/package.json vexml/packages/vexml/',
	'COPY vexml/packages/integration/package.json vexml/packages/integration/',
	'RUN bun install --frozen-lockfile',
].join('\n');

const MIRROR_DOCKERFILE = [
	'FROM mcr.microsoft.com/playwright:v1.61.1-jammy',
	'COPY packages/vex/fonts/SourceSans3-Regular.ttf /usr/share/fonts/truetype/vexml/',
	'COPY --from=oven/bun:1 /usr/local/bin/bun /usr/local/bin/bun',
	'COPY package.json bunfig.toml ./',
	'COPY packages/core/package.json packages/core/',
	'COPY packages/vexml/package.json packages/vexml/',
	'COPY packages/integration/package.json packages/integration/',
	'RUN bun install',
].join('\n');

async function setup(mode: 'mono' | 'mirror' = 'mono') {
	const fs = new FakeFs();
	const ps = new FakePs();
	const vexmlDir = mode === 'mono' ? '/mono/vexml' : '/mirror';
	const root = mode === 'mono' ? '/mono' : '/mirror';
	ps.setCwd(vexmlDir);

	if (mode === 'mono') {
		await writeFile(
			fs,
			'/mono/package.json',
			'{"workspaces":["*/packages/*"]}',
		);
		await writeFile(fs, '/mono/bun.lock', 'lock-v1');
		await writeFile(fs, '/mono/bunfig.toml', '[install]\nlinker = "isolated"');
		await writeFile(
			fs,
			'/mono/core/packages/core/package.json',
			'{"name":"core"}',
		);
		await writeFile(
			fs,
			'/mono/mdom/packages/mdom/package.json',
			'{"name":"mdom"}',
		);
		await writeFile(fs, `${vexmlDir}/Dockerfile`, MONO_DOCKERFILE);
		await writeFile(
			fs,
			`${vexmlDir}/packages/vex/fonts/SourceSans3-Regular.ttf`,
			'font-regular',
		);
		await writeFile(
			fs,
			`${vexmlDir}/packages/vex/fonts/SourceSans3-Light.ttf`,
			'font-light',
		);
		await writeFile(
			fs,
			`${vexmlDir}/packages/vexml/package.json`,
			'{"name":"@stringsync/vexml"}',
		);
		await writeFile(
			fs,
			`${vexmlDir}/packages/integration/package.json`,
			'{"name":"@vexml/integration"}',
		);
	} else {
		await writeFile(
			fs,
			'/mirror/package.json',
			'{"workspaces":["packages/*"]}',
		);
		await writeFile(fs, '/mirror/bunfig.toml', '[test]');
		await writeFile(fs, `${vexmlDir}/Dockerfile`, MIRROR_DOCKERFILE);
		await writeFile(
			fs,
			`${vexmlDir}/packages/vex/fonts/SourceSans3-Regular.ttf`,
			'font-regular',
		);
		await writeFile(
			fs,
			`${vexmlDir}/packages/core/package.json`,
			'{"name":"core"}',
		);
		await writeFile(
			fs,
			`${vexmlDir}/packages/vexml/package.json`,
			'{"name":"@stringsync/vexml"}',
		);
		await writeFile(
			fs,
			`${vexmlDir}/packages/integration/package.json`,
			'{"name":"@vexml/integration"}',
		);
	}

	return {
		ps,
		fs,
		root,
		vexmlDir,
		opts: {
			update: false,
			clean: false,
			log: new MemoryLogger(),
			fs,
			ps,
		},
	};
}
