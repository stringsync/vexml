import { beforeEach, describe, expect, it } from 'bun:test';
import { MDOMParser, MDocument } from '@stringsync/mdom';
import { disposables } from 'core/disposable';
import { Position, Rect } from 'core/geometry';
import { VexFlow } from 'vexflow/core';
import { DefaultEditingBindings } from './default-editing-bindings';
import type { EditingControllerOptions } from './editing-controller';
import { EditingSession } from './editing-session';
import { ElementFactory } from './element-factory';
import { FakeClickEvent } from './fake-click-event';
import { FakeDecorations } from './fake-decorations';
import { FakeEditingView } from './fake-editing-view';
import { FakeHost } from './fake-host';
import { FakeKeyEvent } from './fake-key-event';
import { FakePointerEvent } from './fake-pointer-event';
import { FakeViewport } from './fake-viewport';
import { renderedScore } from './render-harness';
import { Score } from './score';
import { Sequence } from './sequence';
import { TempoMap } from './tempo-map';
import type { VerticalDrag } from './vertical-drag-target';

describe('EditingController selection overlay', () => {
	it.each([
		[0, VexFlow.Glyphs.accidentalSharp],
		[1, VexFlow.Glyphs.accidentalFlat],
		[2, VexFlow.Glyphs.accidentalNatural],
		[4, VexFlow.Glyphs.accidentalDoubleSharp],
		[5, VexFlow.Glyphs.accidentalDoubleFlat],
	])(
		'colors the accidental on note %i with its notehead and clears it when focus moves',
		async (index, accidental) => {
			const { score, stage, click } = await structural('accidentals.musicxml', {
				view: undefined,
				selection: { color: '#123456' },
			});
			const notes = score.getElements().notes();
			const note = required(notes[index], 'note');
			click(note.rect);

			const selectionColors = stage.glyphColors.get('selection') ?? [];
			expect(selectionColors.map((entry) => [entry.text, entry.color])).toEqual(
				[
					[VexFlow.Glyphs.noteheadBlack, '#123456'],
					[accidental, '#123456'],
				],
			);
			expect(stage.created.map((layer) => layer.kind)).toEqual(['background']);
			const haloLayer = required(stage.created[0], 'halo layer').recording;
			expect(haloLayer.arcs).toEqual([
				{
					x: note.rect.x + note.rect.w / 2,
					y: note.rect.y + note.rect.h / 2,
				},
			]);

			const accidentalEntry = required(selectionColors[1], 'accidental glyph');
			expect(accidentalEntry.x).toBeLessThan(note.rect.x);
			expect(
				accidentalEntry.bounds.contains(
					new Position(accidentalEntry.x, accidentalEntry.y),
				),
			).toBe(true);
			click(required(notes[3], 'note without an accidental').rect);
			expect(
				(stage.glyphColors.get('selection') ?? []).map((entry) => [
					entry.text,
					entry.color,
				]),
			).toEqual([[VexFlow.Glyphs.noteheadBlack, '#123456']]);
		},
	);

	it.each([
		[0, VexFlow.Glyphs.accidentalSharp],
		[1, VexFlow.Glyphs.accidentalFlat],
		[2, VexFlow.Glyphs.accidentalNatural],
		[4, VexFlow.Glyphs.accidentalDoubleSharp],
		[5, VexFlow.Glyphs.accidentalDoubleFlat],
	])(
		'selects the owning note and highlights both glyphs when clicking the accidental on note %i',
		async (index, accidental) => {
			const { score, stage, editor } = await structural(
				'accidentals.musicxml',
				{
					view: undefined,
					selection: { color: '#123456' },
				},
			);
			const notes = score.getElements().notes();
			const note = required(notes[index], 'note');
			const ink = note.getInkRect();
			const accidentalX = (ink.x + note.rect.x) / 2;
			const accidentalY = note.rect.y + note.rect.h / 2;
			expect(accidentalX).toBeLessThan(note.rect.x);

			stage.dom.dispatchEvent(new FakeClickEvent(accidentalX, accidentalY));

			expect(editor.getSelection()).toEqual(note.getSources());
			expect(editor.getSelectedMeasures()).toEqual([]);

			const selectionColors = stage.glyphColors.get('selection') ?? [];
			expect(selectionColors.map((entry) => [entry.text, entry.color])).toEqual(
				[
					[VexFlow.Glyphs.noteheadBlack, '#123456'],
					[accidental, '#123456'],
				],
			);
			const haloLayer = required(stage.created[0], 'halo layer').recording;
			expect(haloLayer.arcs).toEqual([
				{
					x: note.rect.x + note.rect.w / 2,
					y: note.rect.y + note.rect.h / 2,
				},
			]);
		},
	);
});

describe('EditingController', () => {
	let f: Fixture;

	beforeEach(() => {
		f = fixture();
	});

	it('reports only snapped note changes and commits once without touching selection or history', () => {
		const progress: VerticalDrag[] = [];
		const commits: VerticalDrag[] = [];
		const { host, controller } = f.create(0, { verticalDrag: true });
		controller.events.on('verticaldrag', (drag) => progress.push(drag));
		controller.events.on('verticaldragcommit', (drag) => commits.push(drag));
		f.editor.select(f.other);
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 24, 44));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 25, 34));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 24, 35));
		expect(controller.getPresentation().marquee).toBeUndefined();
		expect(controller.getPresentation().verticalDrag?.y).toBe(30);
		expect(progress).toEqual([
			{
				kind: 'note',
				source: f.first,
				staffSteps: 2,
				pitch: { step: 'E', octave: 4 },
			},
		]);
		expect(commits).toEqual([]);
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 24, 34));
		host.dom.dispatchEvent(new FakeClickEvent(24, 34));
		expect(commits).toEqual(progress);
		expect(controller.getPresentation().verticalDrag).toBeUndefined();
		expect(f.editor.getSelection()).toEqual([f.other]);
		expect(f.editor.history.canUndo).toBe(false);
	});

	it('snaps a touch rest drag by two staff steps per line and clamps it to the staff', async () => {
		const commits: VerticalDrag[] = [];
		const { stage, score, controller } = await structural('rest.musicxml', {
			verticalDrag: true,
		});
		const note = required(
			score
				.getElements()
				.notes()
				.find(
					(note) => note.getSources()[0]?.type === 'quarter' && note.isRest(),
				),
			'quarter rest',
		);
		const [top, next] = note.getMeasure().getStaves()[0]?.getLineYs() ?? [];
		const space =
			required(next, 'second staff line') - required(top, 'top staff line');
		const x = note.rect.x + note.rect.w / 2;
		const y = note.rect.y + note.rect.h / 2;
		controller.events.on('verticaldragcommit', (drag) => commits.push(drag));
		const touch = { pointerType: 'touch' };
		stage.dom.dispatchEvent(new FakePointerEvent('pointerdown', x, y, touch));
		stage.dom.dispatchEvent(
			new FakePointerEvent('pointermove', x, y - space, touch),
		);
		expect(controller.getPresentation().verticalDrag?.label).toBe('Line 4');
		stage.dom.dispatchEvent(
			new FakePointerEvent('pointermove', x, y - 4 * space, touch),
		);
		expect(controller.getPresentation().verticalDrag?.label).toBe(
			'Line 5 (top)',
		);
		expect(controller.getPresentation().marquee).toBeUndefined();
		stage.dom.dispatchEvent(
			new FakePointerEvent('pointerup', x, y - 4 * space, touch),
		);
		expect(commits).toEqual([
			{
				kind: 'rest',
				source: required(note.getSources()[0], 'rest source'),
				staffSteps: 4,
				line: 5,
			},
		]);
	});

	it('spells the drag label with the host formatter and falls back on null', () => {
		const { host, controller } = f.create(0, {
			verticalDrag: true,
			verticalDragLabel: (drag) =>
				drag.kind === 'note' ? `${drag.pitch.step}b${drag.pitch.octave}` : null,
		});
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 24, 44));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 24, 35));
		expect(controller.getPresentation().verticalDrag?.label).toBe('Eb4');
	});

	it('keeps horizontal note drags as marquees and cancels vertical edits on Escape', () => {
		const commits: VerticalDrag[] = [];
		const { host, controller } = f.create(0, { verticalDrag: true });
		controller.events.on('verticaldragcommit', (drag) => commits.push(drag));
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 24, 44));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 60, 45));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 24, 20));
		expect(controller.getPresentation().marquee).toBeDefined();
		host.dom.dispatchEvent(new FakeKeyEvent('Escape'));
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 24, 44));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 24, 20));
		expect(controller.getPresentation().verticalDrag).toBeDefined();
		host.dom.dispatchEvent(new FakeKeyEvent('Escape'));
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 24, 20));
		expect(controller.getPresentation().verticalDrag).toBeUndefined();
		expect(commits).toEqual([]);
	});

	it('previews a rectangle across voices, commits on release and consumes its click without scrolling', () => {
		const { host, controller } = f.create();
		f.editor.select(f.hidden);
		const scrolls = host.scroller.calls.length;
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 100, 60));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 10, 30));
		expect(controller.getPresentation().marquee).toEqual(
			new Rect(10, 30, 90, 30),
		);
		expect(controller.getPresentation().selected).toHaveLength(3);
		expect(f.editor.getSelection()).toEqual([f.hidden]);
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 10, 30));
		expect(f.editor.getSelection()).toEqual([f.first, f.second, f.other]);
		expect(controller.getPresentation().marquee).toBeUndefined();
		host.dom.dispatchEvent(new FakeClickEvent(10, 30));
		expect(f.editor.getSelection()).toHaveLength(3);
		expect(host.scroller.calls).toHaveLength(scrolls);
	});

	it('selects every notehead touched by a horizontal drag or partial marquee overlap', () => {
		const { host, controller } = f.create();
		// Flat horizontal drag (dy = 0) starting on note 1 center (24, 44) to note 3 center (84, 44).
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 24, 44));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 84, 44));
		expect(controller.getPresentation().selected).toHaveLength(3);
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 84, 44));
		expect(f.editor.getSelection()).toEqual([f.first, f.second, f.other]);

		// Tight marquee that only clips the edges of notes 1 and 2 (x: 26..52, y: 42..46).
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 26, 42));
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 52, 46));
		expect(f.editor.getSelection()).toEqual([f.first, f.second]);
	});

	it('scopes drag selection to the active voice when inactive voices are dimmed', () => {
		const { host, controller } = f.create(0, { dimInactiveVoices: true });
		f.editor.select(f.first);
		expect(f.editor.getActiveVoice()?.voice).toBe('1');

		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 24, 44));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 84, 44));
		expect(controller.getPresentation().selected).toHaveLength(2);
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 84, 44));
		expect(f.editor.getSelection()).toEqual([f.first, f.second]);
		expect(f.editor.getActiveVoice()?.voice).toBe('1');

		// Switching active voice to voice 2 scopes drag selection to voice 2.
		f.editor.setActiveVoice({ part: f.other.part, voice: '2' });
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 10, 30));
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 100, 60));
		expect(f.editor.getSelection()).toEqual([f.other]);
		expect(f.editor.getActiveVoice()?.voice).toBe('2');

		// Disabling dimming restores cross-voice drag selection.
		controller.setDimInactiveVoices(false);
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 10, 30));
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 100, 60));
		expect(f.editor.getSelection()).toEqual([f.first, f.second, f.other]);
	});

	it('scopes marquee drag selection to the active voice when score voice focus is set externally', () => {
		const { host, score, controller } = f.create(0, {
			dimInactiveVoices: false,
		});
		f.editor.select(f.first);
		score.setVoiceFocus({ partId: f.first.part.id, voiceId: '1' });

		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 10, 30));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 100, 60));
		expect(controller.getPresentation().selected).toHaveLength(2);
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 100, 60));
		expect(f.editor.getSelection()).toEqual([f.first, f.second]);

		// Clearing external voice focus restores cross-voice marquee drag selection.
		score.setVoiceFocus(null);
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 10, 30));
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 100, 60));
		expect(f.editor.getSelection()).toEqual([f.first, f.second, f.other]);
	});

	it.each([
		['ctrl', { ctrlKey: true }],
		['meta', { metaKey: true }],
	])(
		'adds to the starting selection with the %s modifier and removes departed preview hits',
		(_, modifier) => {
			const { host, controller } = f.create();
			f.editor.select(f.other);
			host.dom.dispatchEvent(
				new FakePointerEvent('pointerdown', 10, 30, modifier),
			);
			host.dom.dispatchEvent(new FakePointerEvent('pointermove', 60, 60));
			expect(controller.getPresentation().selected).toHaveLength(3);
			host.dom.dispatchEvent(new FakePointerEvent('pointermove', 30, 60));
			expect(controller.getPresentation().selected).toHaveLength(2);
			host.dom.dispatchEvent(new FakePointerEvent('pointerup', 30, 60));
			expect(f.editor.getSelection()).toEqual([f.other, f.first]);
		},
	);

	it('clears the selection on an empty-space drag when deselecting is allowed, keeping tiny drags as clicks', () => {
		const { host, controller } = f.create(0, { allowDeselect: true });
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 22, 42));
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 23, 43));
		host.dom.dispatchEvent(new FakeClickEvent(23, 43));
		expect(f.editor.getSelection()).toEqual([f.first]);
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 100, 60));
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 150, 80));
		expect(f.editor.getSelection()).toEqual([]);
		expect(controller.getPresentation().marquee).toBeUndefined();
	});

	it('keeps the selection on an empty-space drag when deselecting is disallowed, keeping tiny drags as clicks', () => {
		const { host, controller } = f.create(0, { allowDeselect: false });
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 22, 42));
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 23, 43));
		host.dom.dispatchEvent(new FakeClickEvent(23, 43));
		expect(f.editor.getSelection()).toEqual([f.first]);
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 100, 60));
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 150, 80));
		expect(f.editor.getSelection()).toEqual([f.first]);
		expect(controller.getPresentation().marquee).toBeUndefined();
	});

	it('commits the preview once when released capture is lost before pointerup', () => {
		const { host, controller } = f.create();
		f.editor.select(f.other);
		let commits = 0;
		f.editor.events.on('selectionchange', () => commits++);
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 10, 30));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 60, 60));
		// Capture-loss coordinates may be zero; preserve the displayed preview.
		host.dom.dispatchEvent(
			new FakePointerEvent('lostpointercapture', 0, 0, {
				pointerId: 2,
				button: -1,
				buttons: 0,
			}),
		);
		expect(controller.getPresentation().marquee).toBeDefined();
		host.dom.dispatchEvent(
			new FakePointerEvent('lostpointercapture', 0, 0, {
				button: -1,
				buttons: 0,
			}),
		);
		expect(f.editor.getSelection()).toEqual([f.first, f.second]);
		expect(controller.getPresentation().marquee).toBeUndefined();
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 60, 60));
		host.dom.dispatchEvent(new FakeClickEvent(60, 60));
		expect(f.editor.getSelection()).toEqual([f.first, f.second]);
		expect(commits).toBe(1);
	});

	it('cancels the preview on Escape', () => {
		const { host, view } = f.create();
		f.editor.select(f.other);
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 10, 30));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 60, 60));
		host.dom.dispatchEvent(new FakeKeyEvent('Escape'));
		expect(view.renders.at(-1)?.marquee).toBeUndefined();
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 60, 60));
		expect(f.editor.getSelection()).toEqual([f.other]);
	});

	it.each(['pointercancel', 'lostpointercapture'])(
		'cancels the preview on %s',
		(type) => {
			const { host, view } = f.create();
			f.editor.select(f.other);
			host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 10, 30));
			host.dom.dispatchEvent(new FakePointerEvent('pointermove', 60, 60));
			host.dom.dispatchEvent(new FakePointerEvent(type, 60, 60));
			expect(view.renders.at(-1)?.marquee).toBeUndefined();
			host.dom.dispatchEvent(new FakePointerEvent('pointerup', 60, 60));
			expect(f.editor.getSelection()).toEqual([f.other]);
		},
	);

	it('cancels the preview when the controller is suspended', () => {
		const { host, controller, view } = f.create();
		f.editor.select(f.other);
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 10, 30));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 60, 60));
		controller.setEnabled(false);
		expect(view.renders.at(-1)?.marquee).toBeUndefined();
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 60, 60));
		expect(f.editor.getSelection()).toEqual([f.other]);
	});

	it('cancels the preview when the controller is disposed', () => {
		const { host, controller, view } = f.create();
		f.editor.select(f.other);
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 10, 30));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 60, 60));
		controller.dispose();
		expect(view.renders.at(-1)?.marquee).toBeUndefined();
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 60, 60));
		expect(f.editor.getSelection()).toEqual([f.other]);
	});

	it.each([
		['touch drags', { pointerType: 'touch' }],
		['secondary buttons', { button: 2 }],
	])('ignores %s', (_, opts) => {
		const { host, controller } = f.create();
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 10, 30, opts));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 60, 60));
		expect(controller.getPresentation().marquee).toBeUndefined();
	});

	it('ignores a release from another pointer', () => {
		const { host } = f.create();
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 10, 30));
		host.dom.dispatchEvent(
			new FakePointerEvent('pointerup', 60, 60, { pointerId: 2 }),
		);
		expect(f.editor.getSelection()).toEqual([]);
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 60, 60));
		expect(f.editor.getSelection()).toEqual([f.first, f.second]);
	});

	it('ignores pointer input when it is disabled', () => {
		const { host } = f.create(0, { pointer: false });
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 10, 30));
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 100, 60));
		expect(f.editor.getSelection()).toEqual([]);
	});

	it('handles scoped keys, extending the selection with Shift', () => {
		const { host } = f.create();
		const arrow = new FakeKeyEvent('ArrowRight');
		host.dom.dispatchEvent(arrow);
		expect(arrow.defaultPrevented).toBe(true);
		expect(f.editor.getFocus()).toBe(f.first);
		host.dom.dispatchEvent(new FakeKeyEvent('ArrowRight', { shiftKey: true }));
		expect(f.editor.getSelection()).toEqual([f.first, f.second]);
	});

	it.each([
		['an unhandled key', 'x', {}],
		['a modified key', 'ArrowLeft', { ctrlKey: true }],
		['a composing key', 'ArrowLeft', { isComposing: true }],
	])('leaves %s alone', (_, key, opts) => {
		const { host } = f.create();
		host.dom.dispatchEvent(new FakeKeyEvent('ArrowRight'));
		host.dom.dispatchEvent(new FakeKeyEvent('ArrowRight'));
		const event = new FakeKeyEvent(key, opts);
		host.dom.dispatchEvent(event);
		expect(event.defaultPrevented).toBe(false);
		expect(f.editor.getFocus()).toBe(f.second);
	});

	it('leaves keys alone after it is disposed', () => {
		const { host, controller } = f.create();
		host.dom.dispatchEvent(new FakeKeyEvent('ArrowRight'));
		controller.dispose();
		const after = new FakeKeyEvent('ArrowLeft');
		host.dom.dispatchEvent(after);
		expect(after.defaultPrevented).toBe(false);
		expect(f.editor.getFocus()).toBe(f.first);
	});

	it('extends within a voice, toggles frets and rejects cross-voice Shift-clicks', () => {
		const { host, score } = f.create();
		host.dom.dispatchEvent(new FakeClickEvent(22, 42));
		host.dom.dispatchEvent(new FakeClickEvent(52, 42, { shiftKey: true }));
		expect(f.editor.getSelection()).toEqual([f.first, f.second]);
		host.dom.dispatchEvent(new FakeClickEvent(82, 42, { ctrlKey: true }));
		expect(f.editor.getSelection()).toEqual([f.first, f.second, f.other]);
		host.dom.dispatchEvent(new FakeClickEvent(82, 42, { ctrlKey: true }));
		expect(f.editor.getSelection()).toEqual([f.first, f.second]);
		host.dom.dispatchEvent(new FakeClickEvent(82, 42, { shiftKey: true }));
		expect(f.editor.getSelection()).toEqual([f.first, f.second]);
		host.dom.dispatchEvent(new FakeClickEvent(150, 80));
		expect(f.editor.getSelection()).toEqual([]);
		expect(f.editor.getActiveVoice()?.voice).toBe('1');
		score.dispose();
	});

	it('refreshes after programmatic selection and follows the focus glyph or unindexed note measure', () => {
		const { host, controller, view } = f.create();
		f.editor.select(f.second);
		expect(view.renders.at(-1)?.focus?.getSources()).toEqual([f.second]);
		expect(host.scroller.calls.at(-1)).toEqual(new Rect(50, 40, 8, 8));
		host.scrolled();
		expect(host.scroller.calls.length).toBe(1);
		f.editor.select(f.hidden);
		expect(controller.getPresentation().focus).toBeNull();
		expect(host.scroller.calls.at(-1)).toEqual(new Rect(0, 0, 200, 100));
	});

	it('rebinds persistent selection to replacement render geometry and disposes only its own resources', () => {
		const old = f.create();
		f.editor.select(f.second);
		const oldNote = old.controller.getPresentation().focus;
		old.score.dispose();
		expect(old.view.disposed).toBe(true);
		const count = old.view.renders.length;
		const next = f.create(10);
		expect(next.view.renders.at(-1)?.focus?.getSources()).toEqual([f.second]);
		expect(next.controller.getPresentation().focus).not.toBe(oldNote);
		expect(next.controller.getPresentation().position?.x).toBe(60);
		f.editor.select(f.first);
		expect(old.view.renders.length).toBe(count);
		expect(next.view.renders.at(-1)?.focus?.getSources()).toEqual([f.first]);
		old.host.dom.dispatchEvent(new FakeClickEvent(82, 42));
		expect(f.editor.getFocus()).toBe(f.first);
	});

	it.each([
		['clicking the selected note', () => new FakeClickEvent(22, 42)],
		['clicking empty space', () => new FakeClickEvent(150, 80)],
		[
			'ctrl-clicking the selected note',
			() => new FakeClickEvent(22, 42, { ctrlKey: true }),
		],
		['pressing Escape', () => new FakeKeyEvent('Escape')],
	])('retains the selection when %s without deselecting', (_, gesture) => {
		const { host } = f.create(0, {
			allowDeselect: false,
			toggleOnClick: true,
		});
		host.dom.dispatchEvent(new FakeClickEvent(22, 42));
		host.dom.dispatchEvent(gesture());
		expect(f.editor.getSelection()).toEqual([f.first]);
	});

	it('refuses to clear a retained selection but still toggles and replaces notes', () => {
		const { host, controller } = f.create(0, {
			allowDeselect: false,
			toggleOnClick: true,
		});
		host.dom.dispatchEvent(new FakeClickEvent(22, 42));
		expect(controller.execute({ type: 'clear' })).toBe(false);
		host.dom.dispatchEvent(new FakeClickEvent(52, 42, { ctrlKey: true }));
		expect(f.editor.getSelection()).toHaveLength(2);
		host.dom.dispatchEvent(new FakeClickEvent(52, 42, { ctrlKey: true }));
		expect(f.editor.getSelection()).toEqual([f.first]);
		host.dom.dispatchEvent(new FakeClickEvent(52, 42));
		expect(f.editor.getSelection()).toEqual([f.second]);
	});

	it.each([
		['Escape', () => new FakeKeyEvent('Escape')],
		['an empty-space click', () => new FakeClickEvent(150, 80)],
		['a click on the third note', () => new FakeClickEvent(82, 42)],
	])(
		'dismisses a range of notes to its focus on %s without moving focus or scrolling',
		(_, dismissal) => {
			const { host, controller } = f.create(0, { allowDeselect: false });
			f.editor.select(f.first);
			f.editor.select(f.second, { extend: true });
			const position = controller.getPresentation().position;
			const scrolls = host.scroller.calls.length;
			host.dom.dispatchEvent(dismissal());
			expect(f.editor.getSelection()).toEqual([f.second]);
			expect(f.editor.getFocus()).toBe(f.second);
			expect(controller.getPresentation().position).toBe(position);
			expect(host.scroller.calls).toHaveLength(scrolls);
			host.dom.dispatchEvent(new FakeKeyEvent('ArrowLeft', { shiftKey: true }));
			expect(f.editor.getSelection()).toEqual([f.first, f.second]);
		},
	);

	it.each([
		['Escape', () => new FakeKeyEvent('Escape')],
		['an empty-space click', () => new FakeClickEvent(150, 80)],
		['a click on the third note', () => new FakeClickEvent(82, 42)],
	])(
		'dismisses an explicit set of notes to its focus on %s without moving focus or scrolling',
		(_, dismissal) => {
			const { host, controller } = f.create(0, { allowDeselect: false });
			f.editor.selectNotes([f.first, f.second]);
			const position = controller.getPresentation().position;
			const scrolls = host.scroller.calls.length;
			host.dom.dispatchEvent(dismissal());
			expect(f.editor.getSelection()).toEqual([f.second]);
			expect(f.editor.getFocus()).toBe(f.second);
			expect(controller.getPresentation().position).toBe(position);
			expect(host.scroller.calls).toHaveLength(scrolls);
			host.dom.dispatchEvent(new FakeKeyEvent('ArrowLeft', { shiftKey: true }));
			expect(f.editor.getSelection()).toEqual([f.first, f.second]);
		},
	);

	it('suspends input and visuals while keeping selection without scrolling on reactivation', () => {
		const { host, controller, view } = f.create(0, { enabled: false });
		host.dom.dispatchEvent(new FakeKeyEvent('ArrowRight'));
		host.dom.dispatchEvent(new FakeClickEvent(22, 42));
		expect(controller.execute({ type: 'select', note: f.first })).toBe(false);
		expect(controller.selectVoice({ part: f.first.part, voice: '1' })).toBe(
			false,
		);
		expect(f.editor.getFocus()).toBeNull();
		f.editor.select(f.second);
		expect(view.renders.at(-1)).toEqual({
			selected: [],
			focus: null,
			caret: null,
			measures: [],
			barline: null,
			structuralFocus: null,
			markings: [],
			marking: null,
			position: null,
		});
		expect(host.scroller.calls).toHaveLength(0);
		controller.setEnabled(true);
		expect(view.renders.at(-1)?.focus?.getSources()).toEqual([f.second]);
		expect(host.scroller.calls).toHaveLength(0);
		controller.setEnabled(false);
		expect(f.editor.getFocus()).toBe(f.second);
		controller.setEnabled(true);
		expect(controller.handleKey(new FakeKeyEvent('ArrowLeft'))).toBe(true);
		expect(f.editor.getFocus()).toBe(f.first);
		controller.dispose();
		const count = view.renders.length;
		controller.setEnabled(false);
		expect(view.renders).toHaveLength(count);
	});

	it('resolves and follows a caret before, between and after notes', () => {
		const { host, controller } = f.create();
		const target = {
			part: f.first.part,
			measure: f.first.measure,
			voice: '1',
			staff: 1,
		};
		f.editor.setCaret({ ...target, onset: 0 });
		expect(controller.getPresentation().caret).toEqual(new Rect(20, 40, 0, 40));
		f.editor.moveCaret(0.5);
		expect(controller.getPresentation().caret).toEqual(new Rect(35, 40, 0, 40));
		expect(host.scroller.calls.at(-1)).toEqual(new Rect(35, 40, 0, 40));
		f.editor.moveCaret(3);
		expect(controller.getPresentation().caret).toEqual(
			new Rect(200, 40, 0, 40),
		);
	});

	it('clears the caret for note selection and honors allowDeselect on dismissal', () => {
		const { host, controller } = f.create(0, { allowDeselect: false });
		const target = {
			part: f.first.part,
			measure: f.first.measure,
			voice: '1',
			staff: 1,
			onset: 0,
		};
		f.editor.setCaret(target);
		host.dom.dispatchEvent(new FakeClickEvent(22, 42));
		expect(f.editor.getCaret()).toBeNull();
		expect(f.editor.getSelection()).toEqual([f.first]);
		f.editor.setCaret(target);
		host.dom.dispatchEvent(new FakeClickEvent(150, 80));
		expect(f.editor.getCaret()).toEqual(target);
		expect(controller.execute({ type: 'clear' })).toBe(false);
		expect(f.editor.getCaret()).toEqual(target);
		controller.setEnabled(false);
		expect(controller.getPresentation().caret).toEqual(new Rect(20, 40, 0, 40));
	});

	it('rebinds the caret to replacement render geometry', () => {
		const old = f.create();
		f.editor.setCaret({
			part: f.first.part,
			measure: f.first.measure,
			voice: '1',
			staff: 1,
			onset: 0.5,
		});
		old.score.dispose();
		const next = f.create(10);
		expect(next.controller.getPresentation().caret).toEqual(
			new Rect(45, 40, 0, 40),
		);
	});

	it('draws a configured caret, clears its ink and disposes its layers', () => {
		const { host, score } = f.create(0, {
			view: undefined,
			selection: { caretColor: '#123456', caretWidth: 4 },
		});
		f.editor.setCaret({
			part: f.first.part,
			measure: f.first.measure,
			voice: '1',
			staff: 1,
			onset: 0,
		});
		const focus = host.created[1];
		expect(focus?.recording.fills).toContainEqual({
			x: 18,
			y: 40,
			w: 4,
			h: 40,
			style: '#123456',
		});
		f.editor.clearCaret();
		expect(focus?.recording.clears).toContainEqual({
			x: 17,
			y: 39,
			w: 6,
			h: 42,
		});
		score.dispose();
		expect(host.created.every((layer) => layer.disposed)).toBe(true);
	});

	it('allows opting out of native input and following while retaining command execution', () => {
		const { host, controller } = f.create(0, {
			pointer: false,
			keyboard: false,
			follow: false,
		});
		host.dom.dispatchEvent(new FakeKeyEvent('ArrowRight'));
		host.dom.dispatchEvent(new FakeClickEvent(22, 42));
		expect(f.editor.getFocus()).toBeNull();
		controller.execute({ type: 'move', move: { unit: 'note', direction: 1 } });
		expect(f.editor.getFocus()).toBe(f.first);
		expect(host.scroller.calls).toEqual([]);
		controller.scrollIntoView();
		expect(host.scroller.calls.length).toBe(1);
	});

	it('makes no selection layers until there is a selection to draw', () => {
		const { host, controller } = f.create(0, {
			view: undefined,
			enabled: false,
		});
		controller.setEnabled(true);
		controller.setEnabled(false);
		expect(host.created).toHaveLength(0);
		controller.setEnabled(true);
		f.editor.select(f.first);
		// Selected glyph-backed notes recolor at paint time on the base surface, so only
		// the background halo layer is allocated (no foreground content overlay needed).
		expect(host.created.map((layer) => layer.kind)).toEqual(['background']);
	});

	it('colors selected notes, with a region and cursor-only halo and outline', () => {
		const { host, decorations, score } = f.create(0, {
			view: undefined,
			selection: { color: '#ff3d9e', focusColor: '#a80050' },
		});
		f.editor.selectNotes([f.first, f.other]);
		const layer = host.created[0];
		expect(layer?.kind).toBe('background');
		expect(host.created).toHaveLength(1);
		expect(
			(host.glyphColors.get('selection') ?? []).map((entry) => [
				entry.text,
				entry.color,
			]),
		).toEqual([
			['q', '#ff3d9e'],
			['3', '#ff3d9e'],
			['3', '#ff3d9e'],
		]);
		expect(layer?.recording.ops.filter((op) => op.startsWith('fill:'))).toEqual(
			['fill:arc:#ff3d9e', 'fill:arc:#ff3d9e', 'fill:arc:#ff3d9e'],
		);
		expect(layer?.recording.fills).toHaveLength(0);
		expect(layer?.recording.roundRects).toHaveLength(0);
		const note = score.getElements().noteLookup.get(f.first);
		expect(note && decorations.color.has(note)).toBe(false);
		expect(note && decorations.halo.has(note)).toBe(false);
		f.editor.clearSelection();
		expect(layer?.recording.clears.length).toBe(3);
		expect(host.glyphColors.get('selection')).toEqual([]);
		score.dispose();
		expect(layer?.disposed).toBe(true);
	});

	it('removes the group region when selection shrinks to one note', () => {
		const { host } = f.create(0, { view: undefined });
		f.editor.selectNotes([f.first, f.second]);
		const layer = host.created[0];
		const region = layer?.recording.roundRects[0];
		f.editor.select(f.second);
		expect(layer?.recording.roundRects).toHaveLength(1);
		expect(region && layer?.recording.clears).toContainEqual({
			x: (region?.x ?? 0) - 1,
			y: (region?.y ?? 0) - 1,
			w: (region?.w ?? 0) + 2,
			h: (region?.h ?? 0) + 2,
		});
	});

	it('maps up/down to vertical movement and selects explicit chord edges', () => {
		const chord = f.editor.history.edit('Add chord', () =>
			f.first.measure.getOrCreateVoice('1').addChord(
				[
					{ step: 'E', octave: 4 },
					{ step: 'G', octave: 4 },
				],
				{ type: 'whole' },
			),
		);
		const high = required(chord.notes[1], 'upper chord note');
		const { controller } = f.create();
		controller.execute({ type: 'select', note: chord.lead, chordEdge: 'top' });
		expect(f.editor.getFocus()).toBe(high);
		const bindings = new DefaultEditingBindings();
		controller.execute(
			required(bindings.resolve(new FakeKeyEvent('ArrowDown')), 'Down binding'),
		);
		expect(f.editor.getFocus()).toBe(chord.lead);
		controller.execute(
			required(bindings.resolve(new FakeKeyEvent('ArrowUp')), 'Up binding'),
		);
		expect(f.editor.getFocus()).toBe(high);
		controller.execute({ type: 'select', note: high, chordEdge: 'bottom' });
		expect(f.editor.getFocus()).toBe(chord.lead);
	});

	it('selects explicit repeat and implicit ordinary barlines by pointer', async () => {
		const { score, editor, controller, click, key } =
			await structural('repeats.musicxml');
		const barlines = score.getElements().barlines();
		const forward = required(
			barlines.find(
				(barline) =>
					barline.getLocation() === 'left' &&
					barline.getSources()[0]?.repeat === 'forward',
			),
			'forward repeat',
		);
		const implicit = required(
			barlines.find(
				(barline) =>
					barline.getLocation() === 'right' &&
					barline.getSources().length === 0,
			),
			'implicit barline',
		);
		click(forward.rect);
		expect(editor.getSelectedBarline()).toEqual({
			measure: required(forward.getMeasure().getSources()[0], 'measure'),
			location: 'left',
			barline: required(forward.getSources()[0], 'repeat barline'),
		});
		expect(controller.getPresentation().barline).toBe(forward);
		expect(controller.getPresentation().structuralFocus).toBe(forward);
		expect(controller.getPresentation().position).toBe(forward.rect);

		click(implicit.rect);
		const selected = required(editor.getSelectedBarline(), 'selection');
		expect(selected.location).toBe('right');
		expect(selected.barline).toBeNull();
		expect(selected.measure).toBe(
			required(implicit.getMeasure().getSources()[0], 'measure'),
		);
		expect(controller.getPresentation().barline).toBe(implicit);

		// Shift-click selects one barline at a time; arrows step through the part's barlines.
		click(forward.rect, true);
		expect(controller.getPresentation().barline).toBe(forward);
		key('ArrowRight');
		expect(editor.getSelectedBarline()).toEqual({
			measure: required(forward.getMeasure().getSources()[0], 'measure'),
			location: 'right',
			barline: null,
		});
	});

	it('selects an empty measure in the clicked part only', async () => {
		const { score, editor, controller, click } = await structural(
			'structure_two_parts.musicxml',
		);
		const [top, bottom] = score.getElements().measures();
		const lower = required(bottom, 'second part measure');
		click(lower.rect);
		expect(editor.getSelectedMeasures()).toEqual([
			required(lower.getSources()[0], 'measure'),
		]);
		expect(controller.getPresentation().measures).toEqual([lower]);
		expect(controller.getPresentation().measures).not.toContain(top);
		expect(controller.getPresentation().structuralFocus).toBe(lower);

		// A measure range never crosses parts: Shift-click in another part starts afresh.
		click(required(top, 'first part measure').rect, true);
		expect(editor.getSelectedMeasures()).toEqual([
			required(top?.getSources()[0], 'measure'),
		]);
	});

	it('extends a measure range forwards and backwards across a wrapped system', async () => {
		const { score, editor, controller, click, key } = await structural(
			'print_new_system.musicxml',
			{ view: undefined },
		);
		const measures = score.getElements().measures();
		expect(new Set(measures.map((m) => m.getBox().getSystem())).size).toBe(2);
		const at = (i: number) => required(measures[i], `measure ${i}`);
		const blank = (i: number) => {
			// Staff space between the start of the bar and its first note.
			const rect = at(i).rect;
			return new Rect(rect.x + 2, rect.y + 2, 2, 2);
		};
		const sources = (from: number, to: number) =>
			measures.slice(from, to + 1).flatMap((m) => m.getSources());

		click(at(1).rect);
		click(at(3).rect, true);
		expect(editor.getSelectedMeasures()).toEqual(sources(1, 3));
		click(blank(0), true);
		expect(editor.getSelectedMeasures()).toEqual(sources(0, 1));
		expect(controller.getPresentation().structuralFocus).toBe(at(0));

		key('ArrowRight', true);
		key('ArrowRight', true);
		key('ArrowRight', true);
		expect(editor.getSelectedMeasures()).toEqual(sources(1, 3));
		key('ArrowLeft', true);
		expect(editor.getSelectedMeasures()).toEqual(sources(1, 2));
		expect(controller.getPresentation().measures).toEqual([at(1), at(2)]);

		// A plain arrow collapses the range to the bar it moves to.
		key('ArrowRight', true);
		key('ArrowLeft');
		expect(editor.getSelectedMeasures()).toEqual(sources(2, 2));
		key('ArrowRight', true);
		expect(controller.getPresentation().measures).toEqual([at(2), at(3)]);
	});

	it('extends from the focused note to a Shift-clicked bar, and a note click drops the range', async () => {
		const { score, editor, click, key } = await structural(
			'print_new_system.musicxml',
		);
		const notes = score.getElements().notes();
		const measures = score.getElements().measures();
		const note = required(notes[1], 'second note');
		click(note.rect);
		click(required(measures[3], 'last measure').rect, true);
		expect(editor.getSelectedMeasures()).toEqual(
			measures.slice(1).flatMap((m) => m.getSources()),
		);
		expect(editor.getSelection()).toEqual([]);

		click(required(notes[0], 'first note').rect);
		expect(editor.getSelectedMeasures()).toEqual([]);
		expect(editor.getFocus()).toBe(
			required(notes[0]?.getSources()[0], 'first mdom note'),
		);

		click(required(measures[0], 'first measure').rect);
		key('Escape');
		expect(editor.getStructuralFocus()).toBeNull();
	});

	it('follows a structural focus and leaves history untouched', async () => {
		const { score, document, stage, click, key } = await structural(
			'print_new_system.musicxml',
		);
		let changes = 0;
		document.history.events.on('change', () => changes++);
		const measures = score.getElements().measures();
		click(required(measures[0], 'first measure').rect);
		const scrolls = stage.scroller.calls.length;
		key('ArrowRight');
		key('ArrowRight');
		expect(stage.scroller.calls.length).toBe(scrolls + 2);
		expect(stage.scroller.calls.at(-1)).toBe(measures[2]?.rect);
		expect(changes).toBe(0);
	});

	it('draws focus and range overlays and refreshes them after rerendering the same document', async () => {
		const first = await structural('print_new_system.musicxml', {
			view: undefined,
		});
		const measures = first.score.getElements().measures();
		first.click(required(measures[0], 'first measure').rect);
		const background = required(first.stage.created[0], 'background layer');
		const foreground = required(first.stage.created[1], 'focus layer');
		const drawn = background.recording.fills.length;
		const outlined = foreground.recording.fills.length;
		first.click(required(measures[3], 'last measure').rect, true);
		const systems = new Set(measures.map((m) => m.getBox().getSystem()));
		expect(background.recording.fills.slice(drawn)).toHaveLength(systems.size);
		const focus = required(measures[3], 'focus').rect;
		expect(foreground.recording.fills.slice(outlined)).toContainEqual(
			expect.objectContaining({ x: focus.x, w: focus.w, h: 2 }),
		);

		first.controller.dispose();
		const { score: rerendered, stage } = await renderedScore(first.document);
		const view = new FakeEditingView();
		const controller = rerendered.createEditingController(first.editor, {
			view,
		});
		const fresh = rerendered.getElements().measures();
		expect(controller.getPresentation().measures).toEqual(fresh);
		expect(controller.getPresentation().measures[0]).not.toBe(measures[0]);
		expect(controller.getPresentation().structuralFocus).toBe(
			required(fresh[3], 'fresh focus'),
		);
		stage.dom.dispatchEvent(new FakeKeyEvent('ArrowLeft', { shiftKey: true }));
		expect(view.renders.at(-1)?.measures).toEqual(fresh.slice(0, 3));
	});

	it('selects and highlights clicked markings (box markings and slurs), supports Escape/toggle, and drives desktop hover halos', async () => {
		const doc =
			new MDOMParser().parseFromString(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Part 1</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>1</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <direction placement="below">
        <direction-type><dynamics><mf/></dynamics></direction-type>
      </direction>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>1</duration><voice>1</voice><type>quarter</type>
        <notations><slur type="start" number="1" placement="above"/></notations>
      </note>
      <note>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>1</duration><voice>1</voice><type>quarter</type>
        <notations><slur type="stop" number="1"/></notations>
      </note>
      <note>
        <rest/>
        <duration>2</duration><voice>1</voice><type>half</type>
      </note>
    </measure>
  </part>
</score-partwise>`);

		const s = await structural(doc, {
			allowDeselect: true,
			toggleOnClick: true,
			selection: {},
			view: undefined,
		});
		const dynamic = required(
			s.score
				.getElements()
				.markings()
				.find((m) => m.getKind() === 'dynamic'),
			'dynamic marking',
		);
		const slur = required(
			s.score
				.getElements()
				.markings()
				.find((m) => m.getKind() === 'slur'),
			'slur marking',
		);
		const curve = required(slur.getCurve(), 'slur curve');
		const slurMid = {
			x: 0.125 * (curve.p0.x + 3 * curve.cp1.x + 3 * curve.cp2.x + curve.p1.x),
			y: 0.125 * (curve.p0.y + 3 * curve.cp1.y + 3 * curve.cp2.y + curve.p1.y),
		};

		// Desktop pointer hover turns on shape-aware halo, ink recolor, and pointer cursor for highlightable markings.
		s.stage.dom.dispatchEvent(
			new FakePointerEvent(
				'pointermove',
				dynamic.rect.x + dynamic.rect.w / 2,
				dynamic.rect.y + dynamic.rect.h / 2,
			),
		);
		expect(dynamic.halo.active).toBe(true);
		expect(dynamic.color.active).toBe(true);
		expect(s.stage.dom.style.cursor).toBe('pointer');

		// Moving pointer onto the slur transfers hover halo and ink color cleanly.
		s.stage.dom.dispatchEvent(
			new FakePointerEvent('pointermove', slurMid.x, slurMid.y),
		);
		expect(dynamic.halo.active).toBe(false);
		expect(dynamic.color.active).toBe(false);
		expect(slur.halo.active).toBe(true);
		expect(slur.color.active).toBe(true);
		expect(s.stage.dom.style.cursor).toBe('pointer');

		// Leaving the score clears hover halo, ink color, and restores the cursor.
		s.stage.dom.dispatchEvent(new FakePointerEvent('pointerleave', 0, 0));
		expect(slur.halo.active).toBe(false);
		expect(slur.color.active).toBe(false);
		expect(s.stage.dom.style.cursor).toBe('');

		s.click(dynamic.rect);
		expect(s.editor.getSelectedMarking()?.kind).toBe('dynamic');
		expect(s.controller.getPresentation().marking).toBe(dynamic);
		expect(s.controller.getPresentation().markings).toEqual([dynamic]);
		expect(s.controller.getPresentation().position).toEqual(dynamic.rect);

		// Clicking again with toggleOnClick clears selection.
		s.click(dynamic.rect);
		expect(s.editor.getSelectedMarking()).toBeNull();
		expect(s.controller.getPresentation().marking).toBeNull();

		// Clicking the slur arc selects the slur; Escape clears it.
		s.stage.dom.dispatchEvent(new FakeClickEvent(slurMid.x, slurMid.y));
		expect(s.editor.getSelectedMarking()?.kind).toBe('slur');
		expect(s.controller.getPresentation().marking).toBe(slur);
		s.key('Escape');
		expect(s.editor.getSelectedMarking()).toBeNull();

		// Disabling hover leaves hover halos off.
		s.controller.dispose();
		const quiet = s.score.createEditingController(s.editor, { hover: false });
		s.stage.dom.dispatchEvent(
			new FakePointerEvent(
				'pointermove',
				dynamic.rect.x + dynamic.rect.w / 2,
				dynamic.rect.y + dynamic.rect.h / 2,
			),
		);
		expect(dynamic.halo.active).toBe(false);
		expect(dynamic.color.active).toBe(false);
		expect(s.stage.dom.style.cursor).toBe('');
		quiet.dispose();
	});

	it('resolves hover and click to EditingMarking for hairpins and all remaining marking kinds without blocking notes', async () => {
		const doc =
			new MDOMParser().parseFromString(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Part 1</part-name></score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <direction placement="above">
        <direction-type><rehearsal enclosure="rectangle">A</rehearsal></direction-type>
      </direction>
      <direction placement="above">
        <direction-type><segno/></direction-type>
      </direction>
      <harmony>
        <root><root-step>G</root-step></root>
        <kind>major</kind>
      </harmony>
      <direction placement="above">
        <direction-type><bracket type="start" number="1" line-end="down" line-type="solid"/></direction-type>
      </direction>
      <direction placement="below">
        <direction-type><wedge type="crescendo" number="1"/></direction-type>
      </direction>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>1</duration><voice>1</voice><type>quarter</type>
        <notations><technical><fingering>1</fingering></technical></notations>
        <lyric number="1"><syllabic>single</syllabic><text>La</text></lyric>
      </note>
      <note>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>1</duration><voice>1</voice><type>quarter</type>
      </note>
      <direction placement="below">
        <direction-type><wedge type="stop" number="1"/></direction-type>
      </direction>
      <direction placement="above">
        <direction-type><bracket type="stop" number="1" line-end="down"/></direction-type>
      </direction>
      <harmony>
        <root><root-step>F</root-step></root>
        <kind>major</kind>
        <frame>
          <frame-strings>6</frame-strings>
          <frame-frets>5</frame-frets>
          <frame-note><string>6</string><fret>1</fret><barre type="start"/></frame-note>
          <frame-note><string>1</string><fret>1</fret><barre type="stop"/></frame-note>
        </frame>
      </harmony>
      <note>
        <pitch><step>G</step><octave>4</octave></pitch>
        <duration>2</duration><voice>1</voice><type>half</type>
      </note>
    </measure>
    <measure number="2">
      <direction placement="above">
        <direction-type><coda/></direction-type>
      </direction>
      <attributes>
        <measure-style><multiple-rest>2</multiple-rest></measure-style>
      </attributes>
      <note>
        <rest measure="yes"/>
        <duration>4</duration><voice>1</voice>
      </note>
    </measure>
    <measure number="3">
      <note>
        <rest measure="yes"/>
        <duration>4</duration><voice>1</voice>
      </note>
    </measure>
  </part>
</score-partwise>`);

		const s = await structural(doc, {
			allowDeselect: true,
			toggleOnClick: true,
			selection: {},
			view: undefined,
		});

		const kinds = [
			'hairpin',
			'rehearsal',
			'chord',
			'lyric',
			'fingering',
			'segno',
			'coda',
			'bar-number',
			'multi-bar-rest',
			'barre',
		] as const;

		const results = kinds.map((kind) => {
			const marking = required(
				s.score
					.getElements()
					.markings()
					.find((m) => m.getKind() === kind),
				`${kind} marking`,
			);
			const wedge = marking.getWedge();
			const pt = wedge
				? {
						x: (wedge.topStart.x + wedge.topEnd.x) / 2,
						y: (wedge.topStart.y + wedge.topEnd.y) / 2,
					}
				: {
						x: marking.rect.x + marking.rect.w / 2,
						y: marking.rect.y + marking.rect.h / 2,
					};

			s.stage.dom.dispatchEvent(
				new FakePointerEvent('pointermove', pt.x, pt.y),
			);
			const hoverHaloActive = marking.halo.active;
			const hoverCursor = s.stage.dom.style.cursor;
			const haloKind = marking.getHaloShape().kind;

			s.stage.dom.dispatchEvent(new FakeClickEvent(pt.x, pt.y));
			const selected = s.editor.getSelectedMarking();
			const matchesPresentation =
				s.controller.getPresentation().marking === marking;
			s.key('Escape');
			return {
				kind,
				hoverHaloActive,
				hoverCursor,
				haloKind,
				selectedKind: selected?.kind,
				sourceMatches: selected?.source === marking.getSources()[0],
				matchesPresentation,
			};
		});

		expect(results).toEqual(
			kinds.map((kind) => ({
				kind,
				hoverHaloActive: true,
				hoverCursor: 'pointer',
				haloKind: kind === 'hairpin' ? 'wedge' : 'pill',
				selectedKind: kind,
				sourceMatches: true,
				matchesPresentation: true,
			})),
		);

		// Notes underneath remain directly clickable.
		const note = required(
			s.score
				.getElements()
				.notes()
				.find((n) => !n.isRest()),
			'first pitched note',
		);
		s.click(note.rect);
		expect(s.editor.getSelectedMarking()).toBeNull();
		expect(s.editor.getFocus()).toBe(note.getSources()[0] ?? null);
		s.controller.dispose();
	});

	it('sets pointer cursor, recolors hovered ink alongside its halo, and restores cursor and color on leave, disable, or dispose', () => {
		const { host, controller, decorations, score } = f.create(0, {
			selection: { color: '#ff3d9e' },
		});
		const first = required(
			score.getElements().noteLookup.get(f.first),
			'first note',
		);
		const second = required(
			score.getElements().noteLookup.get(f.second),
			'second note',
		);
		host.dom.style.cursor = 'grab';

		// Hovering a highlightable note sets pointer cursor and activates ink color + translucent halo.
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 24, 44));
		expect(host.dom.style.cursor).toBe('pointer');
		expect(first.color.active).toBe(true);
		expect(first.halo.active).toBe(true);
		expect(decorations.color.active.get(first)).toBe('#ff3d9e');
		expect(decorations.halo.active.get(first)).toBe('rgba(255, 61, 158, 0.14)');

		// Moving directly to another highlightable note transfers ink + halo without losing the saved cursor.
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 54, 44));
		expect(host.dom.style.cursor).toBe('pointer');
		expect(first.color.active).toBe(false);
		expect(first.halo.active).toBe(false);
		expect(second.color.active).toBe(true);
		expect(second.halo.active).toBe(true);

		// Leaving the score clears color + halo and restores the previous cursor.
		host.dom.dispatchEvent(new FakePointerEvent('pointerleave', 0, 0));
		expect(second.color.active).toBe(false);
		expect(second.halo.active).toBe(false);
		expect(host.dom.style.cursor).toBe('grab');

		// Disabling clears hover color + halo and restores the previous cursor.
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 24, 44));
		expect(host.dom.style.cursor).toBe('pointer');
		expect(first.color.active).toBe(true);
		controller.setEnabled(false);
		expect(first.color.active).toBe(false);
		expect(first.halo.active).toBe(false);
		expect(host.dom.style.cursor).toBe('grab');

		// Re-enabling and disposing clears hover color + halo and restores the previous cursor.
		controller.setEnabled(true);
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 24, 44));
		expect(host.dom.style.cursor).toBe('pointer');
		expect(first.color.active).toBe(true);
		controller.dispose();
		expect(first.color.active).toBe(false);
		expect(first.halo.active).toBe(false);
		expect(host.dom.style.cursor).toBe('grab');
	});

	it('honors custom hover ink and halo colors independently of selection', () => {
		const { host, decorations, score } = f.create(0, {
			hover: { color: '#0ea5e9', haloColor: 'rgba(14, 165, 233, 0.22)' },
		});
		const first = required(
			score.getElements().noteLookup.get(f.first),
			'first note',
		);
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 24, 44));
		expect(decorations.color.active.get(first)).toBe('#0ea5e9');
		expect(decorations.halo.active.get(first)).toBe('rgba(14, 165, 233, 0.22)');
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 150, 80));
		expect(first.color.active).toBe(false);
		expect(first.halo.active).toBe(false);
		expect(host.dom.style.cursor).toBe('');
	});
});

describe('EditingController musical-range drag and grabbed state', () => {
	it('selects a contiguous cross-system musical range forward and backward without a marquee rect or voice switch', () => {
		const m = multiSystemFixture();
		const { host, controller } = m.create({
			dragSelection: 'musical-range',
		});
		const initialVoice = m.editor.getActiveVoice();
		expect(initialVoice?.voice).toBe('1');
		const voiceChanges: number[] = [];
		m.editor.events.on('voicechange', () => voiceChanges.push(1));

		// Forward drag from m0 beat 1 (D4, x=94, y=44) across system break to m2 beat 0 (B4, x=34, y=164).
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 94, 44));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 34, 164));
		expect(controller.getPresentation().marquee).toBeUndefined();
		expect(
			controller.getPresentation().selected.map((note) => note.getSources()[0]),
		).toEqual([m.d4, m.f3, m.g4, m.a4, m.b4]);
		expect(m.editor.getSelection()).toEqual([]);

		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 34, 164));
		expect(m.editor.getSelection()).toEqual([m.d4, m.f3, m.g4, m.a4, m.b4]);
		expect(controller.getPresentation().marquee).toBeUndefined();
		expect(m.editor.getActiveVoice()).toEqual(initialVoice);
		expect(voiceChanges).toEqual([]);

		// Backward drag from m2 beat 0 (B4, x=34, y=164) back to m0 beat 1 (D4, x=94, y=44).
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 34, 164));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 94, 44));
		expect(controller.getPresentation().marquee).toBeUndefined();
		expect(
			controller.getPresentation().selected.map((note) => note.getSources()[0]),
		).toEqual([m.d4, m.f3, m.g4, m.a4, m.b4]);
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 94, 44));
		expect(m.editor.getSelection()).toEqual([m.d4, m.f3, m.g4, m.a4, m.b4]);
		expect(m.editor.getActiveVoice()).toEqual(initialVoice);
		expect(voiceChanges).toEqual([]);
	});

	it('handles single-slot drag without switching active voice even when another voice sits at the slot end', () => {
		const m = multiSystemFixture();
		const { host, controller } = m.create({
			dragSelection: 'musical-range',
		});
		const initialVoice = m.editor.getActiveVoice();
		expect(initialVoice?.voice).toBe('1');

		// Drag horizontally past DRAG_THRESHOLD while remaining closest to m0 beat 0 (x=34).
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 34, 44));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 42, 44));
		expect(controller.getPresentation().marquee).toBeUndefined();
		expect(
			controller.getPresentation().selected.map((note) => note.getSources()[0]),
		).toEqual([m.c4, m.e3]);

		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 42, 44));
		expect(m.editor.getSelection()).toEqual([m.c4, m.e3]);
		expect(m.editor.getActiveVoice()).toEqual(initialVoice);
	});

	it('supports additive musical-range drag and scopes to active voice when inactive voices are dimmed', () => {
		const m = multiSystemFixture();
		const { host, controller } = m.create({
			dragSelection: 'musical-range',
		});
		m.editor.select(m.e5);

		host.dom.dispatchEvent(
			new FakePointerEvent('pointerdown', 34, 44, { ctrlKey: true }),
		);
		host.dom.dispatchEvent(
			new FakePointerEvent('pointermove', 94, 44, { ctrlKey: true }),
		);
		expect(controller.getPresentation().marquee).toBeUndefined();
		expect(
			controller.getPresentation().selected.map((note) => note.getSources()[0]),
		).toEqual([m.e5, m.c4, m.e3, m.d4, m.f3]);
		host.dom.dispatchEvent(
			new FakePointerEvent('pointerup', 94, 44, { ctrlKey: true }),
		);
		expect(m.editor.getSelection()).toEqual([m.e5, m.c4, m.e3, m.d4, m.f3]);

		controller.setDimInactiveVoices(true);
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 34, 44));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 94, 44));
		expect(
			controller.getPresentation().selected.map((note) => note.getSources()[0]),
		).toEqual([m.c4, m.d4]);
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 94, 44));
		expect(m.editor.getSelection()).toEqual([m.c4, m.d4]);
	});

	it('scopes musical-range drag selection to the active voice when score voice focus is set externally', () => {
		const m = multiSystemFixture();
		const { host, score, controller } = m.create({
			dragSelection: 'musical-range',
			dimInactiveVoices: false,
		});
		m.editor.select(m.c4);
		score.setVoiceFocus({ partId: m.c4.part.id, voiceId: '1' });

		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 34, 44));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 94, 44));
		expect(
			controller.getPresentation().selected.map((note) => note.getSources()[0]),
		).toEqual([m.c4, m.d4]);
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 94, 44));
		expect(m.editor.getSelection()).toEqual([m.c4, m.d4]);

		// Clearing external voice focus restores cross-voice musical-range drag selection.
		score.setVoiceFocus(null);
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 34, 44));
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 94, 44));
		expect(
			controller.getPresentation().selected.map((note) => note.getSources()[0]),
		).toEqual([m.c4, m.e3, m.d4, m.f3]);
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 94, 44));
		expect(m.editor.getSelection()).toEqual([m.c4, m.e3, m.d4, m.f3]);
	});

	it('exposes grabbed immediately on pointerdown, updates grab/grabbing cursors, and clears on release, cancel, or range takeover while keeping vertical drag', () => {
		const m = multiSystemFixture();
		const commits: VerticalDrag[] = [];
		const { host, controller, score } = m.create({
			dragSelection: 'musical-range',
			verticalDrag: true,
		});
		controller.events.on('verticaldragcommit', (drag) => commits.push(drag));
		const c4Note = required(
			score.getElements().noteLookup.get(m.c4),
			'c4 note element',
		);

		// Hover over a draggable note sets grab cursor.
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 34, 44));
		expect(host.dom.style.cursor).toBe('grab');
		expect(controller.getPresentation().grabbed).toBeUndefined();

		// Immediate grabbed state and grabbing cursor on pointerdown, cleared on pointerup.
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 34, 44));
		expect(controller.getPresentation().grabbed).toBe(c4Note);
		expect(host.dom.style.cursor).toBe('grabbing');
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 34, 44));
		expect(controller.getPresentation().grabbed).toBeUndefined();
		expect(host.dom.style.cursor).toBe('');

		// Cleared on pointercancel.
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 34, 44));
		expect(controller.getPresentation().grabbed).toBe(c4Note);
		expect(host.dom.style.cursor).toBe('grabbing');
		host.dom.dispatchEvent(new FakePointerEvent('pointercancel', 34, 44));
		expect(controller.getPresentation().grabbed).toBeUndefined();
		expect(host.dom.style.cursor).toBe('');

		// Cleared on Escape.
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 34, 44));
		expect(controller.getPresentation().grabbed).toBe(c4Note);
		host.dom.dispatchEvent(new FakeKeyEvent('Escape'));
		expect(controller.getPresentation().grabbed).toBeUndefined();
		expect(host.dom.style.cursor).toBe('');

		// Cleared once musical-range drag takes over on horizontal movement.
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 34, 44));
		expect(controller.getPresentation().grabbed).toBe(c4Note);
		expect(host.dom.style.cursor).toBe('grabbing');
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 94, 44));
		expect(controller.getPresentation().grabbed).toBeUndefined();
		expect(controller.getPresentation().marquee).toBeUndefined();
		expect(host.dom.style.cursor).toBe('');
		expect(
			controller.getPresentation().selected.map((note) => note.getSources()[0]),
		).toEqual([m.c4, m.e3, m.d4, m.f3]);
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 94, 44));
		expect(commits).toEqual([]);

		// Vertical drag on a grabbed note still pitches and commits cleanly.
		host.dom.dispatchEvent(new FakePointerEvent('pointerdown', 34, 44));
		expect(controller.getPresentation().grabbed).toBe(c4Note);
		host.dom.dispatchEvent(new FakePointerEvent('pointermove', 35, 34));
		expect(controller.getPresentation().verticalDrag?.y).toBe(30);
		expect(controller.getPresentation().grabbed).toBe(c4Note);
		expect(host.dom.style.cursor).toBe('grabbing');
		host.dom.dispatchEvent(new FakePointerEvent('pointerup', 35, 34));
		expect(controller.getPresentation().verticalDrag).toBeUndefined();
		expect(controller.getPresentation().grabbed).toBeUndefined();
		expect(host.dom.style.cursor).toBe('');
		expect(commits).toEqual([
			{
				kind: 'note',
				source: m.c4,
				staffSteps: 2,
				pitch: { step: 'E', octave: 4 },
			},
		]);
	});
});

function multiSystemFixture() {
	const document = MDocument.empty();
	const part = document.score.addPart();
	const m0 = part.addMeasure();
	const m0v1 = m0.getOrCreateVoice('1');
	const c4 = m0v1.addNote({ step: 'C', octave: 4, type: 'quarter' });
	const d4 = m0v1.addNote({ step: 'D', octave: 4, type: 'quarter' });
	const m0v2 = m0.getOrCreateVoice('2');
	const e3 = m0v2.addNote({ step: 'E', octave: 3, type: 'quarter' });
	const f3 = m0v2.addNote({ step: 'F', octave: 3, type: 'quarter' });

	const m1 = part.addMeasure();
	const m1v1 = m1.getOrCreateVoice('1');
	const g4 = m1v1.addNote({ step: 'G', octave: 4, type: 'quarter' });
	const a4 = m1v1.addNote({ step: 'A', octave: 4, type: 'quarter' });

	const m2 = part.addMeasure();
	const m2v1 = m2.getOrCreateVoice('1');
	const b4 = m2v1.addNote({ step: 'B', octave: 4, type: 'quarter' });
	const c5 = m2v1.addNote({ step: 'C', octave: 5, type: 'quarter' });

	const m3 = part.addMeasure();
	const m3v1 = m3.getOrCreateVoice('1');
	const d5 = m3v1.addNote({ step: 'D', octave: 5, type: 'quarter' });
	const e5 = m3v1.addNote({ step: 'E', octave: 5, type: 'quarter' });

	const editor = new EditingSession(document);
	const sequence = new Sequence(
		[],
		new TempoMap([]),
		0,
		1,
		new Map(),
		new Map(),
		new Map(),
	);
	const create = (opts: EditingControllerOptions = {}) => {
		const host = new FakeHost();
		const decorations = new FakeDecorations();
		const factory = new ElementFactory();
		const index = factory.build(
			factory.model(
				{
					bounds: new Rect(0, 0, 400, 220),
					measures: [
						{
							rect: new Rect(0, 0, 200, 100),
							index: 0,
							number: '1',
							systemIndex: 0,
							staves: [
								{
									part: part.id,
									staff: 1,
									lines: [40, 50, 60, 70, 80],
									left: 0,
									right: 200,
									noteStartX: 20,
									keyAccidentals: [],
								},
							],
							barlines: [],
						},
						{
							rect: new Rect(200, 0, 200, 100),
							index: 1,
							number: '2',
							systemIndex: 0,
							staves: [
								{
									part: part.id,
									staff: 1,
									lines: [40, 50, 60, 70, 80],
									left: 200,
									right: 400,
									noteStartX: 220,
									keyAccidentals: [],
								},
							],
							barlines: [],
						},
						{
							rect: new Rect(0, 120, 200, 100),
							index: 2,
							number: '3',
							systemIndex: 1,
							staves: [
								{
									part: part.id,
									staff: 1,
									lines: [160, 170, 180, 190, 200],
									left: 0,
									right: 200,
									noteStartX: 20,
									keyAccidentals: [],
								},
							],
							barlines: [],
						},
						{
							rect: new Rect(200, 120, 200, 100),
							index: 3,
							number: '4',
							systemIndex: 1,
							staves: [
								{
									part: part.id,
									staff: 1,
									lines: [160, 170, 180, 190, 200],
									left: 200,
									right: 400,
									noteStartX: 220,
									keyAccidentals: [],
								},
							],
							barlines: [],
						},
					],
					notes: [
						{ mnote: c4, x: 30, y: 40, measureIndex: 0 },
						{ mnote: d4, x: 90, y: 40, measureIndex: 0 },
						{ mnote: e3, x: 30, y: 60, measureIndex: 0 },
						{ mnote: f3, x: 90, y: 60, measureIndex: 0 },
						{ mnote: g4, x: 230, y: 40, measureIndex: 1 },
						{ mnote: a4, x: 290, y: 40, measureIndex: 1 },
						{ mnote: b4, x: 30, y: 160, measureIndex: 2 },
						{ mnote: c5, x: 90, y: 160, measureIndex: 2 },
						{ mnote: d5, x: 230, y: 160, measureIndex: 3 },
						{ mnote: e5, x: 290, y: 160, measureIndex: 3 },
					].map(({ mnote, x, y, measureIndex }) => ({
						mnote,
						rect: new Rect(x, y, 8, 8),
						ink: new Rect(x, y, 8, 8),
						chord: [mnote],
						measureIndex,
						tab: null,
						glyph: { text: 'q', font: '30px Bravura', x, y },
					})),
					chordDiagrams: [],
				},
				document.score.parts,
			),
			new FakeViewport(),
			decorations,
		);
		const score = new Score(
			host,
			index,
			disposables.noop(),
			sequence,
			host.scroller,
			[],
		);
		const view = new FakeEditingView();
		const controller = score.createEditingController(editor, {
			view,
			...opts,
		});
		return { host, score, view, controller, decorations };
	};
	return { editor, c4, d4, e3, f3, g4, a4, b4, c5, d5, e5, create };
}

async function structural(
	input: string | MDocument,
	opts: EditingControllerOptions = {},
) {
	const { score, document, stage } = await renderedScore(input);
	const source = required(
		typeof input === 'string' ? document : input,
		'document',
	);
	const editor = new EditingSession(source);
	const view = new FakeEditingView();
	const controller = score.createEditingController(editor, {
		view,
		...opts,
	});
	const click = (rect: Rect, shiftKey = false) =>
		stage.dom.dispatchEvent(
			new FakeClickEvent(rect.x + rect.w / 2, rect.y + rect.h / 2, {
				shiftKey,
			}),
		);
	const key = (name: string, shiftKey = false) =>
		stage.dom.dispatchEvent(new FakeKeyEvent(name, { shiftKey }));
	return {
		score,
		document: source,
		stage,
		editor,
		view,
		controller,
		click,
		key,
	};
}

type Fixture = ReturnType<typeof fixture>;

function required<T>(value: T | null | undefined, what: string): T {
	if (value == null) {
		throw new Error(`missing ${what}`);
	}
	return value;
}

function fixture() {
	const document = MDocument.empty();
	const measure = document.score.addPart().addMeasure();
	const voice = measure.getOrCreateVoice('1');
	const first = voice.addNote({ step: 'C', octave: 4, type: 'quarter' });
	const second = voice.addNote({ step: 'D', octave: 4, type: 'quarter' });
	const other = measure
		.getOrCreateVoice('2')
		.addNote({ step: 'E', octave: 3, type: 'quarter' });
	const hidden = voice.addNote({ step: 'F', octave: 4, type: 'quarter' });
	hidden.setAttribute('print-object', 'no');
	const editor = new EditingSession(document);
	const sequence = new Sequence(
		[],
		new TempoMap([]),
		0,
		1,
		new Map(),
		new Map(),
		new Map(),
	);
	const create = (offset = 0, opts: EditingControllerOptions = {}) => {
		const host = new FakeHost();
		const decorations = new FakeDecorations();
		const factory = new ElementFactory();
		const index = factory.build(
			factory.model(
				{
					bounds: new Rect(0, 0, 200, 100),
					measures: [
						{
							rect: new Rect(0, 0, 200, 100),
							index: 0,
							number: '1',
							systemIndex: 0,
							staves: [
								{
									part: measure.part.id,
									staff: 1,
									lines: [40, 50, 60, 70, 80],
									left: 0,
									right: 200,
									noteStartX: 10,
									keyAccidentals: [],
								},
							],
							barlines: [],
						},
					],
					notes: [first, second, other].map((mnote, i) => ({
						mnote,
						rect: new Rect(20 + i * 30 + offset, 40, 8, 8),
						ink: new Rect(20 + i * 30 + offset, 40, 8, 8),
						chord: [mnote],
						measureIndex: 0,
						tab: i === 2 ? { string: 2, fret: 3 } : null,
						glyph: {
							text: i === 2 ? '3' : 'q',
							font: '30px Bravura',
							x: 20 + i * 30 + offset,
							y: 40,
						},
					})),
					chordDiagrams: [],
				},
				document.score.parts,
			),
			new FakeViewport(),
			decorations,
		);
		const score = new Score(
			host,
			index,
			disposables.noop(),
			sequence,
			host.scroller,
			[],
		);
		const view = new FakeEditingView();
		const controller = score.createEditingController(editor, {
			view,
			...opts,
		});
		return { host, score, view, controller, decorations };
	};
	return { editor, first, second, other, hidden, create };
}
