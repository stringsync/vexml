import type { Logger } from 'core/log';
import type { Fs, Ps } from 'core/system';

/** Environment variable set inside a benchmark run so nested commands do not re-wrap. */
export const EXCLUSIVE_ACTIVE_ENV = 'VEXML_EXCLUSIVE_ACTIVE';

export interface DirectTelemetry {
	ms: number;
	exitCode: number;
}

export interface RunExclusiveOptions {
	label: string;
	direct?: boolean;
	dev?: string;
	cwd?: string;
	env?: Record<string, string>;
	timeoutMs?: number;
	ps: Ps;
	log: Logger;
	now?: () => number;
}

export interface ExclusiveRunOutcome {
	exitCode: number;
	stdout: string;
	stderr: string;
	telemetry: DirectTelemetry;
}

/** Returns true when this process is already running inside an active benchmark wrapper. */
export async function isInsideExclusive(ps: Ps): Promise<boolean> {
	return ps.env(EXCLUSIVE_ACTIVE_ENV) === '1';
}

/** Runs a benchmark command directly in standalone mirror checkouts. */
export async function runExclusive(
	argv: string[],
	opts: RunExclusiveOptions,
): Promise<ExclusiveRunOutcome> {
	const now = opts.now ?? Date.now;
	const started = now();
	const result = await opts.ps.spawnCapture(argv, {
		cwd: opts.cwd,
		env: { ...opts.env, [EXCLUSIVE_ACTIVE_ENV]: '1' },
		timeoutMs: opts.timeoutMs,
	});
	return {
		exitCode: result.exitCode,
		stdout: result.stdout,
		stderr: result.stderr,
		telemetry: buildDirectTelemetry(now() - started, result.exitCode),
	};
}

/** Records elapsed runtime for a direct benchmark run. */
export function buildDirectTelemetry(
	ms: number,
	exitCode: number,
): DirectTelemetry {
	return { ms, exitCode };
}

/** Formats a brief timing summary for a direct benchmark run. */
export function formatExclusiveReport(telemetry: DirectTelemetry): string {
	return `Completed in ${telemetry.ms}ms`;
}

/** Leaves benchmark JSON output unchanged in standalone mirror checkouts. */
export async function writeReportWithTelemetry(
	_reportPath: string,
	_telemetry: DirectTelemetry,
	_fs: Fs,
): Promise<void> {}
