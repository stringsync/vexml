import type {
	Measure as MMeasure,
	Note as MNote,
	Part as MPart,
} from '@stringsync/mdom';
import { QuadTree, Rect } from 'core/geometry';
import { Barline } from './barline';
import { ChordDiagram } from './chord-diagram';
import type { Decorations } from './decoration';
import { DefaultHitTester } from './default-hit-tester';
import type { Element } from './element';
import { ElementIndex } from './element-index';
import type {
	BarlineModel,
	ElementModel,
	MarkingModel,
	MeasureModel,
	NoteModel,
	PartModel,
	StaveModel,
	TabModel,
} from './element-model';
import { staveModelsOf } from './element-model';
import { ElementPlacer } from './element-placer';
import { ExpressionResolver } from './expression-resolver';
import { Marking } from './marking';
import { Measure } from './measure';
import { MeasureBox } from './measure-box';
import { MNoteFacts } from './mnote-facts';
import { Note, type NoteKey } from './note';
import { Part } from './part';
import type { RawGeometry } from './score-drawer';
import { System } from './system';
import { TabPosition } from './tab-position';
import type { Viewport } from './viewport';
import { Voice } from './voice';

/*
 * Turns the draw pass's raw geometry into linked element wrappers and indexes them. Pure given
 * its inputs (no DOM, no rendering), so it's unit-tested directly. It works in two steps: model()
 * reads the geometry and the parsed parts into an ElementModel, and build() makes the elements
 * from a model, which is also all a snapshot carries, so a snapshot's elements come out of the
 * same code as a full render's.
 *
 * Two axes come out of here, joined at the measure. The layout axis (System -> MeasureBox) is
 * built from the geometry: one box per measure column, grouped into systems whose rects union
 * their columns. The musical axis (Part -> Measure -> Voice -> Note) mirrors mdom: one Measure
 * per (part, column). Cross-links that would be circular at construction resolve through shared
 * collections filled before any query runs: a System's box list, a box's per-part Measure list,
 * and the note maps below.
 *
 * A tab note becomes both a Note (its pitch/beats) and a TabPosition (its fret); only the visible
 * glyph is inserted into the tree: the TabPosition for a tab note, the Note for a notation
 * notehead, so a point hits one element, while the other stays reachable via
 * getNote()/getTabPosition(). The two note maps double as the NoteLookup/TabLookup the wrappers
 * (and Voices) resolve through.
 */
export class ElementFactory {
	/* Read the draw's geometry and the parsed parts into the plain model build() takes. */
	model(
		geometry: RawGeometry,
		parts: MPart[],
		sourceParts: MPart[] = parts,
		playbackOnlyNotes: readonly RawGeometry['notes'][number][] = [],
	): ElementModel {
		// One box per measure column; a repeated index keeps its first place and its last rect,
		// as the boxes are keyed by index.
		const boxByIndex = new Map<number, ElementModel['boxes'][number]>();
		for (const m of geometry.measures) {
			boxByIndex.set(m.index, {
				rect: m.rect,
				index: m.index,
				number: m.number,
				systemIndex: m.systemIndex,
				// Provenance: the measure column at this index spans every part, so its sources are
				// one mdom Measure per part (parts missing that measure contribute nothing).
				sources: parts.flatMap((p) => p.measures[m.index] ?? []),
			});
		}
		const boxes = [...boxByIndex.values()];
		// A repeated index takes its last drawing's staves and barlines, as its box takes its last rect.
		const stavesByIndex = new Map(
			geometry.measures.map((m) => [m.index, m.staves]),
		);
		const barlinesByIndex = new Map(
			geometry.measures.map((m) => [m.index, m.barlines]),
		);

		// Musical axis: one Measure per (part, rendered column). A measure the draw pass emitted no
		// column for (nothing rendered at that index) gets no Measure.
		const where = new Map<MMeasure, { part: number; measure: number }>();
		const partModels: PartModel[] = parts.map((mpart, part) => {
			const measures: MeasureModel[] = [];
			for (const box of boxes) {
				const mmeasure = mpart.measures[box.index];
				if (!mmeasure) {
					continue;
				}
				where.set(mmeasure, { part, measure: measures.length });
				const staves = staveModelsOf(
					stavesByIndex.get(box.index) ?? [],
					mpart.id,
				);
				measures.push({
					rect: rectOfStaves(staves) ?? box.rect,
					index: box.index,
					number: mmeasure.number,
					voices: [],
					staves,
					source: mmeasure,
				});
			}
			return {
				id: mpart.id,
				label: mpart.label,
				measures,
				source: sourceParts[part] ?? mpart,
			};
		});
		const barlines: BarlineModel[] = boxes.flatMap((box) =>
			(barlinesByIndex.get(box.index) ?? []).flatMap((raw) => {
				const part = parts.findIndex((mpart) => mpart.id === raw.part);
				const mmeasure = parts[part]?.measures[box.index];
				const at = mmeasure && where.get(mmeasure);
				return at
					? [
							{
								rect: raw.rect,
								location: raw.location,
								part: at.part,
								measure: at.measure,
								source: raw.source,
							},
						]
					: [];
			}),
		);

		// A note drawn twice (on a notation stave and a tab stave) is one Note: it keeps its first
		// place and takes its last drawing.
		const drawn = new Map<MNote, RawGeometry['notes'][number]>();
		for (const rn of geometry.notes) {
			// No per-part Measure means the note's column was never rendered, so the note has no
			// place in the index either.
			if (where.has(rn.mnote.measure)) {
				drawn.set(rn.mnote, rn);
			}
		}
		for (const rn of playbackOnlyNotes) {
			if (!drawn.has(rn.mnote) && where.has(rn.mnote.measure)) {
				drawn.set(rn.mnote, rn);
			}
		}
		const indexOf = new Map<MNote, number>();
		for (const mnote of drawn.keys()) {
			indexOf.set(mnote, indexOf.size);
		}
		const indexesOf = (mnotes: readonly MNote[]) =>
			mnotes.flatMap((mnote) => indexOf.get(mnote) ?? []);
		const expressions = new ExpressionResolver(parts);
		const notes: NoteModel[] = [...drawn.values()].map((rn) => {
			const at = where.get(rn.mnote.measure) ?? { part: 0, measure: 0 };
			return {
				key: rn.mnote,
				facts: new MNoteFacts(rn.mnote, rn.chord, expressions.of(rn.mnote)),
				rect: rn.rect,
				ink: rn.ink,
				glyph: rn.glyph,
				accidental: rn.accidental,
				part: at.part,
				measure: at.measure,
				chord: indexesOf(rn.chord),
				source: rn.mnote,
			};
		});
		for (const [part, mpart] of parts.entries()) {
			for (const mmeasure of mpart.measures) {
				const at = where.get(mmeasure);
				const measure = at && partModels[part]?.measures[at.measure];
				if (measure) {
					measure.voices = mmeasure.voices.map((v) => ({
						id: v.id,
						staff: Number(v.staff),
						notes: indexesOf(v.notes),
					}));
				}
			}
		}

		// A fret takes the last drawing of its note that has one.
		const tabByNote = new Map<number, TabModel>();
		for (const rn of geometry.notes) {
			const note = indexOf.get(rn.mnote);
			if (rn.tab && note !== undefined) {
				tabByNote.set(note, {
					note,
					rect: rn.rect,
					string: rn.tab.string,
					fret: rn.tab.fret,
					glyph: rn.glyph,
				});
			}
		}
		const tabs = [...tabByNote.values()];
		const tabIndexOf = new Map(tabs.map((tab, i) => [tab.note, i]));

		const targets: number[] = [];
		for (const rn of geometry.notes) {
			// Grace notes are reachable as Note elements (playback sounds/colors them) but stay out
			// of the pointer tree, so a small grace head never steals hover/click from its main note.
			const note = indexOf.get(rn.mnote);
			if (rn.mnote.isGrace || note === undefined) {
				continue;
			}
			const tab = tabIndexOf.get(note);
			targets.push(tab === undefined ? note : ~tab);
		}

		const markings: MarkingModel[] = (geometry.markings ?? []).flatMap(
			(raw) => {
				const part = parts.findIndex((mpart) => mpart.id === raw.part);
				const mmeasure = parts[part]?.measures[raw.measureIndex];
				const at = mmeasure && where.get(mmeasure);
				return at
					? [
							{
								kind: raw.kind,
								rect: raw.rect,
								part: at.part,
								measure: at.measure,
								staff: raw.staff,
								source: raw.source,
								curve: raw.curve ?? null,
								wedge: raw.wedge ?? null,
								glyph: raw.glyph ?? null,
							},
						]
					: [];
			},
		);

		return {
			bounds: geometry.bounds,
			boxes,
			parts: partModels,
			notes,
			tabs,
			diagrams: geometry.chordDiagrams.map((d) => ({
				rect: d.rect,
				frame: d.frame,
				title: d.title,
				source: d.harmonySource,
			})),
			barlines,
			markings,
			targets,
		};
	}

	/* Make the linked, indexed elements a model describes. */
	build(
		model: ElementModel,
		viewport: Viewport,
		decorations: Decorations,
	): ElementIndex {
		const linked = this.link(model, viewport, decorations);
		const { tree, notes, tabList, barlines, markings, measures, boxes } =
			linked;
		for (const target of model.targets) {
			const element = target < 0 ? tabList[~target] : notes[target];
			if (element) {
				tree.insert(element, element.hitRect());
			}
		}
		for (const barline of barlines) {
			tree.insert(barline, barline.rect);
		}
		for (const marking of markings) {
			tree.insert(marking, marking.hitRect());
		}
		for (const measure of measures) {
			if (measure.getStaves().length > 0) {
				tree.insert(measure, measure.rect);
			}
		}
		for (const box of boxes.values()) {
			tree.insert(box, box.rect);
		}
		return linked.index;
	}

	/* Make the elements of a model built over planned geometry (see ProvisionalGeometry), with
	 * the placer that moves each system's into place as it is drawn. The pointer tree starts
	 * empty: nothing is hit until it is drawn. */
	buildPlaceable(
		model: ElementModel,
		viewport: Viewport,
		decorations: Decorations,
	): { elements: ElementIndex; placer: ElementPlacer } {
		const linked = this.link(model, viewport, decorations);
		return {
			elements: linked.index,
			placer: new ElementPlacer(
				linked.tree,
				linked.noteByKey,
				linked.tabByKey,
				linked.boxes,
				linked.systems,
				linked.boxesOfSystem,
				linked.diagrams,
				linked.barlines,
				linked.markings,
				viewport,
				decorations,
			),
		};
	}

	// The linked elements and the collections they resolve through, the pointer tree still
	// empty.
	private link(
		model: ElementModel,
		viewport: Viewport,
		decorations: Decorations,
	): {
		index: ElementIndex;
		tree: QuadTree<Element>;
		notes: Note[];
		tabList: TabPosition[];
		noteByKey: Map<NoteKey, Note>;
		tabByKey: Map<NoteKey, TabPosition>;
		boxes: Map<number, MeasureBox>;
		systems: Map<number, System>;
		// Each System's own box list, which it reads live.
		boxesOfSystem: Map<number, MeasureBox[]>;
		diagrams: ChordDiagram[];
		barlines: Barline[];
		markings: Marking[];
		measures: Measure[];
	} {
		// Layout axis: one System per line, its rect the union of the line's measure columns.
		const rawsBySystem = new Map<number, Rect[]>();
		for (const m of model.boxes) {
			const rects = rawsBySystem.get(m.systemIndex) ?? [];
			rects.push(m.rect);
			rawsBySystem.set(m.systemIndex, rects);
		}
		const systems = new Map<number, System>();
		const boxesOfSystem = new Map<number, MeasureBox[]>();
		for (const [systemIndex, rects] of rawsBySystem) {
			const x = Math.min(...rects.map((r) => r.x));
			const y = Math.min(...rects.map((r) => r.y));
			const right = Math.max(...rects.map((r) => r.right));
			const bottom = Math.max(...rects.map((r) => r.bottom));
			const boxes: MeasureBox[] = [];
			boxesOfSystem.set(systemIndex, boxes);
			systems.set(
				systemIndex,
				new System(
					new Rect(x, y, right - x, bottom - y),
					viewport,
					systemIndex,
					boxes,
				),
			);
		}

		const boxes = new Map<number, MeasureBox>();
		const measuresOfBox = new Map<number, Measure[]>();
		for (const m of model.boxes) {
			const system = systems.get(m.systemIndex);
			if (!system) {
				continue; // unreachable: every systemIndex was grouped above
			}
			const measureList: Measure[] = [];
			measuresOfBox.set(m.index, measureList);
			const box = new MeasureBox(
				m.rect,
				viewport,
				m.number,
				m.index,
				m.sources,
				system,
				measureList,
			);
			boxes.set(m.index, box);
			boxesOfSystem.get(m.systemIndex)?.push(box);
		}

		const keys: NoteKey[] = model.notes.map((n) => n.key);
		const keysOf = (indexes: readonly number[]) =>
			indexes.flatMap((i) => keys[i] ?? []);
		const noteByKey = new Map<NoteKey, Note>();
		const tabByKey = new Map<NoteKey, TabPosition>();

		// Musical axis: Voices resolve notes through noteByKey (filled below, before any query).
		const partList: Part[] = [];
		const measuresOfPart: Measure[][] = [];
		for (const pm of model.parts) {
			const measureList: Measure[] = [];
			const part = new Part(pm.source, pm.id, pm.label, measureList);
			partList.push(part);
			measuresOfPart.push(measureList);
			for (const mm of pm.measures) {
				const box = boxes.get(mm.index);
				if (!box) {
					continue; // unreachable: a part's measure is one per box
				}
				const voices = mm.voices.map(
					(v) => new Voice(v.id, v.staff, keysOf(v.notes), noteByKey),
				);
				const measure = new Measure(
					mm.rect,
					viewport,
					mm.source,
					mm.number,
					mm.index,
					part,
					box,
					voices,
					mm.staves,
				);
				measureList.push(measure);
				measuresOfBox.get(box.getIndex())?.push(measure);
			}
		}

		for (const [i, nm] of model.notes.entries()) {
			const measure = measuresOfPart[nm.part]?.[nm.measure];
			const key = keys[i];
			if (!measure || !key) {
				continue; // unreachable: the model places every note in a measure
			}
			noteByKey.set(
				key,
				new Note({
					key,
					source: nm.source,
					facts: nm.facts,
					rect: nm.rect,
					ink: nm.ink,
					viewport,
					decorations,
					measure,
					chord: keysOf(nm.chord),
					notes: noteByKey,
					tabs: tabByKey,
					glyph: nm.glyph,
					accidental: nm.accidental,
				}),
			);
		}

		const tabList: TabPosition[] = [];
		for (const tm of model.tabs) {
			const key = keys[tm.note];
			const note = key && noteByKey.get(key);
			if (!key || !note) {
				continue;
			}
			const tab = new TabPosition(tm.rect, viewport, {
				string: tm.string,
				fret: tm.fret,
				note,
				decorations,
				glyph: tm.glyph,
			});
			tabByKey.set(key, tab);
			tabList.push(tab);
		}

		const diagrams = model.diagrams.map(
			(d) =>
				new ChordDiagram(d.rect, viewport, {
					source: d.source,
					frame: d.frame,
					title: d.title,
					decorations,
				}),
		);
		const barlines = model.barlines.flatMap((raw) => {
			const measure = measuresOfPart[raw.part]?.[raw.measure];
			return measure
				? [new Barline(raw.rect, viewport, measure, raw.location, raw.source)]
				: [];
		});
		const markings = model.markings.flatMap((raw) => {
			const measure = measuresOfPart[raw.part]?.[raw.measure];
			return measure
				? [
						new Marking(raw.rect, viewport, {
							kind: raw.kind,
							measure,
							staff: raw.staff,
							source: raw.source,
							decorations,
							curve: raw.curve,
							wedge: raw.wedge,
							glyph: raw.glyph,
						}),
					]
				: [];
		});
		const measures = measuresOfPart.flat();

		const tree = new QuadTree<Element>(model.bounds);
		const notes = [...noteByKey.values()];
		// Systems stay out of the pointer tree: a system-wide target would sit under every
		// staff-space point and add noise to allAt/within; boxes already cover the hit story.
		// Chord diagrams are NOT in the pointer tree in v1 (hit-test parity with the old index);
		// tree insertion is a reviewed fast-follow.
		const index = new ElementIndex(
			new DefaultHitTester(tree),
			noteByKey,
			boxes,
			tabByKey,
			diagrams,
			barlines,
			partList,
			systems,
			markings,
		);
		return {
			index,
			tree,
			notes,
			tabList,
			noteByKey,
			tabByKey,
			boxes,
			systems,
			boxesOfSystem,
			diagrams,
			barlines,
			markings,
			measures,
		};
	}
}

function rectOfStaves(staves: readonly StaveModel[]): Rect | null {
	if (staves.length === 0) {
		return null;
	}
	const left = Math.min(...staves.map((stave) => stave.left));
	const right = Math.max(...staves.map((stave) => stave.right));
	const top = Math.min(...staves.map((stave) => stave.lines[0] ?? Infinity));
	const bottom = Math.max(
		...staves.map((stave) => stave.lines[stave.lines.length - 1] ?? -Infinity),
	);
	return new Rect(left, top, right - left, bottom - top);
}
