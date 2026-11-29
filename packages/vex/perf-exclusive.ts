import { dirname } from 'node:path';
import type { Logger } from 'core/log';
import type { Fs, ProcessEntry, Ps, SpawnCaptureResult } from 'core/system';
import {
	buildUnjudgedTelemetry,
	type ComparisonPair,
	type ExclusiveTelemetry,
	parseExclusiveOutput,
	type RunTelemetry,
	toExclusiveTelemetry,
} from './perf-telemetry';

/** Environment variable set inside an exclusive run so nested commands do not re-acquire a lease. */
export const EXCLUSIVE_ACTIVE_ENV = 'VEXML_EXCLUSIVE_ACTIVE';

/** Minimum baseline-versus-candidate pairs required for a clean comparison verdict. */
export const MIN_COMPARISON_PAIRS = 3;

/** Returns true when this process is already running inside an active exclusive benchmark lease. */
export async function isInsideExclusive(ps: Ps): Promise<boolean> {
	if (ps.env(EXCLUSIVE_ACTIVE_ENV) === '1') {
		return true;
	}
	const processes = await ps.processes().catch(() => [] as ProcessEntry[]);
	if (processes.length === 0) {
		return false;
	}
	const byPid = new Map(processes.map((entry) => [entry.pid, entry]));
	const seen = new Set<number>();
	let current = byPid.get(ps.pid)?.ppid;
	while (current !== undefined && current > 0 && !seen.has(current)) {
		seen.add(current);
		const entry = byPid.get(current);
		if (!entry) {
			break;
		}
		if (/\bsplates\b.*\bexclusive\b/.test(entry.command)) {
			return true;
		}
		current = entry.ppid;
	}
	return false;
}

/**
 * Runs a benchmark measurement command under `splates exclusive --json` when available,
 * falling back to direct execution when outside Spinning Plates or when `direct` is true.
 */
export async function runExclusive(
	argv: string[],
	opts: RunExclusiveOptions,
): Promise<ExclusiveRunOutcome> {
	const now = opts.now ?? Date.now;
	const env = { ...opts.env, [EXCLUSIVE_ACTIVE_ENV]: '1' };
	const directCtx: DirectContext = {
		ps: opts.ps,
		log: opts.log,
		env,
		cwd: opts.cwd,
		timeoutMs: opts.timeoutMs,
		now,
	};
	if (opts.direct) {
		return runDirectSingle(argv, {
			...directCtx,
			detail:
				'direct execution requested (--direct); no governor telemetry recorded',
		});
	}
	const wrappedArgv = [
		'splates',
		'exclusive',
		'--json',
		'--label',
		opts.label,
		...(opts.dev ? ['--dev', opts.dev] : []),
		'--',
		...argv,
	];
	return runWrappedOrFallback(wrappedArgv, {
		...directCtx,
		fallbackNotice:
			'splates exclusive unavailable; running benchmark directly (unjudged)',
		missingVerdictDetail:
			'splates exclusive exited without emitting a contamination verdict',
		fallback: () =>
			runDirectSingle(argv, {
				...directCtx,
				detail:
					'splates CLI not available; ran directly without governor telemetry',
			}),
	});
}

/**
 * Runs alternating baseline and candidate commands inside one exclusive lease (at least 3 pairs),
 * falling back to alternating direct execution when Spinning Plates is unavailable or `direct` is true.
 */
export async function compareExclusive(
	opts: CompareExclusiveOptions,
): Promise<ExclusiveRunOutcome> {
	if (opts.baseline.trim() === '' || opts.candidate.trim() === '') {
		throw new Error('both --baseline and --candidate commands are required');
	}
	const pairs = Math.max(
		MIN_COMPARISON_PAIRS,
		opts.pairs ?? MIN_COMPARISON_PAIRS,
	);
	const label =
		opts.label?.trim() || `${opts.baseline} vs ${opts.candidate}`.slice(0, 80);
	const now = opts.now ?? Date.now;
	const directCtx: DirectContext = {
		ps: opts.ps,
		log: opts.log,
		env: { [EXCLUSIVE_ACTIVE_ENV]: '1' },
		cwd: opts.cwd,
		timeoutMs: opts.timeoutMs,
		now,
	};

	const outcome = opts.direct
		? await runDirectComparison(opts.baseline, opts.candidate, pairs, {
				...directCtx,
				detail:
					'direct execution requested (--direct); no governor telemetry recorded',
			})
		: await runWrappedOrFallback(
				[
					'splates',
					'exclusive',
					'--json',
					'--label',
					label,
					'--baseline',
					opts.baseline,
					'--candidate',
					opts.candidate,
					'--pairs',
					String(pairs),
					...(opts.dev ? ['--dev', opts.dev] : []),
				],
				{
					...directCtx,
					fallbackNotice:
						'splates exclusive unavailable; running comparison directly (unjudged)',
					missingVerdictDetail:
						'splates exclusive exited without emitting a comparison verdict',
					fallback: () =>
						runDirectComparison(opts.baseline, opts.candidate, pairs, {
							...directCtx,
							detail:
								'splates CLI not available; ran directly without governor telemetry',
						}),
				},
			);

	if (opts.output && opts.fs) {
		const report = {
			baseline: opts.baseline,
			candidate: opts.candidate,
			pairs,
			verdict: outcome.telemetry.verdict,
			trustworthy: outcome.telemetry.trustworthy,
			governor: outcome.telemetry,
		};
		await opts.fs.mkdir(dirname(opts.output));
		await opts.fs.write(opts.output, `${JSON.stringify(report, null, 2)}\n`);
	}

	return outcome;
}

/** Result returned after executing a benchmark or comparison under the exclusive wrapper. */
export interface ExclusiveRunOutcome {
	exitCode: number;
	stdout: string;
	stderr: string;
	telemetry: ExclusiveTelemetry;
}

export interface RunExclusiveOptions {
	label: string;
	ps: Ps;
	log: Logger;
	direct?: boolean;
	dev?: string;
	env?: Record<string, string>;
	cwd?: string;
	timeoutMs?: number;
	now?: () => number;
}

export interface CompareExclusiveOptions {
	baseline: string;
	candidate: string;
	pairs?: number;
	label?: string;
	direct?: boolean;
	dev?: string;
	ps: Ps;
	log: Logger;
	fs?: Fs;
	output?: string;
	cwd?: string;
	timeoutMs?: number;
	now?: () => number;
}

export {
	attachTelemetry,
	type BenchmarkVerdict,
	buildDirectTelemetry,
	type ComparisonPair,
	type ComparisonSummary,
	type ContaminationReason,
	type ContaminationSample,
	type ExclusiveTelemetry,
	formatExclusiveReport,
	type PersistedBenchmarkReport,
	parseExclusiveOutput,
	type RunTelemetry,
	type RunTelemetrySummary,
	type RunVerdictTelemetry,
	writeReportWithTelemetry,
} from './perf-telemetry';

interface DirectContext {
	ps: Ps;
	log: Logger;
	env: Record<string, string>;
	cwd?: string;
	timeoutMs?: number;
	now: () => number;
}

interface HeldSpawnOptions {
	env: Record<string, string>;
	cwd?: string;
	timeoutMs?: number;
}

interface WrappedRunOptions extends DirectContext {
	fallbackNotice: string;
	missingVerdictDetail: string;
	fallback: () => Promise<ExclusiveRunOutcome>;
}

interface DirectDetailContext extends DirectContext {
	detail: string;
}

async function runWrappedOrFallback(
	wrappedArgv: string[],
	opts: WrappedRunOptions,
): Promise<ExclusiveRunOutcome> {
	const streamed = await spawnWithHeldTail(wrappedArgv, opts.ps, opts.log, {
		env: opts.env,
		cwd: opts.cwd,
		timeoutMs: opts.timeoutMs,
	});
	if (streamed.missingBinary) {
		opts.log.info(opts.fallbackNotice);
		return opts.fallback();
	}
	const parsed = parseExclusiveOutput(streamed.result.stdout);
	if (parsed === null) {
		streamed.flushHeld();
		if (streamed.result.exitCode === 127) {
			opts.log.info(opts.fallbackNotice);
			return opts.fallback();
		}
		return {
			exitCode: streamed.result.exitCode,
			stdout: streamed.result.stdout,
			stderr: streamed.result.stderr,
			telemetry: buildUnjudgedTelemetry({
				wrapper: 'splates-exclusive',
				state: 'error',
				at: opts.now(),
				detail: opts.missingVerdictDetail,
				runs: [],
				comparison: null,
			}),
		};
	}
	return {
		exitCode: streamed.result.exitCode,
		stdout: parsed.output,
		stderr: streamed.result.stderr,
		telemetry: toExclusiveTelemetry(parsed.raw),
	};
}

async function runDirectSingle(
	argv: string[],
	opts: DirectDetailContext,
): Promise<ExclusiveRunOutcome> {
	const start = opts.now();
	const result = await opts.ps.spawnCapture(argv, {
		env: opts.env,
		cwd: opts.cwd,
		timeoutMs: opts.timeoutMs,
		watcher: liveWatcher(opts.log),
	});
	const end = opts.now();
	return {
		exitCode: result.exitCode,
		stdout: result.stdout,
		stderr: result.stderr,
		telemetry: buildUnjudgedTelemetry({
			wrapper: 'direct',
			state: 'unjudged',
			at: end,
			detail: opts.detail,
			runs: [
				{
					arm: 'run',
					start,
					end,
					ms: Math.max(0, end - start),
					exitCode: result.exitCode,
					verdict: { verdict: 'inconclusive', reasons: [] },
				},
			],
			comparison: null,
		}),
	};
}

async function runDirectComparison(
	baseline: string,
	candidate: string,
	pairs: number,
	opts: DirectDetailContext,
): Promise<ExclusiveRunOutcome> {
	const runs: RunTelemetry[] = [];
	const each: ComparisonPair[] = [];
	const stdoutChunks: string[] = [];
	const stderrChunks: string[] = [];
	let allZero = true;

	for (let i = 0; i < pairs; i += 1) {
		const baseRun = await runDirectArm('baseline', baseline, opts);
		const candRun = await runDirectArm('candidate', candidate, opts);
		runs.push(baseRun.record, candRun.record);
		stdoutChunks.push(baseRun.result.stdout, candRun.result.stdout);
		stderrChunks.push(baseRun.result.stderr, candRun.result.stderr);
		if (baseRun.result.exitCode !== 0 || candRun.result.exitCode !== 0) {
			allZero = false;
		}
		each.push({
			clean: false,
			baselineMs: baseRun.record.ms,
			candidateMs: candRun.record.ms,
			diffMs: candRun.record.ms - baseRun.record.ms,
		});
	}

	return {
		exitCode: allZero ? 0 : 1,
		stdout: stdoutChunks.join(''),
		stderr: stderrChunks.join(''),
		telemetry: buildUnjudgedTelemetry({
			wrapper: 'direct',
			state: 'unjudged',
			at: opts.now(),
			detail: opts.detail,
			runs,
			comparison: {
				verdict: 'inconclusive',
				reason: `0 of ${pairs} pairs were clean; ran directly without governor telemetry`,
				pairs,
				cleanPairs: 0,
				each,
				medianDiffMs: null,
				medianRatio: null,
				spread: null,
			},
		}),
	};
}

async function runDirectArm(
	arm: 'baseline' | 'candidate',
	command: string,
	opts: DirectContext,
): Promise<{ record: RunTelemetry; result: SpawnCaptureResult }> {
	const start = opts.now();
	const result = await opts.ps.spawnCapture(['sh', '-c', command], {
		env: opts.env,
		cwd: opts.cwd,
		timeoutMs: opts.timeoutMs,
		watcher: liveWatcher(opts.log),
	});
	const end = opts.now();
	return {
		result,
		record: {
			arm,
			start,
			end,
			ms: Math.max(0, end - start),
			exitCode: result.exitCode,
			verdict: { verdict: 'inconclusive', reasons: [] },
		},
	};
}

async function spawnWithHeldTail(
	argv: string[],
	ps: Ps,
	log: Logger,
	opts: HeldSpawnOptions,
): Promise<{
	missingBinary: boolean;
	result: SpawnCaptureResult;
	flushHeld: () => void;
}> {
	let held: string | null = null;
	let watched = false;
	const stdout = lineBuffer((line) => {
		if (held !== null) {
			log.info(held);
		}
		held = line;
	});
	const stderr = lineBuffer((line) => log.error(line));

	const flushHeld = () => {
		if (!watched) {
			return;
		}
		if (held !== null) {
			log.info(held);
			held = null;
		}
		stdout.flush();
		stderr.flush();
	};

	try {
		const result = await ps.spawnCapture(argv, {
			...opts,
			watcher: {
				stdout(chunk) {
					watched = true;
					stdout.push(chunk);
				},
				stderr(chunk) {
					watched = true;
					stderr.push(chunk);
				},
			},
		});
		if (watched) {
			stderr.flush();
		}
		return { missingBinary: false, result, flushHeld };
	} catch (error) {
		if (isMissingBinaryError(error)) {
			return {
				missingBinary: true,
				result: { exitCode: 127, stdout: '', stderr: '' },
				flushHeld: () => {},
			};
		}
		throw error;
	}
}

function liveWatcher(log: Logger) {
	const stdout = lineBuffer((line) => log.info(line));
	const stderr = lineBuffer((line) => log.error(line));
	return {
		stdout: (chunk: string) => stdout.push(chunk),
		stderr: (chunk: string) => stderr.push(chunk),
	};
}

function lineBuffer(emit: (line: string) => void) {
	let buf = '';
	return {
		push(chunk: string) {
			buf += chunk;
			const parts = buf.split(/\r?\n/);
			buf = parts.pop() ?? '';
			for (const line of parts) {
				if (line.trim() !== '') {
					emit(line);
				}
			}
		},
		flush() {
			if (buf.trim() !== '') {
				emit(buf);
				buf = '';
			}
		},
	};
}

function isMissingBinaryError(error: unknown): boolean {
	if (!(error instanceof Error)) {
		return false;
	}
	const code = (error as { code?: unknown }).code;
	return (
		code === 'ENOENT' ||
		/ENOENT|Executable not found|not found in \$PATH/i.test(error.message)
	);
}
