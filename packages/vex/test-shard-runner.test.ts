import { describe, expect, it } from 'bun:test';
import { dirname } from 'node:path';
import { MemoryLogger } from 'core/log';
import { FakeFs, FakePs } from 'core/system/testing';
import { FakeClock } from 'core/time/testing';
import { TestShardRunner } from './test-shard-runner';

describe('TestShardRunner.parseArgs', () => {
	it('parses timeout, pattern, and shards from argv and env', () => {
		expect(TestShardRunner.parseArgs(['--timeout', '45000'], '3')).toEqual({
			timeoutMs: 45000,
			shards: 3,
		});
		expect(
			TestShardRunner.parseArgs(
				['--timeout', '20000', '-t', 'repeats', '--shards', '2'],
				'4',
			),
		).toEqual({
			timeoutMs: 20000,
			pattern: 'repeats',
			shards: 2,
		});
		expect(TestShardRunner.parseArgs([], 'invalid')).toEqual({
			timeoutMs: 30000,
		});
	});
});

describe('TestShardRunner.planShards', () => {
	it('splits browser tests with LPT balancing and separates unit tests', () => {
		const runner = new TestShardRunner({
			fs: new FakeFs(),
			ps: new FakePs(),
			log: new MemoryLogger(),
			cpus: 12,
		});

		const shards = runner.planShards([
			{ file: 'packages/integration/heavy-a.test.ts', weight: 1000 },
			{ file: 'packages/integration/heavy-b.test.ts', weight: 900 },
			{ file: 'packages/integration/med-c.test.ts', weight: 500 },
			{ file: 'packages/integration/small-d.test.ts', weight: 200 },
			{ file: 'packages/renderer/playwright-tab.test.ts', weight: 300 },
			{ file: 'packages/vexml/score.test.ts', weight: 800 },
			{ file: 'packages/vex/test.test.ts', weight: 400 },
		]);

		const browser = shards.filter((s) => s.kind === 'browser');
		const unit = shards.filter((s) => s.kind === 'unit');
		expect(browser).toHaveLength(4);
		expect(browser.every((s) => s.tabPoolSize === 5)).toBe(true);
		expect(browser.flatMap((s) => s.files).sort()).toEqual([
			'packages/integration/heavy-a.test.ts',
			'packages/integration/heavy-b.test.ts',
			'packages/integration/med-c.test.ts',
			'packages/integration/small-d.test.ts',
			'packages/renderer/playwright-tab.test.ts',
		]);
		expect(unit).toHaveLength(2);
		expect(unit.flatMap((s) => s.files).sort()).toEqual([
			'packages/vex/test.test.ts',
			'packages/vexml/score.test.ts',
		]);
	});
});

describe('TestShardRunner.run', () => {
	it('runs a single bun test process when a pattern filter is given', async () => {
		const fs = new FakeFs();
		const ps = new FakePs();
		const log = new MemoryLogger();
		const runner = new TestShardRunner({ fs, ps, log, cpus: 12 });

		const exitCode = await runner.run({
			vexmlDir: '/app/vexml',
			timeoutMs: 30000,
			pattern: 'stem_length',
		});

		expect(exitCode).toBe(0);
		expect(ps.getCalls()).toEqual(['bun test --timeout 30000 -t stem_length']);
	});

	it('shards browser and unit tests in parallel, preserves active diffs, and cleans stale diffs once', async () => {
		const { fs, ps, log, runner } = await setupFixtureTree(12);
		await writeFile(
			fs,
			'/app/vexml/packages/integration/__diffs__/active.png',
			'diff-png',
		);
		await writeFile(
			fs,
			'/app/vexml/packages/integration/__diffs__/active.json',
			'{}',
		);
		await writeFile(
			fs,
			'/app/vexml/packages/integration/__diffs__/stale.png',
			'old-diff',
		);
		await writeFile(
			fs,
			'/app/vexml/packages/integration/__diffs__/stale.json',
			'{}',
		);

		ps.simulate(async () => {
			const call = ps.getCalls().at(-1) ?? '';
			const env = ps.getCallEnvs().at(-1);
			const statePath = env?.VEX_TEST_SHARD_STATE;
			if (statePath) {
				const isFirstBrowser = call.includes('a.test.ts');
				await writeFile(
					fs,
					statePath,
					JSON.stringify({
						seen: isFirstBrowser ? ['a.png'] : ['b.png'],
						seenDiffs: isFirstBrowser ? ['active.png'] : [],
						added: [],
						updated: [],
					}),
				);
			}
			return 0;
		});

		const exitCode = await runner.run({
			vexmlDir: '/app/vexml',
			timeoutMs: 30000,
			shards: 2,
		});

		expect(exitCode).toBe(0);
		const seenEnvs = ps.getCallEnvs();
		expect(seenEnvs.some((e) => e.VEX_TEST_SKIP_WARMUP === '1')).toBe(true);
		expect(seenEnvs.some((e) => e.VEX_TAB_POOL_SIZE !== undefined)).toBe(true);
		expect(
			await fs.exists('/app/vexml/packages/integration/__diffs__/active.png'),
		).toBe(true);
		expect(
			await fs.exists('/app/vexml/packages/integration/__diffs__/active.json'),
		).toBe(true);
		expect(
			await fs.exists('/app/vexml/packages/integration/__diffs__/stale.png'),
		).toBe(false);
		expect(
			await fs.exists('/app/vexml/packages/integration/__diffs__/stale.json'),
		).toBe(false);
		expect(
			log.entries.some((e) =>
				String(e.message).includes('removed stale diff stale.png'),
			),
		).toBe(true);
	});

	it('cleans orphaned screenshots using the merged union of seen baselines across all shards', async () => {
		const { fs, ps, log, runner } = await setupFixtureTree(8);
		ps.setEnv({ CLEANUP_ORPHANED_SCREENSHOTS: '1' });
		await writeFile(
			fs,
			'/app/vexml/packages/integration/__screenshots__/kept-a.png',
			'a',
		);
		await writeFile(
			fs,
			'/app/vexml/packages/integration/__screenshots__/kept-b.png',
			'b',
		);
		await writeFile(
			fs,
			'/app/vexml/packages/integration/__screenshots__/orphan.png',
			'x',
		);

		ps.simulate(async () => {
			const call = ps.getCalls().at(-1) ?? '';
			const statePath = ps.getCallEnvs().at(-1)?.VEX_TEST_SHARD_STATE;
			if (statePath) {
				let seen: string[] = [];
				if (call.includes('a.test.ts')) {
					seen = ['kept-a.png'];
				} else if (call.includes('b.test.ts')) {
					seen = ['kept-b.png'];
				}
				await writeFile(
					fs,
					statePath,
					JSON.stringify({ seen, seenDiffs: [], added: [], updated: [] }),
				);
			}
			return 0;
		});

		const exitCode = await runner.run({
			vexmlDir: '/app/vexml',
			timeoutMs: 30000,
			shards: 2,
		});

		expect(exitCode).toBe(0);
		expect(
			await fs.exists(
				'/app/vexml/packages/integration/__screenshots__/kept-a.png',
			),
		).toBe(true);
		expect(
			await fs.exists(
				'/app/vexml/packages/integration/__screenshots__/kept-b.png',
			),
		).toBe(true);
		expect(
			await fs.exists(
				'/app/vexml/packages/integration/__screenshots__/orphan.png',
			),
		).toBe(false);
		expect(
			log.entries.some((e) => String(e.message).includes('orphan.png')),
		).toBe(true);
	});

	it('skips orphan and stale-diff deletion when a shard exits without writing state', async () => {
		const { fs, ps, runner } = await setupFixtureTree(8);
		ps.setEnv({ CLEANUP_ORPHANED_SCREENSHOTS: '1' });
		await writeFile(
			fs,
			'/app/vexml/packages/integration/__screenshots__/kept.png',
			'a',
		);
		await writeFile(
			fs,
			'/app/vexml/packages/integration/__diffs__/existing.png',
			'd',
		);

		ps.simulate(async () => {
			const call = ps.getCalls().at(-1) ?? '';
			if (call.includes('a.test.ts')) {
				return 137;
			}
			const statePath = ps.getCallEnvs().at(-1)?.VEX_TEST_SHARD_STATE;
			if (statePath) {
				await writeFile(
					fs,
					statePath,
					JSON.stringify({ seen: [], seenDiffs: [], added: [], updated: [] }),
				);
			}
			return 0;
		});

		const exitCode = await runner.run({
			vexmlDir: '/app/vexml',
			timeoutMs: 30000,
			shards: 2,
		});

		expect(exitCode).toBe(1);
		expect(
			await fs.exists(
				'/app/vexml/packages/integration/__screenshots__/kept.png',
			),
		).toBe(true);
		expect(
			await fs.exists('/app/vexml/packages/integration/__diffs__/existing.png'),
		).toBe(true);
	});
});

async function setupFixtureTree(cpus: number) {
	const fs = new FakeFs();
	const ps = new FakePs();
	const log = new MemoryLogger();
	await writeFile(
		fs,
		'/app/vexml/packages/integration/a.test.ts',
		'x'.repeat(200),
	);
	await writeFile(
		fs,
		'/app/vexml/packages/integration/b.test.ts',
		'x'.repeat(180),
	);
	await writeFile(
		fs,
		'/app/vexml/packages/vexml/unit.test.ts',
		'x'.repeat(100),
	);
	const runner = new TestShardRunner({
		fs,
		ps,
		log,
		clock: new FakeClock(),
		cpus,
		tempDir: '/tmp',
	});
	return { fs, ps, log, runner };
}

async function writeFile(fs: FakeFs, file: string, content: string) {
	await fs.mkdir(dirname(file));
	await fs.write(file, content);
}
