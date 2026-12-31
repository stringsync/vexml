import { describe, expect, it } from 'bun:test';
import type { Clef, Key, Time } from '@stringsync/mdom';
import { Appearance } from './appearance';
import { SignatureTranslator } from './signature-translator';

describe('SignatureTranslator', () => {
	const translator = new SignatureTranslator();

	const key = (overrides: Partial<Key> = {}) =>
		({
			mode: null,
			rootNote: null,
			alterations: [],
			child: () => null,
			...overrides,
		}) as unknown as Key;

	const clef = (
		sign: string,
		line: number,
		attributes: Record<string, string> = {},
		octaveChange = 0,
	) =>
		({
			sign,
			line,
			octaveChange,
			getAttribute: (name: string) => attributes[name] ?? null,
		}) as unknown as Clef;

	const time = (overrides: Partial<Time> = {}) =>
		({
			symbol: null,
			beats: null,
			beatType: null,
			child: () => null,
			getAttribute: () => null,
			interchangeable: null,
			...overrides,
		}) as unknown as Time;

	const node = (text: string | null, attributes: Record<string, string> = {}) =>
		({
			text,
			getAttribute: (name: string) => attributes[name] ?? null,
			child: () => null,
		}) as unknown;

	it('keys a major signature by its bare tonic', () => {
		expect(
			translator.vexflowKeySpec(key({ mode: 'major', rootNote: 'Eb' })),
		).toBe('Eb');
	});

	it('suffixes a minor signature with m', () => {
		expect(
			translator.vexflowKeySpec(key({ mode: 'minor', rootNote: 'G#' })),
		).toBe('G#m');
	});

	it('derives the vexflow spec from fifths for modal keys with modal tonics', () => {
		expect(
			translator.vexflowKeySpec(
				key({ fifths: 2, mode: 'dorian', rootNote: 'E' }),
			),
		).toBe('D');
		expect(
			translator.vexflowKeySpec(
				key({ fifths: 0, mode: 'dorian', rootNote: 'D' }),
			),
		).toBe('C');
		expect(
			translator.vexflowKeySpec(
				key({ fifths: 7, mode: 'dorian', rootNote: 'D#' }),
			),
		).toBe('C#');
		expect(
			translator.vexflowKeySpec(
				key({ fifths: -7, mode: 'locrian', rootNote: 'Bb' }),
			),
		).toBe('Cb');
	});

	it('keys a theoretical signature past seven by its count, and none past fourteen', () => {
		expect(translator.vexflowKeySpec(key({ fifths: -8 }))).toBe('flats_8');
		expect(translator.vexflowKeySpec(key({ mode: 'minor', fifths: 11 }))).toBe(
			'sharps_11',
		);
		expect(translator.vexflowKeySpec(key({ fifths: 15 }))).toBeNull();
		expect(translator.vexflowKeySpec(null)).toBeNull();
	});

	it('doubles the first steps of the order in a theoretical key', () => {
		expect([...translator.keyAlters(key({ fifths: -9 }))]).toEqual([
			['B', -2],
			['E', -2],
			['A', -1],
			['D', -1],
			['G', -1],
			['C', -1],
			['F', -1],
		]);
		expect(translator.keyAlters(key({ fifths: 11 })).get('D')).toBe(2);
		expect(translator.keyAlters(key({ fifths: 11 })).get('A')).toBe(1);
	});

	it('spells the common and cut symbols as C and C|', () => {
		expect(translator.timeSignatureSpec(time({ symbol: 'common' }))).toBe('C');
		expect(translator.timeSignatureSpec(time({ symbol: 'cut' }))).toBe('C|');
	});

	it('prints a single-number meter as its beat count alone', () => {
		expect(
			translator.timeSignatureSpec(
				time({ symbol: 'single-number', beats: '3' }),
			),
		).toBe('3');
	});

	it('joins beats and beat type into a fraction spec', () => {
		expect(
			translator.timeSignatureSpec(time({ beats: '6', beatType: '8' })),
		).toBe('6/8');
	});

	it('has no spec for a missing or empty time', () => {
		expect(translator.timeSignatureSpec(null)).toBeNull();
		expect(translator.timeSignatureSpec(time())).toBeNull();
		expect(translator.timeSignatureSpec(time({ beats: '6' }))).toBeNull();
	});

	it('keys a symbol by the meter it stands for, so C over 2/2 and 4/4 differ', () => {
		const cutMeter = time({ symbol: 'common', beats: '2', beatType: '2' });
		const commonMeter = time({ symbol: 'common', beats: '4', beatType: '4' });
		expect(translator.timeSignatureKey(cutMeter)).not.toBe(
			translator.timeSignatureKey(commonMeter),
		);
		expect(translator.timeSignatureKey(commonMeter)).toBe(
			translator.timeSignatureKey(
				time({ symbol: 'common', beats: '4', beatType: '4' }),
			),
		);
		expect(
			translator.timeSignatureKey(time({ beats: '6', beatType: '8' })),
		).toBe('6/8');
		expect(translator.timeSignatureKey(null)).toBeNull();
	});

	it('has no custom accidentals for a traditional fifths key', () => {
		expect(
			translator.customKeyAccidentals(key({ rootNote: 'D' }), 'treble'),
		).toEqual([]);
	});

	it('places a pinned custom accidental at its named octave', () => {
		// F5 sits on the treble top line (signature line 0, the traditional F# spot).
		expect(
			translator.customKeyAccidentals(
				key({
					alterations: [{ step: 'F', alter: 1, accidental: null, octave: 5 }],
				}),
				'treble',
			),
		).toEqual([{ type: '#', line: 0, step: 'F', alter: 1 }]);
	});

	it('floats an unpinned accidental to the highest on-stave position', () => {
		// The traditional spots fall out of the rule: treble F# on the top line,
		// treble Bb on the middle line.
		expect(
			translator.customKeyAccidentals(
				key({
					alterations: [
						{ step: 'F', alter: 1, accidental: null, octave: null },
						{ step: 'B', alter: -1, accidental: null, octave: null },
					],
				}),
				'treble',
			),
		).toEqual([
			{ type: '#', line: 0, step: 'F', alter: 1 },
			{ type: 'b', line: 2, step: 'B', alter: -1 },
		]);
	});

	it('reads the line against the clef it will print on', () => {
		// Bass F# engraves on the fourth line (F3), one line under the treble spot.
		expect(
			translator.customKeyAccidentals(
				key({
					alterations: [
						{ step: 'F', alter: 1, accidental: null, octave: null },
					],
				}),
				'bass',
			),
		).toEqual([{ type: '#', line: 1, step: 'F', alter: 1 }]);
	});

	it('lets a named key-accidental outrank the alter fallback', () => {
		expect(
			translator.customKeyAccidentals(
				key({
					alterations: [
						{ step: 'B', alter: -1, accidental: 'quarter-flat', octave: null },
					],
				}),
				'treble',
			),
		).toEqual([{ type: 'd', line: 2, step: 'B', alter: -1 }]);
	});

	it('spells alter semitones through the fallback table', () => {
		const lines = translator.customKeyAccidentals(
			key({
				alterations: [
					{ step: 'B', alter: -2, accidental: null, octave: null },
					{ step: 'B', alter: 0, accidental: null, octave: null },
					{ step: 'B', alter: 2, accidental: null, octave: null },
				],
			}),
			'treble',
		);
		expect(lines.map((a) => a.type)).toEqual(['bb', 'n', '##']);
	});

	it('spells quarter-tone alters without a named key-accidental', () => {
		const lines = translator.customKeyAccidentals(
			key({
				alterations: [
					{ step: 'B', alter: -1.5, accidental: null, octave: null },
					{ step: 'B', alter: -0.5, accidental: null, octave: null },
					{ step: 'B', alter: 0.5, accidental: null, octave: null },
					{ step: 'B', alter: 1.5, accidental: null, octave: null },
				],
			}),
			'treble',
		);
		expect(lines.map((a) => a.type)).toEqual(['db', 'd', '+', '++']);
	});

	it('drops an alteration it cannot spell', () => {
		// An alter off the quarter-tone grid with no named accidental has no glyph to print.
		expect(
			translator.customKeyAccidentals(
				key({
					alterations: [
						{ step: 'B', alter: 0.25, accidental: null, octave: null },
					],
				}),
				'treble',
			),
		).toEqual([]);
	});

	it('leaves a plain meter to vexflow', () => {
		expect(
			translator.extendedTimeSpec(time({ beats: '3', beatType: '4' })),
		).toBeNull();
	});

	it('prints the beat-type as a note for symbol=note', () => {
		expect(
			translator.extendedTimeSpec(
				time({ symbol: 'note', beats: '3', beatType: '4' }),
			),
		).toEqual({
			separator: null,
			faces: [{ beats: '3', beatType: '4', note: 'note' }],
			interchange: null,
		});
	});

	it('reads a dotted-note compound meter as its dotted beat', () => {
		expect(
			translator.extendedTimeSpec(
				time({ symbol: 'dotted-note', beats: '6', beatType: '8' }),
			)?.faces,
		).toEqual([{ beats: '2', beatType: '4', note: 'dotted-note' }]);
	});

	it('falls back to the plain note when the beats do not group in threes', () => {
		expect(
			translator.extendedTimeSpec(
				time({ symbol: 'dotted-note', beats: '4', beatType: '4' }),
			)?.faces,
		).toEqual([{ beats: '4', beatType: '4', note: 'note' }]);
	});

	it('keeps every beats/beat-type pair of a composite meter', () => {
		expect(
			translator.extendedTimeSpec(
				time({
					beats: '2',
					beatType: '4',
					components: [
						{ beats: '2', beatType: '4' },
						{ beats: '3', beatType: '8' },
					],
				} as Partial<Time>),
			)?.faces,
		).toEqual([
			{ beats: '2', beatType: '4', note: null },
			{ beats: '3', beatType: '8', note: null },
		]);
	});

	it('reads an interchangeable meter and its relation', () => {
		expect(
			translator.extendedTimeSpec(
				time({
					beats: '3',
					beatType: '4',
					interchangeable: {
						components: [{ beats: '6', beatType: '8' }],
						relation: 'equals',
						symbol: null,
						separator: null,
					},
				}),
			),
		).toEqual({
			separator: null,
			faces: [{ beats: '3', beatType: '4', note: null }],
			interchange: {
				relation: 'equals',
				faces: [{ beats: '6', beatType: '8', note: null }],
			},
		});
	});

	// 11i-TimeSignatures-Alternate.musicxml m. 3: 4/4 = 7/8+1/8.
	it('reads every fraction of a compound interchangeable meter', () => {
		expect(
			translator.extendedTimeSpec(
				time({
					beats: '4',
					beatType: '4',
					interchangeable: {
						components: [
							{ beats: '7', beatType: '8' },
							{ beats: '1', beatType: '8' },
						],
						relation: 'equals',
						symbol: null,
						separator: null,
					},
				}),
			)?.interchange?.faces,
		).toEqual([
			{ beats: '7', beatType: '8', note: null },
			{ beats: '1', beatType: '8', note: null },
		]);
	});

	it('sets the numbers by a time separator', () => {
		expect(
			translator.extendedTimeSpec(
				time({
					beats: '3',
					beatType: '4',
					getAttribute: (name: string) =>
						name === 'separator' ? 'diagonal' : null,
				} as Partial<Time>),
			),
		).toEqual({
			separator: 'diagonal',
			faces: [{ beats: '3', beatType: '4', note: null }],
			interchange: null,
		});
	});

	it('leaves a none separator to the plain spec', () => {
		expect(
			translator.extendedTimeSpec(
				time({
					beats: '3',
					beatType: '4',
					getAttribute: (name: string) =>
						name === 'separator' ? 'none' : null,
				} as Partial<Time>),
			),
		).toBeNull();
	});

	it('cancels the key being replaced when changing to an open key with no cancel', () => {
		expect(
			translator.keyCancel(
				key({ rootNote: 'C', fifths: 0 }),
				key({ mode: 'major', rootNote: 'D', fifths: 2 }),
			),
		).toEqual({ spec: 'D', location: 'left' });
	});

	it('omits implicit cancellation when changing to a key with accidentals', () => {
		expect(
			translator.keyCancel(
				key({ rootNote: 'G', fifths: 1 }),
				key({ mode: 'major', rootNote: 'A', fifths: 3 }),
			),
		).toBeNull();
	});

	it('keeps implicit cancellation for a cautionary key at a system end', () => {
		expect(
			translator.keyCancel(
				key({ rootNote: 'D', fifths: 2 }),
				key({ mode: 'major', rootNote: 'Eb', fifths: -3 }),
				true,
			),
		).toEqual({ spec: 'Eb', location: 'left' });
	});

	it('cancels the key a cancel names, where it says', () => {
		const cancel = node('-3', { location: 'right' });
		expect(
			translator.keyCancel(
				key({
					rootNote: 'F',
					fifths: -1,
					child: (tag: string) => (tag === 'cancel' ? cancel : null),
				} as Partial<Key>),
				key({ rootNote: 'D', fifths: 2 }),
			),
		).toEqual({ spec: 'Eb', location: 'right' });
	});

	it('cancels a theoretical key by its count', () => {
		expect(
			translator.keyCancel(
				key({ rootNote: 'C', fifths: 0 }),
				key({ fifths: 11 }),
			),
		).toEqual({ spec: 'sharps_11', location: 'left' });
		const cancel = node('-10');
		expect(
			translator.keyCancel(
				key({
					rootNote: 'G',
					fifths: 1,
					child: (tag: string) => (tag === 'cancel' ? cancel : null),
				} as Partial<Key>),
				key({ fifths: -10 }),
			),
		).toEqual({ spec: 'flats_10', location: 'left' });
	});

	it('draws a clef on the staff line its <line> names', () => {
		expect(translator.vexflowClef('G', 2)).toBe('treble');
		expect(translator.vexflowClef('G', 1)).toBe('french');
		expect(translator.vexflowClef('F', 4)).toBe('bass');
		expect(translator.vexflowClef('F', 3)).toBe('baritone-f');
		expect(translator.vexflowClef('F', 5)).toBe('subbass');
		expect(translator.vexflowClef('C', 1)).toBe('soprano');
		expect(translator.vexflowClef('C', 2)).toBe('mezzo-soprano');
		expect(translator.vexflowClef('C', 3)).toBe('alto');
		expect(translator.vexflowClef('C', 4)).toBe('tenor');
		expect(translator.vexflowClef('C', 5)).toBe('baritone-c');
	});

	it('takes the sign default for a missing or unknown line', () => {
		expect(translator.vexflowClef('F', null)).toBe('bass');
		expect(translator.vexflowClef('C', null)).toBe('alto');
		expect(translator.vexflowClef('G', 9)).toBe('treble');
	});

	it('ignores the line of an additional clef', () => {
		expect(translator.clefName(clef('C', 4))).toBe('tenor');
		expect(translator.clefName(clef('C', 4, { additional: 'yes' }))).toBe(
			'alto',
		);
	});

	it('sizes a clef by its size attribute, else by whether it is a change', () => {
		expect(translator.clefSize(clef('G', 2), false)).toEqual({
			size: 'default',
			scale: 1,
		});
		expect(translator.clefSize(clef('G', 2), true)).toEqual({
			size: 'small',
			scale: 1,
		});
		expect(translator.clefSize(clef('G', 2, { size: 'cue' }), false)).toEqual({
			size: 'small',
			scale: 1,
		});
		expect(translator.clefSize(clef('G', 2, { size: 'full' }), true)).toEqual({
			size: 'default',
			scale: 1,
		});
		expect(translator.clefSize(clef('G', 2, { size: 'large' }), false)).toEqual(
			{
				size: 'default',
				scale: 1.2,
			},
		);
	});

	const glyphs = new SignatureTranslator();
	glyphs.useAppearance(
		new Appearance(
			new Map(),
			new Map(),
			new Map([
				['c-clef', 'cClefSquare'],
				['f-clef', 'fClefReversed'],
				['g-clef-ottava-bassa', 'gClef8vbOld'],
			]),
		),
	);

	it('swaps the glyph of every clef drawn with the one its type names', () => {
		expect(glyphs.clefGlyph('alto', undefined)).toBe('\uE060');
		expect(glyphs.clefGlyph('tenor', undefined)).toBe('\uE060');
		expect(glyphs.clefGlyph('bass', undefined)).toBe('\uE076');
		expect(glyphs.clefGlyph('treble', '8vb')).toBe('\uE055');
	});

	it('keeps the clefs no glyph type names', () => {
		expect(glyphs.clefGlyph('treble', undefined)).toBeNull();
		expect(glyphs.clefGlyph('bass', '8vb')).toBeNull();
		expect(glyphs.clefGlyph('percussion', undefined)).toBeNull();
		expect(translator.clefGlyph('alto', undefined)).toBeNull();
	});

	it('maps one- and two-octave clef changes to 8va/8vb and 15ma/15mb annotations', () => {
		expect(translator.vexflowClefAnnotation(1)).toBe('8va');
		expect(translator.vexflowClefAnnotation(-1)).toBe('8vb');
		expect(translator.vexflowClefAnnotation(2)).toBe('15ma');
		expect(translator.vexflowClefAnnotation(-2)).toBe('15mb');
		expect(translator.vexflowClefAnnotation(0)).toBeUndefined();
		expect(translator.vexflowClefAnnotation(null)).toBeUndefined();
		expect(translator.vexflowClefAnnotation(3)).toBeUndefined();
		expect(translator.vexflowClefSpec(clef('G', 2, {}, 2))).toBe('treble|15ma');
		expect(translator.vexflowClefSpec(clef('F', 4, {}, -2))).toBe('bass|15mb');
	});

	it('treats a none clef as no change and the clef after one as a change', () => {
		const none = clef('none', 0);
		expect(translator.isClefChange(none, clef('G', 2))).toBe(false);
		expect(translator.isClefChange(clef('G', 2), none)).toBe(true);
		expect(translator.isClefChange(clef('G', 2), clef('G', 2))).toBe(false);
		expect(translator.isClefChange(clef('F', 4), clef('G', 2))).toBe(true);
	});
});
