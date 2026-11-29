import { dirname } from 'node:path';
import type { Fs } from 'core/system';

/** Parses the trailing `splates exclusive --json` verdict line from captured stdout. */
export function parseExclusiveOutput(
	stdout: string,
): { output: string; raw: RawExclusiveResult } | null {
	const lines = stdout.split(/\r?\n/);
	let lastIndex = lines.length - 1;
	while (lastIndex >= 0 && (lines[lastIndex] ?? '').trim() === '') {
		lastIndex -= 1;
	}
	if (lastIndex < 0) {
		return null;
	}
	const candidate = (lines[lastIndex] ?? '').trim();
	if (!candidate.startsWith('{') || !candidate.endsWith('}')) {
		return null;
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(candidate);
	} catch {
		return null;
	}
	if (!isRawExclusiveResult(parsed)) {
		return null;
	}
	return { output: lines.slice(0, lastIndex).join('\n'), raw: parsed };
}

/** Converts a parsed `splates exclusive --json` result into normalized telemetry. */
export function toExclusiveTelemetry(
	raw: RawExclusiveResult,
): ExclusiveTelemetry {
	const comparison = raw.comparison ?? null;
	const trustworthy =
		raw.verdict === 'clean' &&
		(comparison === null || comparison.verdict === 'clean');
	return {
		wrapper: 'splates-exclusive',
		lease: raw.lease,
		exclusive: raw.exclusive,
		state: raw.state,
		verdict: trustworthy ? 'clean' : 'inconclusive',
		trustworthy,
		reasons: raw.reasons,
		runs: raw.runs,
		comparison,
	};
}

/** Builds an unjudged telemetry record for direct or error runs without governor telemetry. */
export function buildUnjudgedTelemetry(
	opts: UnjudgedTelemetryOptions,
): ExclusiveTelemetry {
	return {
		wrapper: opts.wrapper,
		lease: null,
		exclusive: false,
		state: opts.state,
		verdict: 'inconclusive',
		trustworthy: false,
		reasons: [{ rule: 'no-telemetry', at: opts.at, detail: opts.detail }],
		runs: opts.runs,
		comparison: opts.comparison,
	};
}

/** Builds a direct-fallback telemetry record for an explicit `--direct` single run. */
export function buildDirectTelemetry(
	ms: number,
	exitCode: number,
	opts?: DirectTelemetryOptions,
): ExclusiveTelemetry {
	const at = (opts?.now ?? Date.now)();
	return buildUnjudgedTelemetry({
		wrapper: 'direct',
		state: 'unjudged',
		at,
		detail:
			opts?.detail ??
			'direct execution requested (--direct); no governor telemetry recorded',
		runs: [
			{
				arm: 'run',
				ms,
				exitCode,
				verdict: { verdict: 'inconclusive', reasons: [] },
			},
		],
		comparison: null,
	});
}

/** Wraps benchmark output rows with their governor verdict and execution telemetry. */
export function attachTelemetry<T>(
	results: T,
	telemetry: ExclusiveTelemetry,
): PersistedBenchmarkReport<T> {
	return {
		verdict: telemetry.verdict,
		trustworthy: telemetry.trustworthy,
		governor: telemetry,
		results,
	};
}

/** Persists governor telemetry and verdict into a benchmark JSON report file (array or object). */
export async function writeReportWithTelemetry(
	path: string,
	telemetry: ExclusiveTelemetry,
	fs: Fs,
): Promise<void> {
	let payload: unknown;
	if (await fs.exists(path)) {
		const existing = JSON.parse(await fs.read(path)) as unknown;
		if (Array.isArray(existing)) {
			payload = attachTelemetry(existing, telemetry);
		} else if (existing !== null && typeof existing === 'object') {
			payload = {
				...(existing as Record<string, unknown>),
				verdict: telemetry.verdict,
				trustworthy: telemetry.trustworthy,
				governor: telemetry,
			};
		} else {
			payload = attachTelemetry(existing, telemetry);
		}
	} else {
		payload = attachTelemetry([], telemetry);
	}
	await fs.mkdir(dirname(path));
	await fs.write(path, `${JSON.stringify(payload, null, 2)}\n`);
}

/** Formats a clear, human-readable verdict, host telemetry, and comparison summary. */
export function formatExclusiveReport(telemetry: ExclusiveTelemetry): string {
	const lines: string[] = [];
	if (telemetry.trustworthy) {
		const mode = telemetry.exclusive
			? `exclusive lease ${telemetry.lease ?? 'unknown'}`
			: 'normal mode; exclusiveBenchmarks off or governor not active';
		lines.push(`Governor verdict: CLEAN (${mode})`);
	} else {
		lines.push(
			'Governor verdict: INCONCLUSIVE (do not report as a confirmed performance regression)',
		);
		if (telemetry.wrapper === 'direct') {
			lines.push('  Mode: direct fallback (no governor telemetry)');
		} else if (!telemetry.exclusive) {
			lines.push(
				`  Mode: normal / unisolated (state: ${telemetry.state}; lease: ${telemetry.lease ?? 'none'})`,
			);
		} else {
			lines.push(
				`  Mode: exclusive lease ${telemetry.lease ?? 'unknown'} (state: ${telemetry.state})`,
			);
		}
	}

	for (const reason of collectReasons(telemetry)) {
		lines.push(`  Contamination [${reason.rule}]: ${reason.detail}`);
	}

	const hostSummary = formatHostSummary(telemetry.runs);
	if (hostSummary !== null) {
		lines.push(`  Host telemetry: ${hostSummary}`);
	}

	if (telemetry.comparison !== null) {
		lines.push(...formatComparisonLines(telemetry.comparison));
	}

	return lines.join('\n');
}

/** Verdict assigned by the resource governor contamination rules. */
export type BenchmarkVerdict = 'clean' | 'inconclusive';

/** One 1 Hz host telemetry sample recorded on a contamination violation. */
export interface ContaminationSample {
	at: number;
	other: number;
	cpu: number;
	performance: number | null;
	pressure: string | null;
	swapouts: number | null;
	thermal: boolean | null;
	battery: boolean | null;
}

/** A contamination rule broken during a lease or benchmark run. */
export interface ContaminationReason {
	rule: string;
	at: number;
	detail: string;
	sample?: ContaminationSample | null;
}

/** Aggregate host load summary for one timed run. */
export interface RunTelemetrySummary {
	other: { mean: number; max: number; overShare: number } | null;
	performance: number | null;
}

/** Per-run contamination verdict and host telemetry summary. */
export interface RunVerdictTelemetry {
	verdict: BenchmarkVerdict;
	reasons: ContaminationReason[];
	samples?: number;
	summary?: RunTelemetrySummary;
}

/** Timing and contamination record for one run in a lease. */
export interface RunTelemetry {
	arm: 'run' | 'baseline' | 'candidate';
	start?: number;
	end?: number;
	ms: number;
	exitCode: number;
	verdict: RunVerdictTelemetry;
}

/** One baseline-versus-candidate pair in a controlled comparison. */
export interface ComparisonPair {
	clean: boolean;
	baselineMs: number;
	candidateMs: number;
	diffMs: number;
}

/** Controlled baseline-versus-candidate comparison computed over clean pairs only. */
export interface ComparisonSummary {
	verdict: BenchmarkVerdict;
	reason: string | null;
	pairs: number;
	cleanPairs: number;
	each: ComparisonPair[];
	medianDiffMs: number | null;
	medianRatio: number | null;
	spread: { min: number; max: number } | null;
}

/** Execution-environment telemetry and contamination verdict persisted alongside benchmark results. */
export interface ExclusiveTelemetry {
	wrapper: 'splates-exclusive' | 'direct';
	lease: string | null;
	exclusive: boolean;
	state: string;
	verdict: BenchmarkVerdict;
	trustworthy: boolean;
	reasons: ContaminationReason[];
	runs: RunTelemetry[];
	comparison: ComparisonSummary | null;
}

/** Benchmark output persisted alongside its governor telemetry and verdict. */
export interface PersistedBenchmarkReport<T = unknown> {
	verdict: BenchmarkVerdict;
	trustworthy: boolean;
	governor: ExclusiveTelemetry;
	results: T;
}

/** Raw JSON verdict payload printed by `splates exclusive --json`. */
export interface RawExclusiveResult {
	lease: string | null;
	exclusive: boolean;
	state: string;
	verdict: BenchmarkVerdict;
	reasons: ContaminationReason[];
	runs: RunTelemetry[];
	comparison: ComparisonSummary | null;
}

export interface UnjudgedTelemetryOptions {
	wrapper: 'splates-exclusive' | 'direct';
	state: string;
	at: number;
	detail: string;
	runs: RunTelemetry[];
	comparison: ComparisonSummary | null;
}

export interface DirectTelemetryOptions {
	now?: () => number;
	detail?: string;
}

function isRawExclusiveResult(value: unknown): value is RawExclusiveResult {
	if (value === null || typeof value !== 'object') {
		return false;
	}
	const record = value as Record<string, unknown>;
	return (
		(record.lease === null || typeof record.lease === 'string') &&
		typeof record.exclusive === 'boolean' &&
		typeof record.state === 'string' &&
		(record.verdict === 'clean' || record.verdict === 'inconclusive') &&
		Array.isArray(record.reasons) &&
		Array.isArray(record.runs) &&
		(record.comparison === null ||
			record.comparison === undefined ||
			typeof record.comparison === 'object')
	);
}

function collectReasons(telemetry: ExclusiveTelemetry): ContaminationReason[] {
	const seen = new Set<string>();
	const reasons: ContaminationReason[] = [];
	const push = (reason: ContaminationReason) => {
		const key = `${reason.rule}:${reason.detail}`;
		if (seen.has(key)) {
			return;
		}
		seen.add(key);
		reasons.push(reason);
	};
	for (const reason of telemetry.reasons) {
		push(reason);
	}
	for (const run of telemetry.runs) {
		for (const reason of run.verdict.reasons) {
			push(reason);
		}
	}
	return reasons;
}

function formatHostSummary(runs: readonly RunTelemetry[]): string | null {
	const withOther = runs
		.map((run) => run.verdict.summary?.other)
		.filter(
			(value): value is { mean: number; max: number; overShare: number } =>
				value !== undefined && value !== null,
		);
	const withPerf = runs
		.map((run) => run.verdict.summary?.performance)
		.filter((value): value is number => typeof value === 'number');

	const parts: string[] = [];
	if (withOther.length > 0) {
		const mean =
			withOther.reduce((sum, item) => sum + item.mean, 0) / withOther.length;
		const max = Math.max(...withOther.map((item) => item.max));
		const over = Math.max(...withOther.map((item) => item.overShare));
		parts.push(
			`other CPU mean ${pct(mean)}, peak ${pct(max)}, over-10% ${pct(over)} of samples`,
		);
	}
	if (withPerf.length > 0) {
		parts.push(`P-core share ${pct(Math.min(...withPerf))}`);
	}
	return parts.length > 0 ? parts.join('; ') : null;
}

function formatComparisonLines(comp: ComparisonSummary): string[] {
	const lines: string[] = [];
	if (comp.verdict === 'clean') {
		const delta = formatSignedMs(comp.medianDiffMs);
		const ratio = formatSignedPct(comp.medianRatio);
		const spread =
			comp.spread === null
				? ''
				: `, spread ${comp.spread.min} to ${comp.spread.max} ms`;
		lines.push(
			`  Comparison: CLEAN (${comp.cleanPairs}/${comp.pairs} clean pairs), candidate ${delta} median${ratio}${spread}`,
		);
	} else {
		const why = comp.reason ? `; ${comp.reason}` : '';
		lines.push(
			`  Comparison: INCONCLUSIVE (${comp.cleanPairs}/${comp.pairs} clean pairs${why}); do not file as a confirmed regression`,
		);
	}
	for (const [index, pair] of comp.each.entries()) {
		const status = pair.clean ? 'clean' : 'contaminated';
		lines.push(
			`    pair ${index + 1}: baseline ${pair.baselineMs}ms, candidate ${pair.candidateMs}ms (${formatSignedMs(pair.diffMs)}) [${status}]`,
		);
	}
	return lines;
}

function pct(share: number): string {
	return `${Math.round(share * 100)}%`;
}

function formatSignedMs(ms: number | null): string {
	if (ms === null) {
		return 'n/a';
	}
	return `${ms >= 0 ? '+' : ''}${ms}ms`;
}

function formatSignedPct(ratio: number | null): string {
	if (ratio === null) {
		return '';
	}
	const value = Math.round(ratio * 1000) / 10;
	return ` (${value >= 0 ? '+' : ''}${value}%)`;
}
