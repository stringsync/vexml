import { beforeEach, describe, expect, it } from 'bun:test';
import { MDocument, MElement, type Note as MNote } from '@stringsync/mdom';
import type { Config } from './config';
import { EditingSession } from './editing-session';
import type { ScoreRenderEvent } from './events';
import { FakeEditingView } from './fake-editing-view';
import { liveRenderedScore, renderedScore } from './render-harness';
import type { Score } from './score';
import type { Engraving } from './score-drawer';

describe('renderLive', () => {
	let document: MDocument;
	let notes: MNote[];
	let editor: EditingSession;

	beforeEach(() => {
		document = MDocument.empty();
		const part = document.score.addPart();
		notes = [];
		for (let m = 0; m < 4; m++) {
			const voice = part.addMeasure().getOrCreateVoice('1');
			for (const step of ['C', 'D', 'E', 'F'] as const) {
				notes.push(voice.addNote({ step, octave: 4, type: 'quarter' }));
			}
		}
		editor = new EditingSession(document);
	});

	const note = (i: number): MNote => notes[i] as MNote;

	it('shows the edited document on the same score, then the kept render on undo and redo', async () => {
		const { score, stage } = await liveRenderedScore(document);
		const events: ScoreRenderEvent[] = [];
		score.events.on('render', (event) => events.push(event));
		const firstElements = score.getElements();

		editor.select(note(5));
		editor.setPitch({ step: 'A', octave: 5 });
		const editedElements = score.getElements();
		editor.undo();
		editor.redo();

		expect(events).toEqual([
			{ stepId: 1, cached: false },
			{ stepId: 0, cached: true },
			{ stepId: 1, cached: true },
		]);
		expect(editedElements).not.toBe(firstElements);
		expect(score.getElements()).toBe(editedElements);
		// Undo and redo show the engravings already made, not new ones.
		const [first, edited, undone, redone] = stage.engravings;
		expect(stage.engravings).toHaveLength(4);
		expect(undone).toBe(first as NonNullable<typeof undone>);
		expect(redone).toBe(edited as NonNullable<typeof redone>);
		score.dispose();
	});

	it('keeps an editing controller working on the render each swap shows', async () => {
		const { score } = await liveRenderedScore(document);
		const view = new FakeEditingView();
		const controller = score.createEditingController(editor, { view });
		editor.select(note(5));
		const before = controller.getPresentation().focus;

		editor.setPitch({ step: 'A', octave: 5 });
		const edited = controller.getPresentation().focus;
		editor.undo();

		expect(edited).not.toBeNull();
		expect(edited).not.toBe(before);
		// The edited note is engraved where its new pitch sits, well above where it was.
		expect(edited?.rect.y).toBeLessThan((before?.rect.y ?? 0) - 20);
		expect(edited?.getSources()).toContain(note(5));
		expect(controller.getPresentation().focus).toBe(before);
		expect(score.getElements().noteLookup.get(note(5))).toBe(
			before ?? undefined,
		);
		expect(view.disposed).toBe(false);
		score.dispose();
		expect(view.disposed).toBe(true);
	});

	it('keeps a playback cursor at its time across a swap, on the new timeline', async () => {
		const { score } = await liveRenderedScore(document);
		const cursor = score.createCursor();
		const ms = score.getDurationMs() / 2;
		cursor.seekMs(ms);
		let changes = 0;
		cursor.events.on('change', () => changes++);

		editor.select(note(8));
		editor.setPitch({ step: 'G', octave: 5 });

		expect(changes).toBe(1);
		expect(cursor.getTimeMs()).toBe(ms);
		expect(score.getSequence().getStep(cursor.getIndex())?.active).toEqual(
			cursor.getActiveElements(),
		);
		const sounding = cursor.getActiveElements().flatMap((n) => n.getSources());
		expect(sounding).toContain(note(8));
		score.dispose();
	});

	it('engraves nothing on a cached undo', async () => {
		const { score, stage } = await liveRenderedScore(document);
		editor.select(note(2));
		editor.setPitch({ step: 'B', octave: 4 });
		const engravings = stage.engravings.length;
		const shown = score.getElements();

		editor.undo();

		expect(stage.engravings).toHaveLength(engravings + 1);
		expect(score.getElements()).not.toBe(shown);
		expect(stage.engravings.at(-1)).toBe(
			stage.engravings[0] as NonNullable<(typeof stage.engravings)[0]>,
		);
		score.dispose();
	});

	it('stops following the document once disposed', async () => {
		const { score, stage } = await liveRenderedScore(document);
		score.dispose();
		editor.select(note(0));
		editor.setPitch({ step: 'G', octave: 4 });
		expect(stage.engravings).toHaveLength(1);
	});

	it('keeps undo and redo cached across 16 edits without re-engraving', async () => {
		const { score, stage } = await liveRenderedScore(document);
		const events: ScoreRenderEvent[] = [];
		score.events.on('render', (event) => events.push(event));

		const steps: Array<{
			step: 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';
			octave: number;
		}> = [
			{ step: 'D', octave: 4 },
			{ step: 'E', octave: 4 },
			{ step: 'F', octave: 4 },
			{ step: 'G', octave: 4 },
			{ step: 'A', octave: 4 },
			{ step: 'B', octave: 4 },
			{ step: 'C', octave: 5 },
			{ step: 'D', octave: 5 },
			{ step: 'E', octave: 5 },
			{ step: 'F', octave: 5 },
			{ step: 'G', octave: 5 },
			{ step: 'A', octave: 5 },
			{ step: 'B', octave: 5 },
			{ step: 'A', octave: 4 },
			{ step: 'G', octave: 4 },
			{ step: 'F', octave: 4 },
		];
		editor.select(note(0));
		for (const pitch of steps) {
			editor.setPitch(pitch);
		}
		const afterEdits = stage.engravings.slice();
		events.length = 0;

		for (let i = 0; i < steps.length; i++) {
			editor.undo();
		}
		for (let i = 0; i < steps.length; i++) {
			editor.redo();
		}

		expect(events).toHaveLength(steps.length * 2);
		expect(events.every((e) => e.cached)).toBe(true);
		// Final redo returns the exact engraving object created on the last edit.
		expect(stage.engravings.at(-1)).toBe(
			afterEdits.at(-1) as NonNullable<(typeof afterEdits)[0]>,
		);
		score.dispose();
	});

	it('only re-engraves the affected system on a local pitch and accidental edit in bar 1 of a multi-system score', async () => {
		const { doc: longDoc, notes: longNotes } = multiSystemDoc(16);
		const longEditor = new EditingSession(longDoc);
		const overrides: Partial<Config> = {
			layout: {
				type: 'standard',
				referenceWidth: 600,
				overflow: 'wrap',
				honorSystemBreaks: true,
				documentLayout: 'ignore',
			},
		};
		const { score, stage, drawnSystems } = await liveRenderedScore(
			longDoc,
			overrides,
		);
		const systemsBefore = score.getElements().systems();
		expect(systemsBefore.length).toBeGreaterThanOrEqual(3);
		expect(drawnSystems).toHaveLength(1);
		expect(drawnSystems[0]?.length).toBe(systemsBefore.length);
		const beforeEngraving = stage.engravings.at(-1);
		expect(beforeEngraving).toBeDefined();

		// Local pitch + accidental edit in bar 1 (system 0).
		longEditor.select(longNotes[0] as MNote);
		longEditor.setPitch({ step: 'F', octave: 4, alter: 1 });

		expect(drawnSystems).toHaveLength(2);
		expect(drawnSystems[1]).toEqual([0]);

		const afterEngraving = stage.engravings.at(-1);
		expect(afterEngraving).toBeDefined();
		expect(afterEngraving).not.toBe(beforeEngraving);

		// Untouched systems reuse their recorded PaintOp references instead of re-engraving every system.
		const beforeOps = new Set(beforeEngraving?.ops ?? []);
		const reusedCount = (afterEngraving?.ops ?? []).filter((op) =>
			beforeOps.has(op),
		).length;
		const totalCount = afterEngraving?.ops.length ?? 0;
		expect(reusedCount).toBeGreaterThan(totalCount * 0.5);

		// Matches a fresh full render identically in geometry, ops, and snapshot.
		const fresh = await renderedScore(longDoc, overrides);
		assertMatchesFullRender(
			score,
			afterEngraving as Engraving,
			fresh.score,
			fresh.stage.engravings.at(-1) as Engraving,
		);
		score.dispose();
		fresh.score.dispose();
	});

	it('shifts downstream systems cleanly when a local edit grows a system vertically', async () => {
		const { doc: longDoc, notes: longNotes } = multiSystemDoc(16);
		const longEditor = new EditingSession(longDoc);
		const overrides: Partial<Config> = {
			layout: {
				type: 'standard',
				referenceWidth: 600,
				overflow: 'wrap',
				honorSystemBreaks: true,
				documentLayout: 'ignore',
			},
		};
		const { score, stage, drawnSystems } = await liveRenderedScore(
			longDoc,
			overrides,
		);
		const heightBefore = stage.engravings.at(-1)?.height ?? 0;

		// Push a note far below the stave in bar 1 so system 0 grows downward and shifts later systems.
		longEditor.select(longNotes[0] as MNote);
		longEditor.setPitch({ step: 'C', octave: 2 });

		expect(drawnSystems).toHaveLength(2);
		expect(drawnSystems[1]).toEqual([0]);
		const afterEngraving = stage.engravings.at(-1) as Engraving;
		expect(afterEngraving.height).toBeGreaterThan(heightBefore);

		const fresh = await renderedScore(longDoc, overrides);
		assertMatchesFullRender(
			score,
			afterEngraving,
			fresh.score,
			fresh.stage.engravings.at(-1) as Engraving,
		);
		score.dispose();
		fresh.score.dispose();
	});

	it('incrementally re-engraves only a middle system under documentLayout follow on a 2-part score', async () => {
		const longDoc = MDocument.empty();
		const part1 = longDoc.score.addPart();
		const part2 = longDoc.score.addPart();
		const part1Notes: MNote[] = [];
		for (let m = 0; m < 16; m++) {
			const v1 = part1.addMeasure().getOrCreateVoice('1');
			const v2 = part2.addMeasure().getOrCreateVoice('1');
			for (const step of ['C', 'D', 'E', 'F'] as const) {
				part1Notes.push(v1.addNote({ step, octave: 4, type: 'quarter' }));
				v2.addNote({ step, octave: 3, type: 'quarter' });
			}
		}
		const longEditor = new EditingSession(longDoc);
		const overrides: Partial<Config> = {
			layout: {
				type: 'standard',
				referenceWidth: 600,
				overflow: 'wrap',
				honorSystemBreaks: true,
				documentLayout: 'follow',
				honorPageLayout: false,
			},
		};
		const { score, stage, drawnSystems } = await liveRenderedScore(
			longDoc,
			overrides,
		);
		const targetNote = part1Notes[20] as MNote; // bar 6 (index 5), middle system
		const targetSystem = score
			.getElements()
			.systems()
			.findIndex((sys) =>
				sys.getMeasureBoxes().some((box) => box.getIndex() === 5),
			);
		expect(targetSystem).toBeGreaterThan(0);

		longEditor.select(targetNote);
		longEditor.setPitch({ step: 'G', octave: 5, alter: 1 });

		expect(drawnSystems).toHaveLength(2);
		expect(drawnSystems[1]).toEqual([targetSystem as number]);

		const fresh = await renderedScore(longDoc, overrides);
		assertMatchesFullRender(
			score,
			stage.engravings.at(-1) as Engraving,
			fresh.score,
			fresh.stage.engravings.at(-1) as Engraving,
		);
		score.dispose();
		fresh.score.dispose();
	});

	it('falls back to a full re-engrave when an edit changes system breaks or propagating attributes', async () => {
		const { doc: longDoc } = multiSystemDoc(16);
		const overrides: Partial<Config> = {
			layout: {
				type: 'standard',
				referenceWidth: 600,
				overflow: 'wrap',
				honorSystemBreaks: true,
				documentLayout: 'ignore',
			},
		};
		const { score, stage, drawnSystems } = await liveRenderedScore(
			longDoc,
			overrides,
		);
		const systemCount = score.getElements().systems().length;

		// Force a new system break inside measure 2 -> must fall back to full engrave.
		longDoc.history.edit('force break', () => {
			const measure = longDoc.score.parts[0]?.measures[1];
			const print = new MElement('print');
			print.setAttribute('new-system', 'yes');
			measure?.insertBefore(print, measure.children[0] ?? null);
		});

		expect(drawnSystems).toHaveLength(2);
		expect(drawnSystems[1]?.length).toBeGreaterThanOrEqual(systemCount);

		const fresh = await renderedScore(longDoc, overrides);
		assertMatchesFullRender(
			score,
			stage.engravings.at(-1) as Engraving,
			fresh.score,
			fresh.stage.engravings.at(-1) as Engraving,
		);
		score.dispose();
		fresh.score.dispose();
	});

	it('falls back when an edit touches a system with a cross-system tie, while keeping untouched cross-system ties incremental', async () => {
		const { doc: longDoc, notes: longNotes } = multiSystemDoc(16);
		const overrides: Partial<Config> = {
			layout: {
				type: 'standard',
				referenceWidth: 600,
				overflow: 'wrap',
				honorSystemBreaks: true,
				documentLayout: 'ignore',
			},
		};
		// Inspect natural system breaks first, then tie across the break between system 1 and system 2.
		const probe = await renderedScore(longDoc, overrides);
		const sys1Boxes = probe.score.getElements().systems()[1]?.getMeasureBoxes();
		const sys2Boxes = probe.score.getElements().systems()[2]?.getMeasureBoxes();
		const endMeasure = sys1Boxes?.at(-1)?.getIndex() ?? 7;
		const startMeasure = sys2Boxes?.[0]?.getIndex() ?? 8;
		probe.score.dispose();

		const tieStartNote =
			longDoc.score.parts[0]?.measures[endMeasure]?.notes.at(-1);
		const tieStopNote =
			longDoc.score.parts[0]?.measures[startMeasure]?.notes[0];
		expect(tieStartNote).toBeDefined();
		expect(tieStopNote).toBeDefined();
		longDoc.history.edit('add cross-system tie', () => {
			// A tie pairs matching pitches across the system break.
			tieStopNote?.setPitch({ step: 'F', octave: 4 });
			if (tieStartNote && tieStopNote) {
				tieStartNote.addTie(tieStopNote);
			}
		});

		const longEditor = new EditingSession(longDoc);
		const { score, stage, drawnSystems } = await liveRenderedScore(
			longDoc,
			overrides,
		);
		const totalSystems = score.getElements().systems().length;

		// Edit bar 1 (system 0): untouched systems 1->2 hold the cross-system tie, so system 0 stays incremental!
		longEditor.select(longNotes[0] as MNote);
		longEditor.setPitch({ step: 'A', octave: 4 });
		expect(drawnSystems).toHaveLength(2);
		expect(drawnSystems[1]).toEqual([0]);

		let fresh = await renderedScore(longDoc, overrides);
		assertMatchesFullRender(
			score,
			stage.engravings.at(-1) as Engraving,
			fresh.score,
			fresh.stage.engravings.at(-1) as Engraving,
		);
		fresh.score.dispose();

		// Edit inside system 1 (which carries the outgoing cross-system tie): falls back cleanly to full draw.
		const sys1FirstNote =
			longDoc.score.parts[0]?.measures[sys1Boxes?.[0]?.getIndex() ?? 4]
				?.notes[0];
		longEditor.select(sys1FirstNote as MNote);
		longEditor.setPitch({ step: 'G', octave: 4 });
		expect(drawnSystems).toHaveLength(3);
		expect(drawnSystems[2]?.length).toBe(totalSystems);

		fresh = await renderedScore(longDoc, overrides);
		assertMatchesFullRender(
			score,
			stage.engravings.at(-1) as Engraving,
			fresh.score,
			fresh.stage.engravings.at(-1) as Engraving,
		);
		score.dispose();
		fresh.score.dispose();
	});

	it('renders positioned gaps without mutating the document and keeps live editing working', async () => {
		const initialMeasureCount = document.score.parts[0]?.measures.length ?? 0;
		const { score } = await liveRenderedScore(document, {
			gaps: [
				{ beforeBarIndex: 0, durationMs: 3000, label: '0:03' },
				{ beforeBarIndex: 2, durationMs: 2000, label: '0:02' },
			],
		});

		// Caller's MDocument is untouched: no synthetic gap measures were inserted.
		expect(document.score.parts[0]?.measures.length).toBe(initialMeasureCount);
		expect(
			score.getGaps().map((g) => ({ index: g.measureIndex, label: g.label })),
		).toEqual([
			{ index: 0, label: '0:03' },
			{ index: 3, label: '0:02' },
		]);
		expect(score.getSequence().gapAt(1500)?.progress).toBeCloseTo(0.5, 2);

		// Live editing on a real note still works and updates the live score.
		const view = new FakeEditingView();
		const controller = score.createEditingController(editor, { view });
		editor.select(note(5));
		const beforeFocus = controller.getPresentation().focus;
		editor.setPitch({ step: 'A', octave: 5 });
		const afterFocus = controller.getPresentation().focus;

		expect(document.score.parts[0]?.measures.length).toBe(initialMeasureCount);
		expect(afterFocus).not.toBeNull();
		expect(afterFocus).not.toBe(beforeFocus);
		expect(afterFocus?.getSources()).toContain(note(5));
		expect(score.getGaps()).toHaveLength(2);

		editor.undo();
		expect(controller.getPresentation().focus).toBe(beforeFocus);
		expect(score.getGaps()).toHaveLength(2);
		score.dispose();
	});
});

function multiSystemDoc(measureCount: number) {
	const doc = MDocument.empty();
	const part = doc.score.addPart();
	const notes: MNote[] = [];
	for (let m = 0; m < measureCount; m++) {
		const voice = part.addMeasure().getOrCreateVoice('1');
		for (const step of ['C', 'D', 'E', 'F'] as const) {
			notes.push(voice.addNote({ step, octave: 4, type: 'quarter' }));
		}
	}
	return { doc, notes };
}

function assertMatchesFullRender(
	live: Score,
	liveEngraving: Engraving,
	full: Score,
	fullEngraving: Engraving,
): void {
	expect(liveEngraving.width).toBeCloseTo(fullEngraving.width, 4);
	expect(liveEngraving.height).toBeCloseTo(fullEngraving.height, 4);
	expect(liveEngraving.origin.x).toBeCloseTo(fullEngraving.origin.x, 4);
	expect(liveEngraving.origin.y).toBeCloseTo(fullEngraving.origin.y, 4);
	expect(liveEngraving.ops.length).toBe(fullEngraving.ops.length);
	for (let i = 0; i < liveEngraving.ops.length; i++) {
		const a = liveEngraving.ops[i];
		const b = fullEngraving.ops[i];
		expect(a?.call.kind).toBe(b?.call.kind);
		if (a?.bounds && b?.bounds) {
			expect(a.bounds.x).toBeCloseTo(b.bounds.x, 3);
			expect(a.bounds.y).toBeCloseTo(b.bounds.y, 3);
			expect(a.bounds.w).toBeCloseTo(b.bounds.w, 3);
			expect(a.bounds.h).toBeCloseTo(b.bounds.h, 3);
		}
	}

	const liveMeasures = live.getElements().measures();
	const fullMeasures = full.getElements().measures();
	expect(liveMeasures.length).toBe(fullMeasures.length);
	for (let i = 0; i < liveMeasures.length; i++) {
		const a = liveMeasures[i];
		const b = fullMeasures[i];
		expect(a?.rect.x).toBeCloseTo(b?.rect.x ?? 0, 3);
		expect(a?.rect.y).toBeCloseTo(b?.rect.y ?? 0, 3);
		expect(a?.rect.w).toBeCloseTo(b?.rect.w ?? 0, 3);
		expect(a?.rect.h).toBeCloseTo(b?.rect.h ?? 0, 3);
	}

	const liveNotes = live.getElements().notes();
	const fullNotes = full.getElements().notes();
	expect(liveNotes.length).toBe(fullNotes.length);
	for (let i = 0; i < liveNotes.length; i++) {
		const a = liveNotes[i];
		const b = fullNotes[i];
		expect(a?.rect.x).toBeCloseTo(b?.rect.x ?? 0, 3);
		expect(a?.rect.y).toBeCloseTo(b?.rect.y ?? 0, 3);
		expect(a?.rect.w).toBeCloseTo(b?.rect.w ?? 0, 3);
		expect(a?.rect.h).toBeCloseTo(b?.rect.h ?? 0, 3);
	}

	expect(live.getDurationMs()).toBeCloseTo(full.getDurationMs(), 4);
	// Snapshot succeeds cleanly and matches dimensions.
	const snap = live.snapshot();
	expect(snap.engraving?.width).toBeCloseTo(fullEngraving.width, 4);
	expect(snap.engraving?.height).toBeCloseTo(fullEngraving.height, 4);
}
