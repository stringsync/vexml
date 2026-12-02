import * as path from 'node:path';
import type { ConfigInput } from '@stringsync/vexml';
import {
	captureLayout,
	type EvalRenderer,
	type Image,
	type RenderResult,
	renderers,
	type ScoreLayout,
	type VexmlContext,
} from '@vexml/renderer';
import { type Fs, NodeFs } from 'core/system';

export interface EvalOptions<A = undefined> {
	/** fn's second argument. */
	arg?: A;
	/** Slows the tab's CPU by that factor for the render and the fn, for timing under a
	 * slow device. */
	cpuThrottle?: number;
}

const DATA_DIR = path.resolve(import.meta.dir, './__data__');

// Each image render() made, by its very buffer, with where its notation landed: the
// screenshot matcher writes it beside a diff, so a review can name what a mark covers.
const layouts = new WeakMap<Image, ScoreLayout>();

/** The layout of an image render() made, or undefined for any other image. */
export function layoutOf(image: Image): ScoreLayout | undefined {
	return layouts.get(image);
}

/**
 * Renders corpus fixtures with vexml. Fixture paths resolve against the suite's data
 * directory, and both fonts default to the families the Docker image installs, so a
 * test states only what it is about. Use the shared `testing` instance from setup.ts.
 */
export class Testing {
	constructor(private readonly fs: Fs = new NodeFs()) {}

	/* render/eval mirror the Renderer/EvalRenderer verbs. setup.ts constructs the run's
	 * one shared instance (`testing`); importing a module never constructs anything. */

	/** Render a corpus file and return its pixels. */
	async render(file: string, config: ConfigInput = {}): Promise<Image> {
		const { image, result } = await (await this.vexml(file, config)).eval(
			captureLayout,
		);
		layouts.set(image, result);
		return image;
	}

	/** Render a corpus file and run fn against the live render (see EvalRenderer for
	 * the no-closures contract). The image reflects whatever fn did. `opts.arg` is fn's
	 * second argument. */
	async eval<T, A = undefined>(
		file: string,
		config: ConfigInput,
		fn: (ctx: VexmlContext, arg: A) => T | Promise<T>,
		opts: EvalOptions<A> = {},
	): Promise<RenderResult<T>> {
		return (await this.vexml(file, config, opts.cpuThrottle)).eval(
			fn,
			opts.arg,
		);
	}

	/** Like eval, but takes no screenshot, for checks that only read back a result. */
	async inspect<T, A = undefined>(
		file: string,
		config: ConfigInput,
		fn: (ctx: VexmlContext, arg: A) => T | Promise<T>,
		opts: EvalOptions<A> = {},
	): Promise<T> {
		return (await this.vexml(file, config, opts.cpuThrottle)).inspect(
			fn,
			opts.arg,
		);
	}

	/** A corpus fixture's text, for the rare eval fn that needs one as its arg. */
	fixture(file: string): Promise<string> {
		return this.fs.read(path.join(DATA_DIR, file));
	}

	private async vexml(
		file: string,
		config: ConfigInput,
		cpuThrottle?: number,
	): Promise<EvalRenderer<VexmlContext>> {
		const fixturePath = path.join(DATA_DIR, file);
		const withFonts = this.withDefaultFonts(config);
		return file.endsWith('.mxl')
			? renderers.vexml({
					mxl: await this.fs.readBytes(fixturePath),
					config: withFonts,
					cpuThrottle,
				})
			: renderers.vexml({
					musicXML: await this.fs.read(fixturePath),
					config: withFonts,
					cpuThrottle,
				});
	}

	/* Default both fonts to the families the Docker image installs as system fonts (see
	 * Dockerfile). Passing a family with no URL takes the font loader's "already
	 * available" path : the browser resolves it locally instead of fetching Bravura's
	 * woff2 or Source Sans 3 from the Google Fonts CDN, so renders never touch the
	 * network. A test that sets fonts.notation or fonts.text (spread last) overrides
	 * the default. */
	private withDefaultFonts(config: ConfigInput): ConfigInput {
		return {
			...config,
			fonts: {
				notation: { family: 'Bravura' },
				text: { family: 'Source Sans 3' },
				...config.fonts,
			},
		};
	}
}
