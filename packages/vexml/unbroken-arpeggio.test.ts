import { describe, expect, it } from 'bun:test';
import {
	Accidental,
	Formatter,
	Stave,
	StaveNote,
	Stroke,
	Voice,
} from 'vexflow/core';
import {
	type ArpeggioJoinScope,
	joinArpeggios,
	UnbrokenArpeggio,
} from './unbroken-arpeggio';

describe('joinArpeggios and UnbrokenArpeggio x clearance', () => {
	it('joins same-staff unnumbered voices into one stroke clear of lower-voice accidentals and displaced heads', () => {
		const stave = new Stave(0, 0, 300);
		const topStroke = makeStroke();
		const bottomStroke = makeStroke();
		const topNote = makeVoiceNote(stave, ['g/5'], topStroke, {
			stemDirection: 1,
		});
		const bottomNote = makeVoiceNote(stave, ['f/4', 'f#/4'], bottomStroke, {
			stemDirection: -1,
			accidentals: [
				{ index: 0, type: 'n' },
				{ index: 1, type: '#' },
			],
		});
		bottomNote.setLeftDisplacedHeadPx(12);

		joinArpeggios([
			{ beat: 0, staff: 1, stroke: topStroke, staveNote: topNote },
			{ beat: 0, staff: 1, stroke: bottomStroke, staveNote: bottomNote },
		]);

		const v1 = new Voice({ numBeats: 2, beatValue: 4 }).addTickables([topNote]);
		const v2 = new Voice({ numBeats: 2, beatValue: 4 }).addTickables([
			bottomNote,
		]);
		new Formatter().joinVoices([v1, v2]).format([v1, v2], 200);

		expect(topStroke.isDrawing).toBe(true);
		expect(bottomStroke.isDrawing).toBe(false);
		expect(bottomNote.getLeftDisplacedHeadPx()).toBeGreaterThan(0);
		const topOwnX =
			topNote.getModifierStartXY(
				topStroke.getPosition(),
				topStroke.checkIndex(),
			).x +
			topStroke.getXShift() -
			5;
		const bottomOwnX =
			bottomNote.getModifierStartXY(
				bottomStroke.getPosition(),
				bottomStroke.checkIndex(),
			).x +
			bottomStroke.getXShift() -
			5;
		expect(bottomOwnX).toBeLessThan(topOwnX);
		expect(topStroke.joinedX(topNote)).toBe(bottomOwnX);
	});

	it('keeps plain unnumbered cross-staff arpeggios separate while joining cross-staff explicit/unbroken ones clear of lower-staff accidentals', () => {
		const upper = new Stave(0, 0, 300);
		const lower = new Stave(0, 100, 300);

		const plainUpper = makeStroke(
			Stroke.Type.ARPEGGIO_DIRECTIONLESS,
			1,
			'same-staff',
		);
		const plainLower = makeStroke(
			Stroke.Type.ARPEGGIO_DIRECTIONLESS,
			1,
			'same-staff',
		);
		const plainUpperNote = makeVoiceNote(upper, ['c/5', 'e/5'], plainUpper);
		const plainLowerNote = makeVoiceNote(lower, ['c/3', 'g/3'], plainLower);
		joinArpeggios([
			{ beat: 0, staff: 1, stroke: plainUpper, staveNote: plainUpperNote },
			{ beat: 0, staff: 2, stroke: plainLower, staveNote: plainLowerNote },
		]);
		expect(plainUpper.isDrawing).toBe(true);
		expect(plainLower.isDrawing).toBe(true);

		const crossUpper = makeStroke(
			Stroke.Type.ARPEGGIO_DIRECTIONLESS,
			1,
			'cross-staff',
		);
		const crossLower = makeStroke(
			Stroke.Type.ARPEGGIO_DIRECTIONLESS,
			1,
			'cross-staff',
		);
		const crossUpperNote = makeVoiceNote(upper, ['c/5', 'e/5'], crossUpper);
		const crossLowerNote = makeVoiceNote(lower, ['f#/3', 'a/3'], crossLower, {
			accidentals: [{ index: 0, type: '#' }],
		});
		joinArpeggios([
			{ beat: 0, staff: 1, stroke: crossUpper, staveNote: crossUpperNote },
			{ beat: 0, staff: 2, stroke: crossLower, staveNote: crossLowerNote },
		]);

		const vu = new Voice({ numBeats: 2, beatValue: 4 }).addTickables([
			crossUpperNote,
		]);
		const vl = new Voice({ numBeats: 2, beatValue: 4 }).addTickables([
			crossLowerNote,
		]);
		new Formatter().joinVoices([vu]).joinVoices([vl]).format([vu, vl], 200);

		expect(crossUpper.isDrawing).toBe(true);
		expect(crossLower.isDrawing).toBe(false);
		expect(crossUpper.joinedX(crossUpperNote)).toBeLessThan(
			crossUpperNote.getModifierStartXY(
				crossUpper.getPosition(),
				crossUpper.checkIndex(),
			).x +
				crossUpper.getXShift() -
				5,
		);
		expect(crossUpper.joinedX(crossUpperNote)).toBe(
			crossLower.joinedX(crossLowerNote),
		);
	});

	it('keeps unbroken="no", differing explicit numbers, and opposing directions separate', () => {
		const stave = new Stave(0, 0, 300);

		const optA = makeStroke(Stroke.Type.ARPEGGIO_DIRECTIONLESS, 1, 'none');
		const optB = makeStroke(Stroke.Type.ARPEGGIO_DIRECTIONLESS, 1, 'none');
		joinArpeggios([
			{
				beat: 0,
				staff: 1,
				stroke: optA,
				staveNote: makeVoiceNote(stave, ['c/5'], optA),
			},
			{
				beat: 0,
				staff: 1,
				stroke: optB,
				staveNote: makeVoiceNote(stave, ['e/4'], optB),
			},
		]);
		expect(optA.isDrawing).toBe(true);
		expect(optB.isDrawing).toBe(true);

		const num1 = makeStroke(
			Stroke.Type.ARPEGGIO_DIRECTIONLESS,
			1,
			'cross-staff',
		);
		const num2 = makeStroke(
			Stroke.Type.ARPEGGIO_DIRECTIONLESS,
			2,
			'cross-staff',
		);
		joinArpeggios([
			{
				beat: 0,
				staff: 1,
				stroke: num1,
				staveNote: makeVoiceNote(stave, ['c/5'], num1),
			},
			{
				beat: 0,
				staff: 1,
				stroke: num2,
				staveNote: makeVoiceNote(stave, ['e/4'], num2),
			},
		]);
		expect(num1.isDrawing).toBe(true);
		expect(num2.isDrawing).toBe(true);

		const up = makeStroke(Stroke.Type.ROLL_DOWN, 1, 'same-staff');
		const down = makeStroke(Stroke.Type.ROLL_UP, 1, 'same-staff');
		joinArpeggios([
			{
				beat: 0,
				staff: 1,
				stroke: up,
				staveNote: makeVoiceNote(stave, ['c/5'], up),
			},
			{
				beat: 0,
				staff: 1,
				stroke: down,
				staveNote: makeVoiceNote(stave, ['e/4'], down),
			},
		]);
		expect(up.isDrawing).toBe(true);
		expect(down.isDrawing).toBe(true);
	});

	it('joins matching directions and propagates a single directed voice onto an undirected top voice', () => {
		const stave = new Stave(0, 0, 300);

		const topPlain = makeStroke(
			Stroke.Type.ARPEGGIO_DIRECTIONLESS,
			1,
			'same-staff',
		);
		const bottomUp = makeStroke(Stroke.Type.ROLL_DOWN, 1, 'same-staff');
		joinArpeggios([
			{
				beat: 0,
				staff: 1,
				stroke: topPlain,
				staveNote: makeVoiceNote(stave, ['c/5'], topPlain),
			},
			{
				beat: 0,
				staff: 1,
				stroke: bottomUp,
				staveNote: makeVoiceNote(stave, ['e/4'], bottomUp),
			},
		]);
		expect(topPlain.isDrawing).toBe(true);
		expect(bottomUp.isDrawing).toBe(false);
		expect(topPlain.direction).toBe('up');

		const topDown = makeStroke(Stroke.Type.ROLL_UP, 1, 'same-staff');
		const bottomDown = makeStroke(Stroke.Type.ROLL_UP, 1, 'same-staff');
		joinArpeggios([
			{
				beat: 1,
				staff: 1,
				stroke: topDown,
				staveNote: makeVoiceNote(stave, ['c/5'], topDown),
			},
			{
				beat: 1,
				staff: 1,
				stroke: bottomDown,
				staveNote: makeVoiceNote(stave, ['e/4'], bottomDown),
			},
		]);
		expect(topDown.isDrawing).toBe(true);
		expect(bottomDown.isDrawing).toBe(false);
		expect(topDown.direction).toBe('down');
	});
});

interface VoiceNoteOptions {
	stemDirection?: number;
	accidentals?: Array<{ index: number; type: string }>;
}

function makeVoiceNote(
	stave: Stave,
	keys: string[],
	stroke: UnbrokenArpeggio,
	opts: VoiceNoteOptions = {},
): StaveNote {
	const note = new StaveNote({
		keys,
		duration: 'h',
		stemDirection: opts.stemDirection,
	});
	note.setStave(stave);
	for (const { index, type } of opts.accidentals ?? []) {
		const acc = new Accidental(type);
		acc.setWidth(9);
		note.addModifier(acc, index);
	}
	note.addModifier(stroke, 0);
	return note;
}

function makeStroke(
	type = Stroke.Type.ARPEGGIO_DIRECTIONLESS,
	number = 1,
	joinScope: ArpeggioJoinScope = 'same-staff',
): UnbrokenArpeggio {
	return new UnbrokenArpeggio(type, number, joinScope);
}
