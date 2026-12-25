import { type Cli, cli, type Deps, type Next } from 'core/cmd';
import { color } from 'core/log';
import type { Fs } from 'core/system';
import { SystemClock } from 'core/time';
import { z } from 'zod';
import { coverage } from './coverage-reader';
import { dev } from './dev';
import { fix } from './fix';
import { lint, lintCorpus } from './lint';
import { runPerfCommand } from './perf-command';
import { reach } from './reach';
import { readme } from './readme';
import { render } from './render';
import { FINDING_KINDS } from './render-lint';
import { slice } from './slice';
import { test } from './test';
import { validate } from './validate';

/** What `vex`'s commands are run with, on top of what any cli needs. */
export interface VexDeps extends Deps {
	fs: Fs;
	/**
	 * Directory where the user invoked `vex`, used to resolve relative input
	 * and output paths.
	 */
	invocationDir: string;
}

// A bare flag arrives as "true"; only an explicit `--x false` turns it off.
export const bool = z.string().transform((raw) => raw !== 'false');

export const flag = { default: false };

export const clock = new SystemClock();

export const vex = cli<VexDeps>('vex');

registerSharedCommands(vex);

vex
	.command('fix')
	.description('format, lint, and typecheck')
	.option('check', bool, { ...flag, description: "don't write changes" })
	.action((opts, { log, ps }) => fix({ check: opts.check, log, ps }));

/** Spread each tuple into .option() after the CLI-specific lint options. */
export const lintOptions = {
	corpus: [
		'corpus',
		bool,
		{
			...flag,
			description:
				'score the lint against its corpus (packages/integration/__lint__) instead: precision, recall and hit rate per finding kind; fails when a defect it found goes unfound or a clean render gains a finding',
		},
	],
	add: [
		'add',
		z.string().optional(),
		{
			description:
				'with --corpus, add the defect a commit fixed, as <commit>:<screenshot>, e.g. 6a66854a:rest.png',
		},
	],
	kind: [
		'kind',
		z.string().default('collision'),
		{
			description: `with --add, what the defect is: collision, ${FINDING_KINDS.join(', ')}`,
		},
	],
	renderer: [
		'renderer',
		z.string(),
		{
			default: 'vexml',
			description:
				"renderers to lint, comma separated: vexml, osmd, alphatab, musescore, or 'all'",
		},
	],
	output: [
		'output',
		z.string().optional(),
		{
			description:
				'directory for the marked pngs and the json report (default: .)',
		},
	],
} as const;

vex
	.command('lint')
	.description(
		'render a musicxml file and judge the pixels: a 0..100 score per renderer, the findings that cost it points, and the png with each finding boxed',
	)
	.option('input', z.string().optional(), {
		description: 'input musicxml file',
	})
	.option(...lintOptions.corpus)
	.option(...lintOptions.add)
	.option(...lintOptions.kind)
	.option(...lintOptions.renderer)
	.option(...lintOptions.output)
	.use(timing)
	.action((opts, { log, fs, invocationDir }) => {
		if (opts.corpus) {
			return lintCorpus({
				add: opts.add,
				kind: opts.kind,
				log,
			});
		}
		if (!opts.input) {
			throw new Error('--input or --corpus is required');
		}
		return lint({ ...opts, input: opts.input, cwd: invocationDir, log, fs });
	});

/** Reports how long the command took once it is done. */
export async function timing(ctx: VexDeps, next: Next<VexDeps>): Promise<void> {
	const started = clock.now();
	await next(ctx);
	// args[0] is the command; a failing command throws past this, so only the
	// runs that finished get timed.
	ctx.log.info(
		`${color.dim(ctx.ps.args[0])} took ${clock.now().subtract(started).human()}`,
	);
}

/** Registers the contributor commands whose flags and behavior are identical everywhere. */
export function registerSharedCommands(app: Cli<VexDeps>): void {
	app
		.command('dev')
		.description('run the dev playground site')
		.action((_opts, { ps }) => dev({ ps }));

	app
		.command('test')
		.description(
			'run unit (vexml) + integration (visual regression) tests; pattern filters by name',
		)
		// Positionals bind before flags, so this is `vex test <pattern> --update`.
		.arg('pattern', z.string().optional(), {
			default: undefined,
			description: 'filter tests by name',
		})
		.option('update', bool, {
			...flag,
			description: 'update screenshot baselines',
		})
		.option('clean', bool, {
			...flag,
			description: 'delete orphaned screenshots',
		})
		.action(async (opts, { log, fs, ps }) => {
			if (opts.clean && opts.pattern) {
				throw new Error('--clean and a pattern are incompatible');
			}
			await test({
				update: opts.update,
				clean: opts.clean,
				pattern: opts.pattern,
				log,
				fs,
				ps,
			});
		});

	app
		.command('render')
		.description('render a musicxml file to a png')
		.option('input', z.string(), { description: 'input musicxml file' })
		.option('output', z.string().optional(), {
			description: 'output png path (default: ./vexml YYYY-MM-DD HH.MM.SS.png)',
		})
		.option('config', z.string().optional(), {
			description:
				'partial render config as JSON, e.g. \'{"noteSpacing":40,"showPartLabels":true}\'',
		})
		.option('muse', bool, {
			...flag,
			description:
				'render with a dockerized MuseScore instead: a reference, not ground truth',
		})
		.option('osmd', bool, {
			...flag,
			description:
				'render with OpenSheetMusicDisplay instead: a reference, not ground truth',
		})
		.option('alpha', bool, {
			...flag,
			description:
				'render with alphaTab instead: a reference, not ground truth',
		})
		.use(timing)
		.action(async (opts, { log, fs, invocationDir }) => {
			const refs = (['muse', 'osmd', 'alpha'] as const).filter(
				(name) => opts[name],
			);
			if (refs.length > 1) {
				throw new Error(`--${refs.join(' and --')} are incompatible`);
			}
			// The reference renderers are different renderers entirely; no Config.
			if (refs.length > 0 && opts.config) {
				throw new Error(`--config and --${refs[0]} are incompatible`);
			}
			await render({ ...opts, cwd: invocationDir, log, fs });
		});

	app
		.command('reach')
		.description(
			'render complete musicxml scores and check every slur, tie and hairpin starts at its start note and reaches its stop note, or the system end and resumes after a break; fails when one falls short',
		)
		.option('input', z.string(), {
			description:
				'complete musicxml files, comma separated (not a vex slice, which restores spans at its cuts)',
		})
		.use(timing)
		.action((opts, { log, fs, invocationDir }) =>
			reach({
				inputs: opts.input.split(',').map((p) => p.trim()),
				cwd: invocationDir,
				log,
				fs,
			}),
		);

	app
		.command('slice')
		.description('extract measures from a musicxml file into a smaller one')
		.option('coordinate', z.enum(['label', 'position'] as const), {
			default: 'label' as const,
			description:
				'label: match printed measure numbers (all occurrences). position: 1-based source measure ordinals, shared across parts; count every measure including pickups, without restarting at movements or expanding repeats. Requires equal measure counts in all parts; preserves labels and document order',
		})
		.option('policy', z.enum(['standalone', 'raw'] as const), {
			default: 'standalone' as const,
			description:
				'standalone: play retained measures once in source order; remove all repeats, endings and D.C./D.S./Fine/To Coda navigation, even within the slice; restore direction spans and measure styles at cuts, preserving note-anchored endpoints. raw: preserve markings across cuts',
		})
		.option('input', z.string(), { description: 'input musicxml file' })
		.option('measures', z.string(), {
			description: "measures to keep, e.g. '1,3-5,8'",
		})
		.option('output', z.string().optional(), {
			description: 'output musicxml path (default: ./<input>.slice.musicxml)',
		})
		.action((opts, { log, fs, invocationDir }) =>
			slice({ ...opts, cwd: invocationDir, log, fs }),
		);

	app
		.command('readme')
		.description(
			"record the root README's example images and gifs from fixture slices",
		)
		.option('output', z.string().optional(), {
			description: 'output directory (default: .github/readme)',
		})
		.use(timing)
		.action((opts, { log, fs, invocationDir }) =>
			readme({ ...opts, cwd: invocationDir, log, fs }),
		);

	app
		.command('validate')
		.description(
			'validate a musicxml file against the MusicXML XSD with xmllint',
		)
		.option('input', z.string(), { description: 'input musicxml file' })
		.action((opts, { ps, invocationDir }) =>
			validate({ input: opts.input, cwd: invocationDir, ps }),
		);

	app
		.command('coverage')
		.description(
			'sync the MusicXML coverage table with the schema and check its fixtures',
		)
		.action((_opts, { log, fs }) => coverage({ log, fs }));

	app
		.command('perf')
		.option('corpus', z.string().optional(), {
			default: undefined,
			description:
				'opt-in directory of MusicXML inputs, relative to the invocation directory',
		})
		.option('output', z.string().optional(), {
			default: undefined,
			description: 'write timing rows as JSON to this path',
		})
		.description(
			'render every musicxml fixture through vexml, osmd, and alphatab once (after an untimed warm-up render per engine) and tabulate time and output size; pattern filters by filename',
		)
		.arg('pattern', z.string().optional(), {
			default: undefined,
			description: 'filter fixtures by filename',
		})
		.option('ui', bool, {
			...flag,
			description: 'also watch the run, and compare the outputs, in a browser',
		})
		.use(timing)
		.action((opts, { log, fs, invocationDir }) =>
			runPerfCommand({
				corpus: opts.corpus,
				pattern: opts.pattern,
				output: opts.output,
				ui: opts.ui,
				invocationDir,
				clock,
				log,
				fs,
			}),
		);
}
