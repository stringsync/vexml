import type { Chord, Note, Technical } from '@stringsync/mdom';
import { Rect } from 'core/geometry';
import {
	Bend,
	Ornament,
	Stem,
	Stroke,
	TabNote,
	type TabStave,
} from 'vexflow/core';
import { TECHNICAL_EDGE_GAP, TECHNICAL_ROW_GAP } from './constants';
import { FERMATA_GLYPHS, NORMAL_FERMATA_GLYPHS } from './fermata-glyphs';
import {
	applyMarkColor,
	ornamentGlyph,
	technicalCode,
} from './notation-translator';
import type { ScoreReader } from './score-reader';
import { smuflGlyph } from './smufl';
import { TabMark } from './tab-mark';
import { TabSlideTick, type TabSlideTickKind } from './tab-slide-tick';
import { TabTextAnnotation } from './tab-text-annotation';
import { TabTremolo } from './tab-tremolo';
import { type ArpeggioJoinScope, UnbrokenArpeggio } from './unbroken-arpeggio';

const TAB_ARTICULATION_SPECS: Record<
	string,
	{ glyph: string | [above: string, below: string]; rank: number }
> = {
	accent: { glyph: '\uE4A0', rank: 15 },
	'strong-accent': { glyph: '\uE4AC', rank: 15 },
	staccato: { glyph: '\uE4A2', rank: 5 },
	tenuto: { glyph: '\uE4A4', rank: 8 },
	staccatissimo: { glyph: ['\uE4A6', '\uE4A7'], rank: 5 },
	'detached-legato': { glyph: ['\uE4A8', '\uE4A9'], rank: 10 },
};

/* VexFlow shorthand articulation codes used by technicalCode() -> raw SMuFL glyphs. */
const TAB_TECHNICAL_SMUFL: Record<string, string> = {
	'a|': '\uE612', // stringsUpBow
	am: '\uE610', // stringsDownBow
	ah: '\uE614', // stringsHarmonic
	ao: '\uE630', // pluckedSnapPizzicatoAbove
	'a+': '\uE633', // pluckedLeftHandPizzicato
};

/*
 * Attach playing marks carried on notes when no notation stave is visible above TAB:
 * pick strokes, taps, fingerings and pluck letters, chord arpeggio arrows, pitch
 * inflections (scoop/plop/doit/falloff), articulations, fermatas, single-note tremolos,
 * and ornaments. Circled <string> numbers are omitted as redundant on TAB.
 */
export function attachTabOnlyPlayingMarks(
	tabNote: TabNote,
	chord: Chord,
	notes: Chord['notes'],
	reader: ScoreReader,
	notationScale: number,
): void {
	addTabTechnicals(tabNote, notes, reader, notationScale);
	addTabArpeggio(tabNote, notes);
	addTabArticulationsAndInflections(tabNote, notes, notationScale);
	addTabFermata(tabNote, chord.lead, notationScale);
	addTabOrnamentsAndTremolo(tabNote, notes, reader, notationScale);
}

function addTabTechnicals(
	tabNote: TabNote,
	notes: Chord['notes'],
	reader: ScoreReader,
	notationScale: number,
): void {
	for (const [index, note] of notes.entries()) {
		const fingerings: Technical[] = [];
		const plucks: Technical[] = [];
		for (const mark of reader.technicalsOf(note)) {
			const type = mark.technicalType;
			if (
				type === 'string' ||
				type === 'fret' ||
				type === 'bend' ||
				type === 'harmonic' ||
				type === 'hammer-on' ||
				type === 'pull-off' ||
				type === 'other-technical'
			) {
				continue;
			}
			if (type === 'fingering') {
				fingerings.push(mark);
				continue;
			}
			if (type === 'pluck') {
				plucks.push(mark);
				continue;
			}
			const explicitPlacement =
				mark.placement === 'above' || mark.placement === 'below';
			const side = mark.placement === 'below' ? 'below' : 'above';
			if (type === 'tap') {
				const text = mark.text?.trim() || 'T';
				tabNote.addModifier(
					applyMarkColor(
						new TabMark(text, {
							side,
							kind: 'text',
							bold: true,
							rank: 20,
							explicitPlacement,
							role: 'technical',
						}).scaleFont(notationScale),
						mark,
					),
					index,
				);
				continue;
			}
			if (type === 'down-bow' || type === 'up-bow') {
				const glyph = type === 'down-bow' ? '\uE610' : '\uE612';
				tabNote.addModifier(
					applyMarkColor(
						new TabMark(glyph, {
							side,
							kind: 'glyph',
							rank: 30,
							explicitPlacement,
							role: 'technical',
						}).scaleFont(notationScale),
						mark,
					),
					index,
				);
				continue;
			}
			const code = technicalCode(mark);
			if (code) {
				const glyph = TAB_TECHNICAL_SMUFL[code] ?? code;
				tabNote.addModifier(
					applyMarkColor(
						new TabMark(glyph, {
							side,
							kind: 'glyph',
							rank: 20,
							explicitPlacement,
							role: 'technical',
						}).scaleFont(notationScale),
						mark,
					),
					index,
				);
			}
		}
		for (const [group, italic, rank] of [
			[fingerings, false, 10],
			[plucks, true, 15],
		] as const) {
			if (group.length === 0) {
				continue;
			}
			const label = formatFingeringText(group);
			if (!label) {
				continue;
			}
			const first = group[0];
			const explicitPlacement =
				first?.placement === 'above' || first?.placement === 'below';
			const side = first?.placement === 'below' ? 'below' : 'above';
			tabNote.addModifier(
				applyMarkColor(
					new TabMark(label, {
						side,
						kind: 'text',
						italic,
						rank,
						explicitPlacement,
						role: 'technical',
					}).scaleFont(notationScale),
					first,
				),
				index,
			);
		}
	}
}

function addTabArpeggio(tabNote: TabNote, notes: Chord['notes']): void {
	const groups = new Map<
		number,
		{
			low: number;
			high: number;
			indices: number[];
			direction: 'up' | 'down' | null;
			joinScope: ArpeggioJoinScope;
		}
	>();
	const scopeRank: Record<ArpeggioJoinScope, number> = {
		none: 0,
		'same-staff': 1,
		'cross-staff': 2,
	};
	notes.forEach((note, index) => {
		const arpeggiate = note.arpeggiate;
		if (!arpeggiate) {
			return;
		}
		const explicitNumber = arpeggiate.number !== null;
		const number = arpeggiate.number ?? 1;
		const unbrokenAttr = note
			.child('notations')
			?.child('arpeggiate')
			?.getAttribute('unbroken');
		let joinScope: ArpeggioJoinScope;
		if (unbrokenAttr === 'no') {
			joinScope = 'none';
		} else if (unbrokenAttr === 'yes' || explicitNumber) {
			joinScope = 'cross-staff';
		} else {
			joinScope = 'same-staff';
		}
		const existing = groups.get(number);
		if (existing) {
			existing.high = index;
			existing.indices.push(index);
			existing.direction = existing.direction ?? arpeggiate.direction;
			if (scopeRank[joinScope] > scopeRank[existing.joinScope]) {
				existing.joinScope = joinScope;
			}
		} else {
			groups.set(number, {
				low: index,
				high: index,
				indices: [index],
				direction: arpeggiate.direction,
				joinScope,
			});
		}
	});
	if (groups.size === 0) {
		return;
	}
	const multiple = groups.size > 1;
	for (const [number, group] of groups) {
		let type = Stroke.Type.ARPEGGIO_DIRECTIONLESS;
		if (group.direction === 'up') {
			type = Stroke.Type.ROLL_DOWN;
		} else if (group.direction === 'down') {
			type = Stroke.Type.ROLL_UP;
		}
		const partial = group.indices.length < notes.length;
		const arpeggiateNode = notes[group.low]
			?.child('notations')
			?.child('arpeggiate');
		if (multiple || partial) {
			tabNote.addModifier(
				applyMarkColor(
					new UnbrokenArpeggio(type, number, group.joinScope, {
						low: group.low,
						high: group.high,
						indices: group.indices,
					}),
					arpeggiateNode,
				),
				group.low,
			);
		} else if (group.joinScope !== 'none') {
			tabNote.addModifier(
				applyMarkColor(
					new UnbrokenArpeggio(type, number, group.joinScope),
					arpeggiateNode,
				),
				0,
			);
		} else {
			tabNote.addModifier(
				applyMarkColor(new Stroke(type, { allVoices: false }), arpeggiateNode),
				0,
			);
		}
	}
}

function addTabArticulationsAndInflections(
	tabNote: TabNote,
	notes: Chord['notes'],
	notationScale: number,
): void {
	const noteWidth = (tabNote as unknown as { width: number }).width;
	let hasLeftTick = false;
	let hasRightTick = false;
	const seenArticulations = new Set<string>();

	for (const [index, note] of notes.entries()) {
		for (const mark of note.articulationMarks) {
			const name = mark.articulationType;
			if (
				name === 'scoop' ||
				name === 'plop' ||
				name === 'doit' ||
				name === 'falloff'
			) {
				const tick = applyMarkColor(
					new TabSlideTick(name as TabSlideTickKind, notationScale),
					mark,
				);
				tabNote.addModifier(tick, index);
				if (tick.side === 'left') {
					hasLeftTick = true;
				} else {
					hasRightTick = true;
				}
				continue;
			}
			const spec = TAB_ARTICULATION_SPECS[name];
			if (!spec) {
				continue;
			}
			const dedupeKey = `${name}:${mark.placement ?? ''}`;
			if (seenArticulations.has(dedupeKey)) {
				continue;
			}
			seenArticulations.add(dedupeKey);

			const explicitPlacement =
				mark.placement === 'above' || mark.placement === 'below';
			const side = mark.placement === 'above' ? 'above' : 'below';
			let glyph: string;
			if (name === 'strong-accent') {
				// Keep upright marcato (^) below TAB so it never reads like an up-stroke (∨).
				glyph = mark.strongAccentType === 'down' ? '\uE4AD' : '\uE4AC';
			} else if (Array.isArray(spec.glyph)) {
				glyph = side === 'above' ? spec.glyph[0] : spec.glyph[1];
			} else {
				glyph = spec.glyph;
			}
			tabNote.addModifier(
				applyMarkColor(
					new TabMark(glyph, {
						side,
						kind: 'glyph',
						rank: spec.rank,
						align: side === 'below' ? 'center' : 'edge',
						explicitPlacement,
						role: 'articulation',
					}).scaleFont(notationScale),
					mark,
				),
				0,
			);
		}
	}

	const tickExtra = TabSlideTick.extraWidth(notationScale);
	if (hasLeftTick) {
		tabNote.setLeftDisplacedHeadPx(
			Math.max(tabNote.getLeftDisplacedHeadPx(), noteWidth / 2 + tickExtra),
		);
	}
	if (hasRightTick) {
		tabNote.setRightDisplacedHeadPx(
			Math.max(tabNote.getRightDisplacedHeadPx(), noteWidth / 2 + tickExtra),
		);
	}
}

function addTabFermata(
	tabNote: TabNote,
	lead: Note,
	notationScale: number,
): void {
	const fermata = lead.fermata;
	if (!fermata) {
		return;
	}
	const inverted = fermata === 'inverted';
	const fermataElement = lead
		.childrenNamed('notations')
		.flatMap((notations) => notations.childrenNamed('fermata'))[0];
	const shape = fermataElement?.text?.trim();
	const glyphs = FERMATA_GLYPHS[shape ?? ''] ?? NORMAL_FERMATA_GLYPHS;
	tabNote.addModifier(
		applyMarkColor(
			new TabMark(glyphs[inverted ? 1 : 0], {
				side: inverted ? 'below' : 'above',
				kind: 'glyph',
				rank: 25,
				explicitPlacement: inverted,
				role: 'fermata',
			}).scaleFont(notationScale),
			fermataElement,
		),
		0,
	);
}

function addTabOrnamentsAndTremolo(
	tabNote: TabNote,
	notes: Chord['notes'],
	reader: ScoreReader,
	notationScale: number,
): void {
	let hasTremolo = false;
	for (const note of notes) {
		for (const ornament of reader.ornamentsOf(note)) {
			if (ornament.ornamentType === 'accidental-mark') {
				continue;
			}
			if (ornament.ornamentType === 'tremolo') {
				if (
					hasTremolo ||
					ornament.tremoloType === 'start' ||
					ornament.tremoloType === 'stop'
				) {
					continue;
				}
				hasTremolo = true;
				const unmeasured = ornament.tremoloType === 'unmeasured';
				const marks = unmeasured ? 1 : ornament.tremoloMarks || 1;
				tabNote.addModifier(
					applyMarkColor(
						new TabTremolo(marks, unmeasured, notationScale),
						ornament,
					),
					0,
				);
				continue;
			}
			if (
				ornament.ornamentType === 'other-ornament' &&
				!smuflGlyph(ornament.getAttribute('smufl'))
			) {
				const text = ornament.text?.trim();
				if (text) {
					const side = ornament.placement === 'below' ? 'below' : 'above';
					tabNote.addModifier(
						applyMarkColor(
							new TabMark(text, {
								side,
								kind: 'text',
								rank: 22,
								explicitPlacement:
									ornament.placement === 'above' ||
									ornament.placement === 'below',
								role: 'ornament',
							}).scaleFont(notationScale),
							ornament,
						),
						0,
					);
				}
				continue;
			}
			const code = ornamentGlyph(ornament);
			if (!code) {
				continue;
			}
			const glyph = new Ornament(code).getText();
			if (!glyph) {
				continue;
			}
			const explicitPlacement =
				ornament.placement === 'above' || ornament.placement === 'below';
			const side = ornament.placement === 'below' ? 'below' : 'above';
			tabNote.addModifier(
				applyMarkColor(
					new TabMark(glyph, {
						side,
						kind: 'glyph',
						rank: 22,
						explicitPlacement,
						role: 'ornament',
					}).scaleFont(notationScale),
					ornament,
				),
				0,
			);
		}
	}
}

function formatFingeringText(marks: Technical[]): string {
	let label = '';
	for (const mark of marks) {
		const text = mark.text?.trim();
		if (!text) {
			continue;
		}
		if (mark.alternate) {
			label += `(${text})`;
		} else if (label && mark.substitution) {
			label += `-${text}`;
		} else {
			label += label ? ` ${text}` : text;
		}
	}
	return label;
}

/**
 * Pin TAB `<other-technical>` annotations and TAB-only playing marks onto clean baselines
 * above and below `tabStave`, returning every pinned mark's ink rectangle for collision and
 * stave-spill registration.
 */
export function pinTabPlayingMarks(
	tabStave: TabStave,
	tickables: readonly unknown[],
	vibratoNotes: ReadonlySet<TabNote>,
	notationColor: string,
	scale: number,
): Rect[] {
	const spacing = tabStave.getSpacingBetweenLines();
	const defaultAboveBottom =
		tabStave.getYForLine(0) - spacing * 0.55 - TECHNICAL_EDGE_GAP;
	const defaultBelowTop =
		tabStave.getYForLine(tabStave.getNumLines() - 1) +
		spacing * 0.55 +
		TECHNICAL_EDGE_GAP;
	const rects: Rect[] = [];

	for (const tickable of tickables) {
		if (!(tickable instanceof TabNote)) {
			continue;
		}
		const mods = tickable.getModifiers();
		const annotations = mods.filter(
			(mod): mod is TabTextAnnotation => mod instanceof TabTextAnnotation,
		);
		const tabMarks = mods.filter(
			(mod): mod is TabMark => mod instanceof TabMark,
		);
		const tremolos = mods.filter(
			(mod): mod is TabTremolo => mod instanceof TabTremolo,
		);
		for (const mod of mods) {
			if (mod instanceof TabSlideTick) {
				const style = mod.getStyle();
				if (!style?.strokeStyle && !style?.fillStyle) {
					mod.setStyle({ strokeStyle: notationColor });
				}
			} else if (mod instanceof Stroke) {
				const style = mod.getStyle();
				if (!style?.strokeStyle && !style?.fillStyle) {
					mod.setStyle({
						fillStyle: notationColor,
						strokeStyle: notationColor,
					});
				}
			}
		}

		const hasStem = tickable.hasStem() && tickable.getDuration() !== 'w';
		const stemDir = tickable.getStemDirection();
		if (
			hasStem &&
			(annotations.length > 0 || tabMarks.length > 0 || tremolos.length > 0)
		) {
			const beam = tickable.getBeam();
			if (beam) {
				beam.postFormat();
			}
		}

		const aboveMarks = tabMarks
			.filter((m) => m.side === 'above')
			.sort((a, b) => a.rank - b.rank);
		if (annotations.length > 0 || aboveMarks.length > 0) {
			let baseline = defaultAboveBottom;
			if (vibratoNotes.has(tickable)) {
				baseline -= 10;
			}
			if (mods.some((mod) => mod instanceof Bend)) {
				baseline -= 14;
			}
			if (hasStem && stemDir === Stem.UP) {
				const { topY, baseY } = tickable.getStemExtents();
				const beam = tickable.getBeam();
				const beamTop = beam
					? beam.getBeamYToDraw() - beam.renderOptions.beamWidth
					: Infinity;
				const stemTop = Math.min(topY, baseY, beamTop);
				baseline = Math.min(baseline, stemTop - TECHNICAL_EDGE_GAP - 2);
			}
			const height = 14;
			for (const ann of annotations) {
				ann.setBaselineY(baseline);
				ann.setStyle({ fillStyle: notationColor });
				const w = ann.getWidth();
				rects.push(
					new Rect(
						tickable.getAbsoluteX() - w / 2,
						baseline - height,
						w,
						height,
					),
				);
				baseline -= height + TECHNICAL_ROW_GAP;
			}
			for (const mark of aboveMarks) {
				mark.pinBottom(baseline);
				const style = mark.getStyle();
				if (!style?.fillStyle && !style?.strokeStyle) {
					mark.setStyle({ fillStyle: notationColor });
				}
				const rect = mark.inkRect(tickable.getAbsoluteX());
				if (rect) {
					rects.push(rect);
					baseline = rect.top - TECHNICAL_ROW_GAP;
				}
			}
		}

		const belowMarks = tabMarks
			.filter((m) => m.side === 'below')
			.sort((a, b) => a.rank - b.rank);
		const stemlessTremolos: TabTremolo[] = [];
		for (const tremolo of tremolos) {
			const style = tremolo.getStyle();
			if (!style?.fillStyle && !style?.strokeStyle) {
				tremolo.setStyle({ fillStyle: notationColor });
			}
			if (!tremolo.isStemmed(tickable)) {
				stemlessTremolos.push(tremolo);
			}
		}
		if (belowMarks.length > 0 || stemlessTremolos.length > 0) {
			let belowTop = defaultBelowTop;
			if (hasStem && stemDir === Stem.DOWN) {
				const { topY, baseY } = tickable.getStemExtents();
				const beam = tickable.getBeam();
				const beamBottom = beam
					? beam.getBeamYToDraw() + beam.renderOptions.beamWidth
					: -Infinity;
				const stemBottom = Math.max(topY, baseY, beamBottom);
				belowTop = Math.max(belowTop, stemBottom + TECHNICAL_EDGE_GAP + 2);
			}
			const firstRowMid = belowTop + 7 * scale;
			let cursorY = belowTop;
			let placedFirst = false;

			for (const tremolo of stemlessTremolos) {
				const centerY = Math.max(
					firstRowMid,
					cursorY + tremolo.blockHeight() / 2,
				);
				tremolo.pinCenter(centerY);
				const rect = tremolo.inkRect(tickable.getAbsoluteX());
				if (rect) {
					rects.push(rect);
					cursorY = rect.bottom + TECHNICAL_ROW_GAP;
					placedFirst = true;
				}
			}

			for (const mark of belowMarks) {
				if (!placedFirst && mark.align === 'center') {
					mark.pinCenter(firstRowMid);
				} else {
					mark.pinTop(cursorY);
				}
				const style = mark.getStyle();
				if (!style?.fillStyle && !style?.strokeStyle) {
					mark.setStyle({ fillStyle: notationColor });
				}
				const rect = mark.inkRect(tickable.getAbsoluteX());
				if (rect) {
					rects.push(rect);
					cursorY = rect.bottom + TECHNICAL_ROW_GAP;
					placedFirst = true;
				}
			}
		}
	}

	return rects;
}
