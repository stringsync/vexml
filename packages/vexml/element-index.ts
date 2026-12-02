import type { Rect } from 'core/geometry';
import type { Barline } from './barline';
import type { ChordDiagram } from './chord-diagram';
import type { Element } from './element';
import type { HitTester } from './hit-tester';
import type { Marking } from './marking';
import type { Measure } from './measure';
import type { MeasureBox } from './measure-box';
import type { Note, NoteKey } from './note';
import type { Part } from './part';
import type { System } from './system';
import type { TabPosition } from './tab-position';

/*
 * Every element built for a rendered score: enumeration by kind, the musical (parts) and layout
 * (systems) axes, plus the spatial queries (score-space points/rects). Identities are stable for
 * the Score's lifetime: the playback timeline references the very same Notes hit-testing
 * returns (see noteLookup).
 */
export class ElementIndex {
	constructor(
		private readonly hitTester: HitTester,
		private readonly noteByKey: ReadonlyMap<NoteKey, Note>,
		private readonly boxByIndex: ReadonlyMap<number, MeasureBox>,
		private readonly tabByKey: ReadonlyMap<NoteKey, TabPosition>,
		private readonly diagramList: readonly ChordDiagram[],
		private readonly barlineList: readonly Barline[],
		private readonly partList: readonly Part[],
		// Live: a progressive render's forecast adds and drops systems until it is complete.
		private readonly systemByIndex: ReadonlyMap<number, System>,
		private readonly markingList: readonly Marking[] = [],
	) {}

	all(): Element[] {
		return [
			...this.notes(),
			...this.barlines(),
			...this.markings(),
			...this.measures(),
			...this.measureBoxes(),
			...this.tabPositions(),
			...this.chordDiagrams(),
			...this.systems(),
		];
	}

	notes(): Note[] {
		return [...this.noteByKey.values()];
	}

	measures(): Measure[] {
		return this.partList.flatMap((part) => part.getMeasures());
	}

	measureBoxes(): MeasureBox[] {
		return [...this.boxByIndex.values()];
	}

	barlines(): Barline[] {
		return [...this.barlineList];
	}

	markings(): Marking[] {
		return [...this.markingList];
	}

	tabPositions(): TabPosition[] {
		return [...this.tabByKey.values()];
	}

	chordDiagrams(): ChordDiagram[] {
		return [...this.diagramList];
	}

	/* The musical axis: document-scoped parts, each Part -> Measure -> Voice -> Note. */
	parts(): Part[] {
		return [...this.partList];
	}

	/* The layout axis: one System per line, each System -> MeasureBox, top to bottom. */
	systems(): System[] {
		return [...this.systemByIndex.values()].sort(
			(a, b) => a.getIndex() - b.getIndex(),
		);
	}

	/* The element under a score-space point (a fret/notehead beats its measure background). */
	at(point: { x: number; y: number }): Element | null {
		return this.hitTester.hitTest(point);
	}

	/* Every element under the point, topmost first (so [0] === at(point)). */
	allAt(point: { x: number; y: number }): Element[] {
		return this.hitTester.hitTestAll(point);
	}

	/* Every element fully inside the score-space rect, topmost first. */
	within(rect: Rect): Element[] {
		return this.hitTester.hitTestWithin(rect);
	}

	/* Every element whose box intersects or touches the score-space rect (marquee selection), topmost first. */
	intersecting(rect: Rect): Element[] {
		return this.hitTester.hitTestIntersecting(rect);
	}

	/* Resolves an mdom note to its Note: the seam that keeps timeline identities === hit
	 * identities (SequenceFactory builds onsets against this same map). A score rendered from a
	 * snapshot keys its notes by stand-ins, so no mdom note finds one there. */
	get noteLookup(): ReadonlyMap<NoteKey, Note> {
		return this.noteByKey;
	}
}
