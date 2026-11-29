import { dirname, resolve } from 'node:path';
import type { Logger } from 'core/log';
import type { Fs, Ps } from 'core/system';
import type { Clock } from 'core/time';
import { perf } from './perf';
import { RendererBench } from './perf-bench';
import {
	attachTelemetry,
	buildDirectTelemetry,
	compareExclusive,
	EXCLUSIVE_ACTIVE_ENV,
	formatExclusiveReport,
	isInsideExclusive,
	runExclusive,
	writeReportWithTelemetry,
} from './perf-exclusive';
import { Retrier } from './perf-retrier';
import { PerfRun } from './perf-run';
import { servePerfUi } from './perf-ui';
import { WarmBench } from './warm-bench';

/** Executes `vex perf`, wrapping non-UI measurements in an exclusive lease when available. */
export async function runPerfCommand(opts: PerfCommandOptions): Promise<void> {
	const dataDir = opts.corpus
		? resolve(opts.invocationDir, opts.corpus)
		: undefined;
	const outputPath = opts.output
		? resolve(opts.invocationDir, opts.output)
		: undefined;

	if (!opts.ui && !opts.direct && !(await isInsideExclusive(opts.ps))) {
		const innerArgv = [
			...opts.ps.self,
			'perf',
			...(opts.pattern ? [opts.pattern] : []),
			...(dataDir ? ['--corpus', dataDir] : []),
			...(outputPath ? ['--output', outputPath] : []),
			'--direct',
		];
		const label = opts.pattern ? `vex perf ${opts.pattern}` : 'vex perf';
		const outcome = await runExclusive(innerArgv, {
			label,
			dev: opts.dev,
			ps: opts.ps,
			log: opts.log,
		});
		if (outputPath) {
			await writeReportWithTelemetry(outputPath, outcome.telemetry, opts.fs);
		}
		opts.log.info(`\n${formatExclusiveReport(outcome.telemetry)}`);
		if (outcome.exitCode !== 0) {
			opts.ps.exit(outcome.exitCode);
		}
		return;
	}

	const renderer = new RendererBench(opts.fs, dataDir);
	const bench = new WarmBench(renderer);
	if (!opts.ui) {
		const started = Date.now();
		let rows: Awaited<ReturnType<typeof perf>>;
		try {
			rows = await perf({
				pattern: opts.pattern,
				dataDir,
				bench,
				log: opts.log,
				fs: opts.fs,
			});
		} finally {
			await renderer.disposeAsync();
		}
		const innerWrapper = opts.ps.env(EXCLUSIVE_ACTIVE_ENV) === '1';
		if (outputPath) {
			await opts.fs.mkdir(dirname(outputPath));
			if (opts.direct && !innerWrapper) {
				const telemetry = buildDirectTelemetry(Date.now() - started, 0);
				await opts.fs.write(
					outputPath,
					`${JSON.stringify(attachTelemetry(rows, telemetry), null, 2)}\n`,
				);
				opts.log.info(`\n${formatExclusiveReport(telemetry)}`);
			} else {
				await opts.fs.write(outputPath, `${JSON.stringify(rows, null, 2)}\n`);
			}
		} else if (opts.direct && !innerWrapper) {
			const telemetry = buildDirectTelemetry(Date.now() - started, 0);
			opts.log.info(`\n${formatExclusiveReport(telemetry)}`);
		}
		return;
	}

	// No dispose: the bench's browser stays warm for retries until Ctrl-C ends the
	// process, and the browser with it.
	const run = new PerfRun(opts.clock);
	const retries = new Retrier({ run, bench, log: opts.log });
	opts.log.info(`perf ui at ${await servePerfUi({ run, retries })}`);
	await perf({
		pattern: opts.pattern,
		dataDir,
		bench,
		log: opts.log,
		fs: opts.fs,
		listener: run,
	});
	retries.open();
	opts.log.info('run done; the page stays up, for retries, until ctrl-c');
	await new Promise(() => {});
}

/** Executes `vex perf-compare` and prints its clean/inconclusive comparison verdict. */
export async function runPerfCompareCommand(
	opts: PerfCompareCommandOptions,
): Promise<void> {
	const output = opts.output
		? resolve(opts.invocationDir, opts.output)
		: undefined;
	const outcome = await compareExclusive({
		baseline: opts.baseline,
		candidate: opts.candidate,
		pairs: opts.pairs,
		label: opts.label,
		direct: opts.direct,
		dev: opts.dev,
		output,
		cwd: opts.invocationDir,
		ps: opts.ps,
		log: opts.log,
		fs: opts.fs,
	});
	opts.log.info(`\n${formatExclusiveReport(outcome.telemetry)}`);
	if (outcome.exitCode !== 0) {
		opts.ps.exit(outcome.exitCode);
	}
}

export interface PerfCommandOptions {
	corpus?: string;
	pattern?: string;
	output?: string;
	direct: boolean;
	dev?: string;
	ui: boolean;
	invocationDir: string;
	clock: Clock;
	log: Logger;
	fs: Fs;
	ps: Ps;
}

export interface PerfCompareCommandOptions {
	baseline: string;
	candidate: string;
	pairs: number;
	label?: string;
	output?: string;
	direct: boolean;
	dev?: string;
	invocationDir: string;
	log: Logger;
	fs: Fs;
	ps: Ps;
}
