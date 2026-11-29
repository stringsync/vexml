import { VexFlow } from 'vexflow/core';
import {
	DEFAULT_FONT_CONFIG,
	type FontConfig,
	type FontFile,
	type FontOverride,
} from './config';
import { UNICODE_RANGE } from './constants';
import { FontFamilies } from './font-families';
import type { FontLoader, FontSample } from './font-loader';

// DOM-derived dedup: injected <style>/<link> elements are tagged with data attributes
// (data-vexml-font-face="family|url", data-vexml-google-fonts) and checked before
// injecting, so the document itself tracks what's been injected: no process-global
// state. It tracks injected DOM, not font choices.
export class DefaultFontLoader implements FontLoader {
	/** @param bravura the files to fetch Bravura from when the caller names no notation url:
	 * outside tests, vexml's common subset first and the whole face behind it on the rest
	 * (BRAVURA_COMMON_URL, BRAVURA_URL). */
	constructor(private readonly bravura: readonly FontFile[]) {}

	/** Inject the requested fonts, wait until they are resident, and return the resolved
	 * family names. The family-name fallbacks are applied here, once, from
	 * DEFAULT_FONT_CONFIG, callers (the CSS variables) and the VexFlow.setFonts call
	 * below reuse the returned names instead of defaulting again. */
	async load(
		container: HTMLElement,
		config?: FontConfig,
	): Promise<{ notation: string; text: string }> {
		const families = new FontFamilies(config);
		const { notation, text } = families;
		if (typeof document === 'undefined') {
			return { notation, text }; // SSR guard
		}

		this.injectNotationFont(config?.notation);
		this.injectTextFont(config?.text);
		this.applyFontVariables(container, families);
		// VexFlow engraves glyphs in whatever face its global font stack names, not the
		// --vexml-font-notation CSS var. setFonts sets a CSS font-family stack the browser falls
		// through per glyph: music glyphs (noteheads, clefs, the stacked "TAB" clef) come from the
		// notation font, and everything VexFlow types (tab fret numbers, "H"/"P", bend/annotation
		// labels) from the next family that has the letter, so it matches the part labels (both
		// default to Source Sans 3). The trailing sans-serif keeps text off the browser's serif
		// default. Families MUST be quoted: an unquoted multi-word name like Source Sans 3 makes
		// the whole CSS font string invalid and every glyph falls back to serif. Reset each call
		// so one render's font choice can't leak into the next.
		// vexflow 5.1+ gives text its own stack, led by Academico unless told otherwise. Put the
		// text font ahead of the notation font so spaces (U+0020) and Latin characters come from
		// the text font instead of Bravura (whose space is 100/1000 em), while SMuFL glyphs such
		// as lyric elisions still fall through to the notation font.
		VexFlow.setFonts(`'${notation}'`, `'${text}'`, 'sans-serif');
		VexFlow.setTextFonts(`'${text}'`, `'${notation}'`, 'sans-serif');
		await this.settle(notation, text);
		return { notation, text };
	}

	/** A face split by unicode-range loads each file on the first glyph it covers, and settle
	 * waits only on the staples, so a rarer glyph (an ornament, a lyric's accented letter) may
	 * have been measured in a fallback. Loading what the render measured and comparing each
	 * matched face's status from before tells whether it was. */
	async ensure(samples: readonly FontSample[]): Promise<boolean> {
		if (typeof document === 'undefined' || !document.fonts) {
			return false;
		}
		const cold = new Set<FontFace>();
		document.fonts.forEach((face) => {
			if (face.status !== 'loaded') {
				cold.add(face);
			}
		});
		if (cold.size === 0) {
			return false;
		}
		const loaded = await Promise.all(
			samples.map(({ font, text }) =>
				// A face that fails to load leaves its glyphs on the fallback either way.
				document.fonts.load(font, text).catch(() => []),
			),
		);
		return loaded.some((faces) =>
			faces.some((face) => cold.has(face) && face.status === 'loaded'),
		);
	}

	/** Wait until the resolved faces are resident, so layout never measures text against
	 * fallback metrics. Chromium loads a face lazily on first use, and the pipeline
	 * positions every text glyph (tab fret digits, part labels, annotations) by
	 * measuring it; a cold face measures with substitute metrics and the glyphs land in
	 * the wrong place once the real face arrives. Faces the loader can see
	 * (@font-face injections, the Google Fonts link) sit in
	 * document.fonts and are awaited directly; a bare family (FontOverride.url absent,
	 * a system font) is invisible to the CSS Font Loading API, so it is forced resident
	 * by measuring a probe span and waiting for the measurement to stop changing. */
	private async settle(notation: string, text: string): Promise<void> {
		// Partial DOM (unit-test fakes, exotic embedders): nothing to wait for. Real
		// browser renders always have fonts, a body, and rAF.
		if (
			!document.fonts ||
			!document.body ||
			!globalThis.requestAnimationFrame
		) {
			return;
		}
		// DOM-derived dedup, like the injectors above: one settled marker per family pair,
		// so re-renders skip the probe entirely. Families are FontFamilies.sanitize'd, so
		// the key is safe to embed in the attribute selector.
		const key = `${notation}|${text}`;
		if (
			document.head.querySelector(`meta[data-vexml-fonts-settled="${key}"]`)
		) {
			return;
		}

		// Sample text chooses which glyphs must load: SMuFL staples for the notation face
		// (clefs, a notehead, the flat/sharp pair), and the digits/letters the text face
		// renders (fret numbers are the metrics-sensitive worst case). Weights mirror what
		// a render can use: the Google Fonts link loads 300/400/600; a face that lacks a
		// weight just resolves to the nearest one, which is harmless to await.
		await this.googleFontsSettled();
		const specs: Array<{ font: string; sample: string }> = [
			// G clef, F clef, black notehead, flat, sharp: the SMuFL staples every score paints.
			{ font: `1em '${notation}'`, sample: '\uE050\uE062\uE0A4\uE260\uE262' },
			...[300, 400, 600].map((weight) => ({
				font: `${weight} 1em '${text}'`,
				sample: '0123456789 HPabcdefgh',
			})),
		];
		await Promise.all(
			specs.map(({ font, sample }) => document.fonts.load(font, sample)),
		);

		// The probe: paint each face/weight offscreen and re-measure until two consecutive
		// frames agree. A resident face settles on the second look (one frame); a lazy
		// system face gets its load triggered by the first measurement and converges as
		// soon as the real metrics arrive. Bounded so a pathological environment degrades
		// to today's behavior instead of hanging the render.
		const probe = document.createElement('div');
		probe.style.cssText =
			'position:absolute;visibility:hidden;left:-9999px;top:0';
		for (const { font, sample } of specs) {
			const span = document.createElement('span');
			span.style.font = font;
			span.textContent = sample;
			probe.appendChild(span);
		}
		document.body.appendChild(probe);
		try {
			let previous = '';
			for (let attempt = 0; attempt < 20; attempt++) {
				const widths = Array.from(probe.children)
					.map((span) => span.getBoundingClientRect().width)
					.join();
				if (widths === previous) {
					break;
				}
				previous = widths;
				await document.fonts.ready;
				await new Promise(requestAnimationFrame);
			}
		} finally {
			probe.remove();
		}

		const settled = document.createElement('meta');
		settled.setAttribute('data-vexml-fonts-settled', key);
		document.head.appendChild(settled);
	}

	private injectNotationFont(override?: FontOverride): void {
		// A URL: inject the caller's own @font-face, and nothing else, so the one face the
		// page decodes is the file they host.
		const family = override?.family ?? DEFAULT_FONT_CONFIG.notation.family;
		if (this.injectFiles(family, override, 'block')) {
			return;
		}
		// Bravura with no URL (no notation config, or one that only sets a color): vexml's
		// own shipped woff2 files. vexml imports vexflow/core, which embeds no fonts, so
		// without this nothing would define the face.
		if (family === DEFAULT_FONT_CONFIG.notation.family) {
			this.injectFiles(family, { faces: this.bravura }, 'block');
		}
		// Any other family alone: assume it's already available (a system font or the
		// caller's own @font-face), per FontOverride.url, so it resolves with no fetch.
	}

	private injectTextFont(override?: FontOverride): void {
		const family = override?.family ?? DEFAULT_FONT_CONFIG.text.family;
		if (this.injectFiles(family, override, 'swap')) {
			return;
		}
		// No family (no text config, or one that only sets a color): load the default
		// (Source Sans 3) from Google Fonts. A family alone: assume it's already available (a
		// system font or the caller's own @font-face), per FontOverride.url: inject nothing, so
		// the family resolves synchronously with no network fetch.
		if (!override?.family) {
			this.injectGoogleFonts();
		}
	}

	/* The caller's own files, `faces` or the one `url`: false when they named none. */
	private injectFiles(
		family: string,
		override: FontOverride | undefined,
		display: 'block' | 'swap',
	): boolean {
		const files =
			override?.faces ?? (override?.url ? [{ url: override.url }] : []);
		for (const file of files) {
			this.injectFontFace(family, file.url, display, file.unicodeRange);
		}
		return files.length > 0;
	}

	private injectGoogleFonts(): void {
		// Dedup via the data-vexml-google-fonts marker on the injected <link>.
		if (document.head.querySelector('link[data-vexml-google-fonts]')) {
			return;
		}
		const link = document.createElement('link');
		link.rel = 'stylesheet';
		link.href =
			'https://fonts.googleapis.com/css2?family=Source+Sans+3:wght@300;400;600&display=swap';
		link.setAttribute('data-vexml-google-fonts', '');
		// Marked once the request ends either way, so a later render can tell a failed
		// stylesheet (blocked, offline) from one still loading.
		const settle = () =>
			link.setAttribute('data-vexml-google-fonts', 'settled');
		link.addEventListener('load', settle, { once: true });
		link.addEventListener('error', settle, { once: true });
		document.head.appendChild(link);
	}

	/** The stylesheet defines the Source Sans 3 faces, so until it arrives document.fonts
	 * has nothing to load and settle would measure against the fallback face. */
	private async googleFontsSettled(): Promise<void> {
		const link = document.head.querySelector<HTMLLinkElement>(
			'link[data-vexml-google-fonts]',
		);
		if (!link || link.getAttribute('data-vexml-google-fonts') === 'settled') {
			return;
		}
		await new Promise((resolve) => {
			link.addEventListener('load', resolve, { once: true });
			link.addEventListener('error', resolve, { once: true });
		});
	}

	private injectFontFace(
		family: string,
		url: string,
		display: 'block' | 'swap',
		unicodeRange?: string,
	): void {
		family = FontFamilies.sanitize(family);
		url = FontFamilies.sanitize(url);
		// render's config check refused any other range; this one could end the rule early.
		const range =
			unicodeRange && UNICODE_RANGE.test(unicodeRange)
				? `\n\t\t\t\tunicode-range: ${unicodeRange};`
				: '';
		const key = `${family}|${url}`;
		// Dedup via the data-vexml-font-face marker on the injected <style>. The key is safe
		// to embed in the attribute selector: FontFamilies.sanitize already stripped quotes and
		// backslashes.
		if (document.head.querySelector(`style[data-vexml-font-face="${key}"]`)) {
			return;
		}

		const style = document.createElement('style');
		style.setAttribute('data-vexml-font-face', key);
		style.textContent = `
			@font-face {
				font-family: '${family}';
				src: url('${url}') format('woff2');
				font-weight: normal;
				font-style: normal;
				font-display: ${display};${range}
			}
		`;
		document.head.appendChild(style);
	}

	// Scopes CSS variables to the render container (not :root) so two render() calls
	// on the same page can use different fonts independently.
	private applyFontVariables(
		container: HTMLElement,
		families: FontFamilies,
	): void {
		container.style.setProperty(
			'--vexml-font-notation',
			families.notationStack,
		);
		container.style.setProperty('--vexml-font-text', families.textStack);
	}
}
