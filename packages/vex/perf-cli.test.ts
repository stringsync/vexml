import { describe, expect, it } from 'bun:test';
import { MemoryLogger } from 'core/log';
import type { SpawnCaptureResult, SpawnOptions } from 'core/system';
import { FakeFs, FakePs } from 'core/system/testing';
import { vex } from './vex';

describe('vex perf CLI exclusive integration', () => {
	it('wraps vex perf in splates exclusive and persists verdict with output', async () => {
		const fs = new FakeFs();
		const ps = new CliStubPs();
		const log = new MemoryLogger();
		ps.self = ['bun', '/repo/vexml/packages/vex/index.ts'];
		ps.args = ['perf', 'debussy', '--output', '/tmp/perf.json'];
		ps.onSpawn('splates exclusive', async () => {
			await fs.write(
				'/tmp/perf.json',
				JSON.stringify([
					{ name: 'debussy', cells: [{ ms: 310, size: '900x1200' }] },
				]),
			);
			return {
				exitCode: 0,
				stdout: `table output\n${JSON.stringify({
					lease: 'lease-42',
					exclusive: true,
					state: 'released',
					verdict: 'clean',
					reasons: [],
					runs: [
						{
							arm: 'run',
							ms: 350,
							exitCode: 0,
							verdict: {
								verdict: 'clean',
								reasons: [],
								samples: 2,
								summary: {
									other: { mean: 0.01, max: 0.02, overShare: 0 },
									performance: 0.99,
								},
							},
						},
					],
					comparison: null,
				})}\n`,
				stderr: '',
			};
		});

		await vex.run({ ps, fs, log, invocationDir: '/repo/vexml' });

		expect(ps.getExitCode()).toBe(0);
		expect(ps.recorded[0]).toEqual([
			'splates',
			'exclusive',
			'--json',
			'--label',
			'vex perf debussy',
			'--',
			'bun',
			'/repo/vexml/packages/vex/index.ts',
			'perf',
			'debussy',
			'--output',
			'/tmp/perf.json',
			'--direct',
		]);
		const saved = JSON.parse(await fs.read('/tmp/perf.json')) as {
			verdict: string;
			trustworthy: boolean;
			governor: { lease: string; exclusive: boolean };
			results: Array<{ name: string }>;
		};
		expect(saved.verdict).toBe('clean');
		expect(saved.trustworthy).toBe(true);
		expect(saved.governor).toMatchObject({
			lease: 'lease-42',
			exclusive: true,
		});
		expect(saved.results[0]?.name).toBe('debussy');
		expect(logText(log)).toContain(
			'Governor verdict: CLEAN (exclusive lease lease-42)',
		);
	});

	it('flags contaminated vex perf-compare output as inconclusive', async () => {
		const fs = new FakeFs();
		const ps = new CliStubPs();
		const log = new MemoryLogger();
		ps.args = [
			'perf-compare',
			'--baseline',
			'bun bench-a',
			'--candidate',
			'bun bench-b',
			'--pairs',
			'3',
			'--output',
			'/tmp/compare.json',
		];
		ps.onSpawn('splates exclusive', async () => ({
			exitCode: 0,
			stdout: `${JSON.stringify({
				lease: 'lease-7',
				exclusive: true,
				state: 'inconclusive',
				verdict: 'inconclusive',
				reasons: [
					{
						rule: 'thermal',
						at: 1234,
						detail: 'a thermal warning was recorded',
					},
				],
				runs: [],
				comparison: {
					verdict: 'inconclusive',
					reason: '1 of 3 pairs were clean; 3 are needed',
					pairs: 3,
					cleanPairs: 1,
					each: [
						{ clean: true, baselineMs: 100, candidateMs: 102, diffMs: 2 },
						{ clean: false, baselineMs: 100, candidateMs: 140, diffMs: 40 },
						{ clean: false, baselineMs: 101, candidateMs: 138, diffMs: 37 },
					],
					medianDiffMs: 2,
					medianRatio: 0.02,
					spread: { min: 2, max: 2 },
				},
			})}\n`,
			stderr: '',
		}));

		await vex.run({ ps, fs, log, invocationDir: '/repo/vexml' });

		expect(ps.getExitCode()).toBe(0);
		expect(logText(log)).toContain(
			'Governor verdict: INCONCLUSIVE (do not report as a confirmed performance regression)',
		);
		expect(logText(log)).toContain(
			'Contamination [thermal]: a thermal warning was recorded',
		);
		const saved = JSON.parse(await fs.read('/tmp/compare.json')) as {
			verdict: string;
			trustworthy: boolean;
		};
		expect(saved.verdict).toBe('inconclusive');
		expect(saved.trustworthy).toBe(false);
	});

	it('runs vex perf-compare directly when --direct is passed', async () => {
		const fs = new FakeFs();
		const ps = new CliStubPs();
		const log = new MemoryLogger();
		ps.args = [
			'perf-compare',
			'--baseline',
			'echo old',
			'--candidate',
			'echo new',
			'--direct',
		];

		await vex.run({ ps, fs, log, invocationDir: '/repo/vexml' });

		expect(ps.getExitCode()).toBe(0);
		expect(ps.recorded.map((argv) => argv.join(' '))).toEqual([
			'sh -c echo old',
			'sh -c echo new',
			'sh -c echo old',
			'sh -c echo new',
			'sh -c echo old',
			'sh -c echo new',
		]);
		expect(logText(log)).toContain(
			'Mode: direct fallback (no governor telemetry)',
		);
		expect(logText(log)).toContain('INCONCLUSIVE');
	});
});

class CliStubPs extends FakePs {
	readonly recorded: string[][] = [];
	private readonly spawnHandlers: Array<{
		prefix: string;
		handle: () => Promise<SpawnCaptureResult>;
	}> = [];

	onSpawn(prefix: string, handle: () => Promise<SpawnCaptureResult>): void {
		this.spawnHandlers.push({ prefix, handle });
	}

	override async spawnCapture(
		argv: string[],
		opts?: SpawnOptions,
	): Promise<SpawnCaptureResult> {
		this.recorded.push([...argv]);
		await super.spawnCapture(argv, opts);
		const command = argv.join(' ');
		const match = this.spawnHandlers.find((handler) =>
			command.startsWith(handler.prefix),
		);
		if (match) {
			return match.handle();
		}
		return { exitCode: 0, stdout: '', stderr: '' };
	}
}

function logText(log: MemoryLogger): string {
	return log.entries.map((entry) => String(entry.message)).join('\n');
}
