import { describe, expect, it } from 'bun:test';
import { MemoryLogger } from 'core/log';
import type { SpawnCaptureResult, SpawnOptions } from 'core/system';
import { FakeFs, FakePs } from 'core/system/testing';
import {
	buildDirectTelemetry,
	compareExclusive,
	EXCLUSIVE_ACTIVE_ENV,
	type ExclusiveTelemetry,
	formatExclusiveReport,
	isInsideExclusive,
	parseExclusiveOutput,
	runExclusive,
	writeReportWithTelemetry,
} from './perf-exclusive';

describe('isInsideExclusive', () => {
	it('returns true when VEXML_EXCLUSIVE_ACTIVE is set', async () => {
		const ps = new ExclusiveStubPs();
		ps.setEnv({ [EXCLUSIVE_ACTIVE_ENV]: '1' });
		expect(await isInsideExclusive(ps)).toBe(true);
	});

	it('returns true when an ancestor process is splates exclusive', async () => {
		const ps = new ExclusiveStubPs();
		ps.pid = 300;
		ps.setProcesses([
			{
				pid: 100,
				ppid: 1,
				pgid: 100,
				tpgid: 0,
				command: 'bun splates exclusive -- bun run.ts',
			},
			{ pid: 200, ppid: 100, pgid: 100, tpgid: 0, command: 'sh -c bun run.ts' },
			{ pid: 300, ppid: 200, pgid: 100, tpgid: 0, command: 'bun run.ts' },
		]);
		expect(await isInsideExclusive(ps)).toBe(true);
	});

	it('returns false outside any exclusive wrapper', async () => {
		const ps = new ExclusiveStubPs();
		ps.pid = 300;
		ps.setProcesses([
			{ pid: 100, ppid: 1, pgid: 100, tpgid: 0, command: 'zsh' },
			{ pid: 300, ppid: 100, pgid: 300, tpgid: 0, command: 'bun run.ts' },
		]);
		expect(await isInsideExclusive(ps)).toBe(false);
	});
});

describe('parseExclusiveOutput', () => {
	it('extracts the trailing splates exclusive JSON line and keeps prior benchmark output', () => {
		const json = JSON.stringify(cleanRawResult());
		const parsed = parseExclusiveOutput(`debussy: 320ms\n${json}\n`);
		expect(parsed).toEqual({
			output: 'debussy: 320ms',
			raw: cleanRawResult(),
		});
	});

	it('returns null when stdout has no valid exclusive verdict line', () => {
		expect(parseExclusiveOutput('just plain benchmark text\n')).toBeNull();
		expect(parseExclusiveOutput('{"hello":"world"}\n')).toBeNull();
	});
});

describe('runExclusive', () => {
	it('wraps a benchmark in splates exclusive --json and returns clean telemetry', async () => {
		const ps = new ExclusiveStubPs();
		const log = new MemoryLogger();
		ps.onSpawn('splates exclusive', () => ({
			exitCode: 0,
			stdout: `render complete\n${JSON.stringify(cleanRawResult())}\n`,
			stderr: '',
		}));

		const outcome = await runExclusive(['bun', 'profile.ts', 'run'], {
			label: 'vexml profile',
			dev: 'http://localhost:4310',
			ps,
			log,
		});

		expect(outcome.exitCode).toBe(0);
		expect(outcome.stdout).toBe('render complete');
		expect(outcome.telemetry).toMatchObject({
			wrapper: 'splates-exclusive',
			lease: 'lease-1',
			exclusive: true,
			state: 'released',
			verdict: 'clean',
			trustworthy: true,
		});
		expect(ps.recorded[0]?.argv).toEqual([
			'splates',
			'exclusive',
			'--json',
			'--label',
			'vexml profile',
			'--dev',
			'http://localhost:4310',
			'--',
			'bun',
			'profile.ts',
			'run',
		]);
		expect(ps.recorded[0]?.env?.[EXCLUSIVE_ACTIVE_ENV]).toBe('1');
	});

	it('marks contaminated governor verdicts inconclusive and untrustworthy', async () => {
		const ps = new ExclusiveStubPs();
		const log = new MemoryLogger();
		ps.onSpawn('splates exclusive', () => ({
			exitCode: 0,
			stdout: `${JSON.stringify(contaminatedRawResult())}\n`,
			stderr: '',
		}));

		const outcome = await runExclusive(['bun', 'profile.ts', 'run'], {
			label: 'vexml profile',
			ps,
			log,
		});

		expect(outcome.exitCode).toBe(0);
		expect(outcome.telemetry.verdict).toBe('inconclusive');
		expect(outcome.telemetry.trustworthy).toBe(false);
		expect(outcome.telemetry.runs[0]?.verdict.reasons[0]?.rule).toBe(
			'other-cpu',
		);
	});

	it('preserves normal-mode clean telemetry when exclusiveBenchmarks is off', async () => {
		const ps = new ExclusiveStubPs();
		const log = new MemoryLogger();
		const normalClean = { ...cleanRawResult(), exclusive: false };
		ps.onSpawn('splates exclusive', () => ({
			exitCode: 0,
			stdout: `${JSON.stringify(normalClean)}\n`,
			stderr: '',
		}));

		const outcome = await runExclusive(['bun', 'profile.ts', 'run'], {
			label: 'vexml profile',
			ps,
			log,
		});

		expect(outcome.telemetry.exclusive).toBe(false);
		expect(outcome.telemetry.verdict).toBe('clean');
		expect(outcome.telemetry.trustworthy).toBe(true);
		expect(formatExclusiveReport(outcome.telemetry)).toContain(
			'Governor verdict: CLEAN (normal mode; exclusiveBenchmarks off or governor not active)',
		);
	});

	it('does not re-run when splates exclusive already ran unjudged without a server', async () => {
		const ps = new ExclusiveStubPs();
		const log = new MemoryLogger();
		ps.onSpawn('splates exclusive', () => ({
			exitCode: 0,
			stdout: `done\n${JSON.stringify({
				lease: null,
				exclusive: false,
				state: 'unjudged',
				verdict: 'inconclusive',
				reasons: [
					{
						rule: 'no-telemetry',
						at: 1000,
						detail: 'no splates server gave a lease, so no telemetry was read',
					},
				],
				runs: [
					{
						arm: 'run',
						ms: 400,
						exitCode: 0,
						verdict: { verdict: 'inconclusive', reasons: [] },
					},
				],
				comparison: null,
			})}\n`,
			stderr: '',
		}));

		const outcome = await runExclusive(['bun', 'profile.ts', 'run'], {
			label: 'vexml profile',
			ps,
			log,
		});

		expect(ps.recorded).toHaveLength(1);
		expect(outcome.telemetry.verdict).toBe('inconclusive');
		expect(outcome.telemetry.trustworthy).toBe(false);
		expect(outcome.telemetry.reasons[0]?.rule).toBe('no-telemetry');
	});

	it('falls back to direct execution when splates binary is unavailable', async () => {
		const ps = new ExclusiveStubPs();
		const log = new MemoryLogger();
		let tick = 1000;
		ps.onSpawn('splates exclusive', () => {
			const error = new Error('Executable not found in $PATH: "splates"');
			(error as { code?: string }).code = 'ENOENT';
			throw error;
		});
		ps.onSpawn('bun profile.ts', () => {
			tick += 250;
			return { exitCode: 0, stdout: 'direct output\n', stderr: '' };
		});

		const outcome = await runExclusive(['bun', 'profile.ts', 'run'], {
			label: 'vexml profile',
			ps,
			log,
			now: () => tick,
		});

		expect(outcome.exitCode).toBe(0);
		expect(outcome.stdout).toBe('direct output\n');
		expect(outcome.telemetry).toMatchObject({
			wrapper: 'direct',
			lease: null,
			exclusive: false,
			state: 'unjudged',
			verdict: 'inconclusive',
			trustworthy: false,
			reasons: [{ rule: 'no-telemetry' }],
			runs: [{ arm: 'run', ms: 250, exitCode: 0 }],
		});
		expect(ps.recorded.map((entry) => entry.argv[0])).toEqual([
			'splates',
			'bun',
		]);
	});

	it('skips splates when direct is requested', async () => {
		const ps = new ExclusiveStubPs();
		const log = new MemoryLogger();
		ps.onSpawn('bun profile.ts', () => ({
			exitCode: 0,
			stdout: 'ok\n',
			stderr: '',
		}));

		const outcome = await runExclusive(['bun', 'profile.ts', 'run'], {
			label: 'vexml profile',
			direct: true,
			ps,
			log,
		});

		expect(ps.recorded.map((entry) => entry.argv[0])).toEqual(['bun']);
		expect(outcome.telemetry.wrapper).toBe('direct');
		expect(outcome.telemetry.verdict).toBe('inconclusive');
		expect(outcome.telemetry.trustworthy).toBe(false);
	});

	it('preserves drain-timeout verdict without re-running the benchmark', async () => {
		const ps = new ExclusiveStubPs();
		const log = new MemoryLogger();
		ps.onSpawn('splates exclusive', () => ({
			exitCode: 1,
			stdout: `${JSON.stringify({
				lease: 'lease-timeout',
				exclusive: true,
				state: 'inconclusive',
				verdict: 'inconclusive',
				reasons: [
					{
						rule: 'drain-timeout',
						at: 2000,
						detail: 'machine did not quiet within 10m',
					},
				],
				runs: [],
				comparison: null,
			})}\n`,
			stderr: '',
		}));

		const outcome = await runExclusive(['bun', 'profile.ts', 'run'], {
			label: 'vexml profile',
			ps,
			log,
		});

		expect(ps.recorded).toHaveLength(1);
		expect(outcome.exitCode).toBe(1);
		expect(outcome.telemetry.verdict).toBe('inconclusive');
		expect(outcome.telemetry.trustworthy).toBe(false);
		expect(outcome.telemetry.reasons[0]?.rule).toBe('drain-timeout');
	});
});

describe('compareExclusive', () => {
	it('rejects empty baseline or candidate commands', async () => {
		const ps = new ExclusiveStubPs();
		const log = new MemoryLogger();
		await expect(
			compareExclusive({ baseline: '', candidate: 'bun new', ps, log }),
		).rejects.toThrow('both --baseline and --candidate commands are required');
	});
	it('runs alternating baseline and candidate under one lease and persists report', async () => {
		const ps = new ExclusiveStubPs();
		const fs = new FakeFs();
		const log = new MemoryLogger();
		ps.onSpawn('splates exclusive', () => ({
			exitCode: 0,
			stdout: `${JSON.stringify(cleanComparisonRawResult())}\n`,
			stderr: '',
		}));

		const outcome = await compareExclusive({
			baseline: 'bun bench-old.ts',
			candidate: 'bun bench-new.ts',
			pairs: 1,
			label: 'debussy compare',
			output: '/tmp/compare.json',
			ps,
			log,
			fs,
		});

		expect(outcome.exitCode).toBe(0);
		expect(outcome.telemetry.verdict).toBe('clean');
		expect(outcome.telemetry.trustworthy).toBe(true);
		expect(ps.recorded[0]?.argv).toEqual([
			'splates',
			'exclusive',
			'--json',
			'--label',
			'debussy compare',
			'--baseline',
			'bun bench-old.ts',
			'--candidate',
			'bun bench-new.ts',
			'--pairs',
			'3',
		]);

		const persisted = JSON.parse(await fs.read('/tmp/compare.json')) as {
			verdict: string;
			trustworthy: boolean;
			pairs: number;
			governor: ExclusiveTelemetry;
		};
		expect(persisted.verdict).toBe('clean');
		expect(persisted.trustworthy).toBe(true);
		expect(persisted.pairs).toBe(3);
		expect(persisted.governor.comparison?.cleanPairs).toBe(3);
	});

	it('falls back to alternating direct runs marked inconclusive when splates is missing', async () => {
		const ps = new ExclusiveStubPs();
		const log = new MemoryLogger();
		let tick = 5000;
		ps.onSpawn('splates exclusive', () => ({
			exitCode: 127,
			stdout: '',
			stderr: 'splates: command not found',
		}));
		ps.onSpawn('sh -c old', () => {
			tick += 100;
			return { exitCode: 0, stdout: '', stderr: '' };
		});
		ps.onSpawn('sh -c new', () => {
			tick += 120;
			return { exitCode: 0, stdout: '', stderr: '' };
		});

		const outcome = await compareExclusive({
			baseline: 'old',
			candidate: 'new',
			pairs: 3,
			ps,
			log,
			now: () => tick,
		});

		expect(outcome.exitCode).toBe(0);
		expect(outcome.telemetry.wrapper).toBe('direct');
		expect(outcome.telemetry.verdict).toBe('inconclusive');
		expect(outcome.telemetry.trustworthy).toBe(false);
		expect(outcome.telemetry.runs.map((run) => run.arm)).toEqual([
			'baseline',
			'candidate',
			'baseline',
			'candidate',
			'baseline',
			'candidate',
		]);
		expect(outcome.telemetry.comparison).toMatchObject({
			verdict: 'inconclusive',
			pairs: 3,
			cleanPairs: 0,
		});
	});
});

describe('formatExclusiveReport', () => {
	it('formats clean comparisons with median diff, percentage, spread, and host telemetry', () => {
		const report = formatExclusiveReport({
			wrapper: 'splates-exclusive',
			...cleanComparisonRawResult(),
			trustworthy: true,
		});
		expect(report).toContain(
			'Governor verdict: CLEAN (exclusive lease lease-2)',
		);
		expect(report).toContain(
			'Host telemetry: other CPU mean 2%, peak 4%, over-10% 0% of samples; P-core share 98%',
		);
		expect(report).toContain(
			'Comparison: CLEAN (3/3 clean pairs), candidate -12ms median (-3.9%), spread -15 to -10 ms',
		);
		expect(report).toContain(
			'pair 1: baseline 310ms, candidate 298ms (-12ms) [clean]',
		);
	});

	it('flags inconclusive comparisons so contaminated runs are never filed as regressions', () => {
		const report = formatExclusiveReport({
			wrapper: 'splates-exclusive',
			lease: 'lease-3',
			exclusive: true,
			state: 'inconclusive',
			verdict: 'inconclusive',
			trustworthy: false,
			reasons: [],
			runs: contaminatedRawResult().runs,
			comparison: {
				verdict: 'inconclusive',
				reason: '2 of 3 pairs were clean; 3 are needed',
				pairs: 3,
				cleanPairs: 2,
				each: [
					{ clean: true, baselineMs: 300, candidateMs: 305, diffMs: 5 },
					{ clean: false, baselineMs: 300, candidateMs: 420, diffMs: 120 },
					{ clean: true, baselineMs: 302, candidateMs: 304, diffMs: 2 },
				],
				medianDiffMs: 3.5,
				medianRatio: 0.012,
				spread: { min: 2, max: 5 },
			},
		});
		expect(report).toContain(
			'Governor verdict: INCONCLUSIVE (do not report as a confirmed performance regression)',
		);
		expect(report).toContain(
			'Contamination [other-cpu]: other work CPU was over 10% in 20% of samples',
		);
		expect(report).toContain(
			'Comparison: INCONCLUSIVE (2/3 clean pairs; 2 of 3 pairs were clean; 3 are needed); do not file as a confirmed regression',
		);
		expect(report).toContain('[contaminated]');
	});
});

describe('writeReportWithTelemetry', () => {
	it('wraps array results.json and merges telemetry onto object reports', async () => {
		const fs = new FakeFs();
		const telemetry = buildDirectTelemetry(123, 0, { now: () => 2000 });

		await fs.write('/tmp/results.json', JSON.stringify([{ score: 'debussy' }]));
		await writeReportWithTelemetry('/tmp/results.json', telemetry, fs);
		const wrapped = JSON.parse(await fs.read('/tmp/results.json'));
		expect(wrapped).toEqual({
			verdict: 'inconclusive',
			trustworthy: false,
			governor: telemetry,
			results: [{ score: 'debussy' }],
		});

		await fs.write(
			'/tmp/cell.json',
			JSON.stringify({ score: 'debussy', renderCaptureMs: 310 }),
		);
		await writeReportWithTelemetry('/tmp/cell.json', telemetry, fs);
		const merged = JSON.parse(await fs.read('/tmp/cell.json'));
		expect(merged).toEqual({
			score: 'debussy',
			renderCaptureMs: 310,
			verdict: 'inconclusive',
			trustworthy: false,
			governor: telemetry,
		});
	});
});

class ExclusiveStubPs extends FakePs {
	readonly recorded: Array<{ argv: string[]; env?: Record<string, string> }> =
		[];
	private readonly spawnHandlers: Array<{
		prefix: string;
		handle: (argv: string[], opts?: SpawnOptions) => SpawnCaptureResult;
	}> = [];

	onSpawn(
		prefix: string,
		handle: (argv: string[], opts?: SpawnOptions) => SpawnCaptureResult,
	): void {
		this.spawnHandlers.push({ prefix, handle });
	}

	override async spawnCapture(
		argv: string[],
		opts?: SpawnOptions,
	): Promise<SpawnCaptureResult> {
		this.recorded.push({ argv: [...argv], env: opts?.env });
		await super.spawnCapture(argv, opts);
		const command = argv.join(' ');
		const match = this.spawnHandlers.find((handler) =>
			command.startsWith(handler.prefix),
		);
		if (match) {
			return match.handle(argv, opts);
		}
		return { exitCode: 0, stdout: '', stderr: '' };
	}
}

function cleanRawResult() {
	return {
		lease: 'lease-1',
		exclusive: true,
		state: 'released',
		verdict: 'clean' as const,
		reasons: [],
		runs: [
			{
				arm: 'run' as const,
				ms: 512,
				exitCode: 0,
				verdict: {
					verdict: 'clean' as const,
					reasons: [],
					samples: 5,
					summary: {
						other: { mean: 0.02, max: 0.04, overShare: 0 },
						performance: 0.99,
					},
				},
			},
		],
		comparison: null,
	};
}

function contaminatedRawResult() {
	return {
		lease: 'lease-9',
		exclusive: true,
		state: 'inconclusive',
		verdict: 'inconclusive' as const,
		reasons: [],
		runs: [
			{
				arm: 'run' as const,
				ms: 720,
				exitCode: 0,
				verdict: {
					verdict: 'inconclusive' as const,
					reasons: [
						{
							rule: 'other-cpu',
							at: 1005,
							detail: 'other work CPU was over 10% in 20% of samples',
						},
					],
					samples: 10,
					summary: {
						other: { mean: 0.14, max: 0.28, overShare: 0.2 },
						performance: 0.85,
					},
				},
			},
		],
		comparison: null,
	};
}

function cleanComparisonRawResult() {
	return {
		lease: 'lease-2',
		exclusive: true,
		state: 'released',
		verdict: 'clean' as const,
		reasons: [],
		runs: [
			{
				arm: 'baseline' as const,
				ms: 310,
				exitCode: 0,
				verdict: {
					verdict: 'clean' as const,
					reasons: [],
					samples: 3,
					summary: {
						other: { mean: 0.02, max: 0.04, overShare: 0 },
						performance: 0.98,
					},
				},
			},
			{
				arm: 'candidate' as const,
				ms: 298,
				exitCode: 0,
				verdict: {
					verdict: 'clean' as const,
					reasons: [],
					samples: 3,
					summary: {
						other: { mean: 0.02, max: 0.04, overShare: 0 },
						performance: 0.99,
					},
				},
			},
		],
		comparison: {
			verdict: 'clean' as const,
			reason: null,
			pairs: 3,
			cleanPairs: 3,
			each: [
				{ clean: true, baselineMs: 310, candidateMs: 298, diffMs: -12 },
				{ clean: true, baselineMs: 308, candidateMs: 293, diffMs: -15 },
				{ clean: true, baselineMs: 305, candidateMs: 295, diffMs: -10 },
			],
			medianDiffMs: -12,
			medianRatio: -0.039,
			spread: { min: -15, max: -10 },
		},
	};
}
