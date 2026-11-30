import { dirname, resolve } from 'node:path';
import type { Logger } from 'core/log';
import type { Fs } from 'core/system';
import type { Clock } from 'core/time';
import { perf } from './perf';
import { RendererBench } from './perf-bench';
import { Retrier } from './perf-retrier';
import { PerfRun } from './perf-run';
import { servePerfUi } from './perf-ui';
import { WarmBench } from './warm-bench';

/** Executes `vex perf` directly across vexml, osmd, and alphatab. */
export async function runPerfCommand(opts: PerfCommandOptions): Promise<void> {
	const dataDir = opts.corpus
		? resolve(opts.invocationDir, opts.corpus)
		: undefined;
	const outputPath = opts.output
		? resolve(opts.invocationDir, opts.output)
		: undefined;

	const renderer = new RendererBench(opts.fs, dataDir);
	const bench = new WarmBench(renderer);
	if (!opts.ui) {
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
		if (outputPath) {
			await opts.fs.mkdir(dirname(outputPath));
			await opts.fs.write(outputPath, `${JSON.stringify(rows, null, 2)}\n`);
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

export interface PerfCommandOptions {
	corpus?: string;
	pattern?: string;
	output?: string;
	ui: boolean;
	invocationDir: string;
	clock: Clock;
	log: Logger;
	fs: Fs;
}
