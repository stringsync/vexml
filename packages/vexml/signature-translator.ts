import type { Clef, Key, Time } from '@stringsync/mdom';
import {
	type Clef as ClefGlyph,
	StaveNote,
	VexFlow,
	Clef as VexflowClef,
} from 'vexflow/core';
import { Appearance, type GlyphType } from './appearance';
import { ACCIDENTAL_CODES } from './chord-translator';
import type { CustomKeyAccidental } from './custom-key-signature';
import type {
	ExtendedTimeSpec,
	TimeFace,
	TimeSeparator,
} from './extended-time-signature';
import type { MidKeySpec } from './mid-key-note';
import type { MidTimeSpec } from './mid-time-note';
import { theoreticalKeySpec } from './theoretical-key';

/*
 * Translates an mdom clef, key and time to the specs vexflow draws a stave's signature from.
 * StaveBuilder engraves these, while the layout and draw passes compare the specs across
 * measures to tell a signature that actually changed from one merely restated.
 */
export class SignatureTranslator {
	private appearance = Appearance.NONE;

	/* Draw the clefs translated from here on in the document's glyphs (Appearance.NONE for
	 * vexflow's own). The layout sets it before it measures, so both passes draw alike. */
	useAppearance(appearance: Appearance): void {
		this.appearance = appearance;
	}

	/*
	 * The vexflow spec a <key> draws from, or null when it has no <fifths> to draw (a
	 * non-traditional key, or none). VexFlow keys the tonic note for major but wants an 'm'
	 * suffix for minor ('Am', 'G#m'); the bare minor tonic ('G#') is rejected as a bad key spec.
	 * A theoretical key past ±7 has no tonic spec, so it goes by its count ('flats_8').
	 */
	// vet-ignore noop-objects-over-null: a key with no <fifths> draws no traditional signature; absence is score data
	vexflowKeySpec(key: Key | null): string | null {
		if (key?.rootNote) {
			return key.mode === 'minor' ? `${key.rootNote}m` : key.rootNote;
		}
		return theoreticalKeySpec(key?.fifths ?? null);
	}

	/*
	 * MusicXML <time> -> vexflow time-signature spec: 'C' (common), 'C|' (cut), or
	 * "beats/beat-type". null when there's nothing drawable. Compare signatures with
	 * timeSignatureKey, not this: a symbol hides the meter it stands for.
	 */
	// vet-ignore noop-objects-over-null: a measure can lack a time signature; absence is score data
	timeSignatureSpec(time: Time | null): string | null {
		if (time?.symbol === 'common') {
			return 'C';
		}
		if (time?.symbol === 'cut') {
			return 'C|';
		}
		// symbol="single-number" prints the beat count alone. vexflow reads a spec with no '/'
		// as a lone numerator and centers it vertically between the two signature lines.
		if (time?.symbol === 'single-number' && time.beats) {
			return time.beats;
		}
		const extended = this.extendedTimeSpec(time);
		if (extended) {
			return JSON.stringify(extended);
		}
		if (time?.beats && time?.beatType) {
			return `${time.beats}/${time.beatType}`;
		}
		return null;
	}

	/*
	 * The equality key for detecting a meter change: the spec, plus the meter a symbol
	 * stands for, so C over 2/2 then C over 4/4 is a change drawn again, as is 3/4 then
	 * 3/8 under symbol="single-number". null when nothing is drawable.
	 */
	// vet-ignore noop-objects-over-null: a measure can lack a time signature; absence is score data
	timeSignatureKey(time: Time | null): string | null {
		const spec = this.timeSignatureSpec(time);
		if (spec === null || !time?.symbol) {
			return spec;
		}
		return `${spec}@${time.beats ?? ''}/${time.beatType ?? ''}`;
	}

	/*
	 * The parts of a <time> vexflow's spec string cannot say: a note glyph as the denominator
	 * (symbol="note"/"dotted-note"), several beats/beat-type pairs and an <interchangeable> second meter. Null for a plain
	 * signature, which timeSignatureSpec hands to vexflow as before.
	 */
	// vet-ignore noop-objects-over-null: a measure can lack a time signature; absence is score data
	extendedTimeSpec(time: Time | null): ExtendedTimeSpec | null {
		if (!time?.beats || !time.beatType) {
			return null;
		}
		const symbol = time.symbol;
		const noted = symbol === 'note' || symbol === 'dotted-note';
		const interchangeable = time.interchangeable;
		// Each beats/beat-type pair of the second meter is one fraction, joined by a plus sign.
		const others = (interchangeable?.components ?? [])
			.map((pair) => ({
				beats: pair.beats.trim(),
				beatType: pair.beatType.trim(),
			}))
			.filter((pair) => pair.beats && pair.beatType);
		const hasOther = others.length > 0;
		// A composite meter writes several beats/beat-type pairs, printed side by side as 2/4 + 3/8.
		const pairs = time.components?.length
			? time.components
			: [{ beats: time.beats, beatType: time.beatType }];
		const separator = this.timeSeparator(time);
		if (!noted && !hasOther && pairs.length < 2 && !separator) {
			return null;
		}
		return {
			separator,
			faces: pairs.map((pair) =>
				this.timeFace(pair.beats, pair.beatType, noted ? symbol : null),
			),
			interchange: hasOther
				? {
						relation: interchangeable?.relation?.trim() ?? null,
						faces: others.map((pair) =>
							this.timeFace(
								pair.beats,
								pair.beatType,
								interchangeable?.symbol === 'note' ||
									interchangeable?.symbol === 'dotted-note'
									? interchangeable.symbol
									: null,
							),
						),
					}
				: null,
		};
	}

	// <time separator>: null for "none", the default, which vexflow's stacked digits already are.
	private timeSeparator(time: Time): TimeSeparator | null {
		const separator = time.getAttribute('separator');
		return separator && SEPARATORS.has(separator)
			? (separator as TimeSeparator)
			: null;
	}

	/*
	 * The key a change from `prevKey` to `key` cancels with naturals, or null when it cancels
	 * none. A <cancel> names the cancelled key by its fifths and may move the naturals after the
	 * new key or before the barline. Without one, a change to C major or A minor (0 fifths)
	 * cancels the previous key with naturals, and a cautionary key at a system end does too
	 * (`cautionary`); a mid-system change between two keys that both carry accidentals prints
	 * the new key alone (contemporary practice).
	 */
	// vet-ignore noop-objects-over-null: a measure can lack a key signature; absence is score data
	keyCancel(
		key: Key | null,
		prevKey: Key | null,
		cautionary = false,
	): KeyCancel | null {
		const cancel = key?.child('cancel');
		const cancelled = Number(cancel?.text?.trim());
		const spec = FIFTHS_KEYS[cancelled + 7] ?? theoreticalKeySpec(cancelled);
		if (cancel && spec) {
			const location = cancel.getAttribute('location');
			return {
				spec,
				location:
					location === 'right' || location === 'before-barline'
						? location
						: 'left',
			};
		}
		const prevSpec = this.vexflowKeySpec(prevKey);
		if (!prevSpec) {
			return null;
		}
		if (!cautionary && (key?.fifths ?? 0) !== 0) {
			return null;
		}
		return { spec: prevSpec, location: 'left' };
	}

	// A dotted-note denominator is the beat of a compound meter: 6/8 reads as 2 over a dotted
	// quarter. A meter whose beats do not group in threes has no such beat, so it falls back
	// to the plain note.
	private timeFace(
		beats: string,
		beatType: string,
		note: string | null,
	): TimeFace {
		if (note !== 'dotted-note') {
			return {
				beats,
				beatType,
				note: note === 'note' ? 'note' : null,
			};
		}
		const count = Number(beats);
		const unit = Number(beatType) / 2;
		if (Number.isInteger(count) && count % 3 === 0 && unit >= 1) {
			return {
				beats: String(count / 3),
				beatType: String(unit),
				note: 'dotted-note',
			};
		}
		return { beats, beatType, note: 'note' };
	}

	/*
	 * A <key>'s non-traditional accidentals: the <key-step>/<key-alter>(/<key-accidental>)
	 * triples MusicXML writes instead of <fifths>, as the glyph list a CustomKeySignature draws,
	 * in the order given rather than in circle-of-fifths order. Empty when the key is an ordinary
	 * <fifths> one (or carries nothing at all), which is the signal to use the plain key spec.
	 */
	customKeyAccidentals(key: Key, clef: string): CustomKeyAccidental[] {
		const out: CustomKeyAccidental[] = [];
		for (const alteration of key.alterations) {
			const named = alteration.accidental;
			const type =
				(named ? ACCIDENTAL_CODES[named] : undefined) ??
				KEY_ALTER_CODES[String(alteration.alter)];
			if (!type) {
				continue;
			}
			out.push({
				type,
				line: this.keySignatureLine(alteration.step, alteration.octave, clef),
				step: alteration.step,
				alter: alteration.alter,
			});
		}
		return out;
	}

	/*
	 * Each pitch step's alteration in `key` (1 sharp, -1 flat, 0 natural, ...), omitting
	 * unaltered steps. Empty for C major / A minor or a missing key.
	 */
	keyAlters(key: Key | null): ReadonlyMap<string, number> {
		return keyAltersOf(key);
	}

	/*
	 * MusicXML <clef> sign + line -> vexflow clef name. A clef sits on the staff line its
	 * <line> names (1 = bottom), so a G, F or C clef off its default line is a different clef:
	 * French violin, baritone or sub-bass F, soprano, mezzo-soprano or baritone C. A line
	 * vexflow has no clef for, or none at all, takes the sign's default; unknown signs draw treble.
	 */
	vexflowClef(sign: string, line: number | null): string {
		switch (sign) {
			case 'F':
				return line === null ? 'bass' : (F_CLEFS[line] ?? 'bass');
			case 'C':
				return line === null ? 'alto' : (C_CLEFS[line] ?? 'alto');
			case 'G':
				return line === 1 ? 'french' : 'treble';
			case 'percussion':
				return 'percussion';
			default:
				return 'treble';
		}
	}

	/*
	 * The vexflow clef a <clef> draws as. An additional clef (a cue clef, or a second clef
	 * sharing the staff) ignores its <line>, per the spec, and takes its sign's usual one.
	 */
	clefName(clef: Clef): string {
		return this.vexflowClef(
			clef.sign,
			clef.getAttribute('additional') === 'yes' ? null : clef.line,
		);
	}

	/*
	 * The vexflow clef a <clef> draws its glyph as. Usually clefName, but a TAB clef on a
	 * notation staff (a part that changes to TAB after opening on another clef) draws the
	 * tab clef glyph while its notes keep clefName's treble placement.
	 */
	drawnClefName(clef: Clef): string {
		return clef.sign === 'TAB' ? 'tab' : this.clefName(clef);
	}

	/*
	 * How big a clef draws. `change` is the size a clef with no size attribute takes: small for a
	 * change after the system opening, full for the opening itself. size="cue" and "grace-cue"
	 * draw small, "full" at full size even mid-system, and "large" a fifth larger than full.
	 */
	// vet-ignore noop-objects-over-null: a measure can lack a clef; absence is score data
	clefSize(clef: Clef | null, change: boolean): ClefSize {
		switch (clef?.getAttribute('size')) {
			case 'cue':
			case 'grace-cue':
				return { size: 'small', scale: 1 };
			case 'full':
				return { size: 'default', scale: 1 };
			case 'large':
				return { size: 'default', scale: 1.2 };
			default:
				return { size: change ? 'small' : 'default', scale: 1 };
		}
	}

	/*
	 * A clef's DRAWN identity: the vexflow clef name plus any octave annotation, or null
	 * when there is no clef. Two clefs that engrave to the same glyph share a signature
	 * (C/3 and C/5 are both 'alto'), so comparing signatures across measures spots a clef
	 * change that is actually visible instead of redrawing an identical glyph.
	 */
	// vet-ignore noop-objects-over-null: a measure can lack a clef; absence is score data
	vexflowClefSpec(clef: Clef | null): string | null {
		return clef
			? `${this.drawnClefName(clef)}|${this.vexflowClefAnnotation(clef.octaveChange) ?? ''}`
			: null;
	}

	/*
	 * Whether `clef` engraves as a change from `prev`, the clef in effect before it. A
	 * <sign>none</sign> clef shows nothing, so it is never a change, and the clef after one is
	 * always a change even when `none` translates to the same vexflow clef.
	 */
	// vet-ignore noop-objects-over-null: a measure can lack a clef; absence is score data
	isClefChange(clef: Clef, prev: Clef | null): boolean {
		if (clef.sign === 'none') {
			return false;
		}
		return (
			prev?.sign === 'none' ||
			this.vexflowClefSpec(clef) !== this.vexflowClefSpec(prev)
		);
	}

	/*
	 * ScoreReader.midClefsOf output resolved to what vexflow draws, so the layout and draw
	 * passes hand the tickable builder the same specs.
	 */
	midClefSpecs(
		changes: readonly { beat: number; clef: Clef }[],
	): MidClefSpec[] {
		return changes.map(({ beat, clef }) => {
			const sizeAttr = clef.getAttribute('size');
			return {
				beat,
				clef: this.clefName(clef),
				drawn: this.drawnClefName(clef),
				annotation: this.vexflowClefAnnotation(clef.octaveChange),
				size: this.clefSize(clef, true),
				glyph: this.clefGlyph(
					this.drawnClefName(clef),
					this.vexflowClefAnnotation(clef.octaveChange),
				),
				cue:
					clef.getAttribute('additional') === 'yes' ||
					sizeAttr === 'cue' ||
					sizeAttr === 'grace-cue',
				source: clef,
			};
		});
	}

	/*
	 * ScoreReader.midKeysOf output resolved to what MidKeyNote draws inline, tracking the
	 * active clef and previous key across changes in the same measure so cancellation
	 * naturals and accidental lines match what is in effect at each beat.
	 */
	midKeySpecs(
		changes: readonly { beat: number; key: Key }[],
		opts: MidKeySpecsOptions,
	): MidKeySpec[] {
		const specs: MidKeySpec[] = [];
		let prevKey = opts.initialKey;
		let activeClef = opts.initialClef;
		let clefIndex = 0;
		for (const { beat, key } of changes) {
			while (
				clefIndex < opts.midClefs.length &&
				(opts.midClefs[clefIndex]?.beat ?? Infinity) <= beat + 1e-6
			) {
				activeClef = opts.midClefs[clefIndex]?.clef ?? activeClef;
				clefIndex++;
			}
			const custom = this.customKeyAccidentals(key, activeClef);
			const sameFifths =
				custom.length === 0 &&
				(prevKey?.alterations.length ?? 0) === 0 &&
				key.fifths !== null &&
				key.fifths === prevKey?.fifths &&
				!key.child('cancel');
			const changed =
				!sameFifths && opts.keyIdentity(key) !== opts.keyIdentity(prevKey);
			const cancel =
				custom.length === 0 && !sameFifths
					? this.keyCancel(key, prevKey)
					: null;
			if (!changed && !cancel) {
				prevKey = key;
				continue;
			}
			const keySpec = this.vexflowKeySpec(key);
			if (custom.length > 0 || keySpec) {
				specs.push({
					beat,
					keySpec: keySpec ?? 'C',
					cancelSpec: cancel?.spec,
					naturalsAfter: cancel?.location === 'right',
					clef: activeClef,
					custom,
					source: key,
				});
			}
			prevKey = key;
		}
		return specs;
	}

	/*
	 * ScoreReader.midTimesOf output resolved to what MidTimeNote draws inline.
	 */
	midTimeSpecs(
		changes: readonly { beat: number; time: Time }[],
	): MidTimeSpec[] {
		const specs: MidTimeSpec[] = [];
		for (const { beat, time } of changes) {
			const spec = this.timeSignatureSpec(time);
			if (!spec) {
				continue;
			}
			specs.push({
				beat,
				spec,
				extended: this.extendedTimeSpec(time),
				source: time,
			});
		}
		return specs;
	}

	/*
	 * The glyph the document's `<appearance>` draws a vexflow clef with in place of vexflow's
	 * own, or null to keep vexflow's. Keyed by the glyph vexflow would draw, so every C clef
	 * line takes the c-clef glyph, and an F clef with an octave numeral keeps its own.
	 */
	clefGlyph(name: string, annotation: string | undefined): string | null {
		const code = VexflowClef.types[name]?.code;
		const { Glyphs } = VexFlow;
		let type: GlyphType | null = null;
		if (code === Glyphs.cClef) {
			type = 'c-clef';
		} else if (code === Glyphs.fClef && !annotation) {
			type = 'f-clef';
		} else if (code === Glyphs.gClef && annotation === '8vb') {
			type = 'g-clef-ottava-bassa';
		} else if (code === Glyphs.unpitchedPercussionClef1) {
			type = 'percussion-clef';
		}
		return type ? this.appearance.glyph(type) : null;
	}

	/*
	 * MusicXML <clef-octave-change> -> vexflow clef annotation ('8va'/'8vb'/'15ma'/'15mb'),
	 * drawn as the small octave numeral above/below the clef glyph. vexflow only carries an
	 * octave annotation on G/F clefs, so other clefs and larger shifts fall back to no annotation.
	 */
	vexflowClefAnnotation(octaveChange: number | null): string | undefined {
		if (octaveChange === 1) {
			return '8va';
		}
		if (octaveChange === -1) {
			return '8vb';
		}
		if (octaveChange === 2) {
			return '15ma';
		}
		if (octaveChange === -2) {
			return '15mb';
		}
		return undefined;
	}

	/*
	 * The staff line a key-signature accidental on `step` sits at, in the coordinates
	 * KeySignature draws in (0 = top line, +1 per line downward). `octave` pins it outright:
	 * MusicXML's <key-octave>. Without one, the accidental takes the highest position that still
	 * lands on the stave, which is where the traditional signatures put every flat and most
	 * sharps, so an unpinned custom signature reads like an ordinary one.
	 *
	 * The position comes from a throwaway StaveNote rather than a hand-rolled clef table: vexflow
	 * already resolves step/octave against every clef it knows. Its key props count lines
	 * bottom-up from below the stave, which is why the flip is `5 -` and not `4 -`: a note drawn
	 * at key-prop line L lands on Stave.getYForNote(L), and that is getYForLine(5 - L).
	 * ponytail: the flip assumes a 5-line stave. A non-traditional signature on a reduced stave
	 * would sit as if the missing lines were there; no fixture has one.
	 */
	private keySignatureLine(
		step: string,
		octave: number | null,
		clef: string,
	): number {
		const lineOf = (o: number) =>
			5 -
			(new StaveNote({
				keys: [`${step.toLowerCase()}/${o}`],
				duration: 'w',
				clef,
			}).getKeyProps()[0]?.line ?? 2);
		if (octave !== null) {
			return lineOf(octave);
		}
		const onStave = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
			.map(lineOf)
			.filter((line) => line >= 0 && line <= 4);
		// Highest on the stave = the smallest line number. Every step has one in every clef, so
		// the middle-line fallback is unreachable in practice.
		return onStave.length > 0 ? Math.min(...onStave) : 2;
	}
}

// MusicXML <key-alter> semitones -> the vexflow accidental code, for a signature written
// without <fifths>. A <key-accidental> naming the glyph outright wins over this (see
// customKeyAccidentals); this is the fallback every exporter can be counted on to imply.
const KEY_ALTER_CODES: Record<string, string> = {
	'-2': 'bb',
	'-1.5': 'db', // three-quarters-flat
	'-1': 'b',
	'-0.5': 'd', // quarter-flat
	'0': 'n',
	'0.5': '+', // quarter-sharp
	'1': '#',
	'1.5': '++', // three-quarters-sharp
	'2': '##',
};

// A <cancel>'s fifths -> the major key it names, for vexflow's key spec.
const FIFTHS_KEYS = [
	'Cb',
	'Gb',
	'Db',
	'Ab',
	'Eb',
	'Bb',
	'F',
	'C',
	'G',
	'D',
	'A',
	'E',
	'B',
	'F#',
	'C#',
];

const SHARP_STEPS = ['F', 'C', 'G', 'D', 'A', 'E', 'B'] as const;
const FLAT_STEPS = ['B', 'E', 'A', 'D', 'G', 'C', 'F'] as const;

const SEPARATORS: ReadonlySet<string> = new Set([
	'horizontal',
	'diagonal',
	'vertical',
	'adjacent',
]);

/** The key a key change cancels, as a vexflow key spec, and where its naturals print. */
export type KeyCancel = {
	spec: string;
	location: 'left' | 'right' | 'before-barline';
};

/** How a clef glyph is sized: vexflow's size name, then a scale on top of it. */
export type ClefSize = {
	size: 'default' | 'small';
	scale: number;
};

/* Draws a vexflow clef with `glyph` (see SignatureTranslator.clefGlyph); null keeps its own. */
export function setClefGlyph(clef: ClefGlyph, glyph: string | null): void {
	if (glyph !== null) {
		clef.code = glyph;
		clef.setText(glyph);
	}
}

/* Scales a vexflow clef glyph past the two sizes vexflow knows (size="large", staff-size). */
export function scaleClefGlyph(glyph: ClefGlyph, scale: number): void {
	if (scale !== 1) {
		glyph.setFontSize(Number.parseFloat(String(glyph.fontInfo.size)) * scale);
	}
}

/*
 * Each pitch step's alteration in `key` (1 sharp, -1 flat, 0 natural, ...), omitting
 * unaltered steps. Empty for C major / A minor or a missing key.
 */
export function keyAltersOf(key: Key | null): ReadonlyMap<string, number> {
	const alters = new Map<string, number>();
	if (!key) {
		return alters;
	}
	if (key.alterations.length > 0) {
		for (const alteration of key.alterations) {
			alters.set(alteration.step, alteration.alter);
		}
		return alters;
	}
	// A theoretical key past ±7 doubles the first steps of the order, up to all seven.
	const fifths = Math.max(-14, Math.min(14, key.fifths ?? 0));
	const steps = fifths > 0 ? SHARP_STEPS : FLAT_STEPS;
	const sign = Math.sign(fifths);
	const count = Math.abs(fifths);
	for (const [i, step] of steps.entries()) {
		if (i < count) {
			alters.set(step, sign * (i + 7 < count ? 2 : 1));
		}
	}
	return alters;
}

/** One mid-measure `<clef>` change, resolved to what vexflow draws and positions notes
 * against. See ScoreReader.midClefsOf. */
export type MidClefSpec = {
	beat: number;
	/** The vexflow clef the notes after it are placed against. */
	clef: string;
	/** The vexflow clef its glyph draws as, when not `clef` (see drawnClefName). */
	drawn?: string;
	annotation: string | undefined;
	size: ClefSize;
	/** The document's glyph for it, or null for vexflow's own (see clefGlyph). */
	glyph: string | null;
	/** True for an additional/cue clef (`additional="yes"` or `size="cue"`/`"grace-cue"`). */
	cue?: boolean;
	/** Underlying mdom `<clef>` element. */
	source?: Clef;
};

/** Context for resolving a measure's mid-measure `<key>` changes (see SignatureTranslator.midKeySpecs). */
export interface MidKeySpecsOptions {
	initialKey: Key | null;
	initialClef: string;
	midClefs: readonly MidClefSpec[];
	keyIdentity: (key: Key | null) => string | null;
}

// The vexflow clef each staff line (1 = bottom) puts an F or C clef on.
const F_CLEFS: Readonly<Record<number, string>> = {
	3: 'baritone-f',
	4: 'bass',
	5: 'subbass',
};
const C_CLEFS: Readonly<Record<number, string>> = {
	1: 'soprano',
	2: 'mezzo-soprano',
	3: 'alto',
	4: 'tenor',
	5: 'baritone-c',
};
