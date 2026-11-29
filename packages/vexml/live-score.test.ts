import { beforeEach, describe, expect, it } from 'bun:test';
import { MDocument, type Note as MNote } from '@stringsync/mdom';
import { EditingSession } from './editing-session';
import type { ScoreRenderEvent } from './events';
import { FakeEditingView } from './fake-editing-view';
import { liveRenderedScore } from './render-harness';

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
});
