import { describe, expect, it } from 'bun:test';
import { Volta } from 'vexflow/core';
import { BarlineTranslator, NO_DECORATION } from './barline-translator';
import { type MeasureRepeat, NO_BARLINE_GEOMETRY } from './score-reader';

describe('BarlineTranslator', () => {
	const translator = new BarlineTranslator();

	// The repeat rows a ScoreReader would have read, canned: decorations only translates
	// them, so nothing here needs a parsed score.
	const decorations = (
		repeats: Partial<MeasureRepeat>[],
		multiRestLeads?: ReadonlyMap<number, number>,
	) =>
		translator.decorations(
			repeats.map((repeat) => ({
				repeatBegin: false,
				repeatEnd: false,
				repeatTimes: null,
				ending: null,
				geometry: NO_BARLINE_GEOMETRY,
				...repeat,
			})),
			multiRestLeads,
		);

	it('maps a plain measure to no decoration', () => {
		expect(decorations([{}])).toEqual([NO_DECORATION]);
	});

	it('carries repeat edges through and labels three or more passes', () => {
		expect(
			decorations([{ repeatBegin: true }, { repeatEnd: true, repeatTimes: 4 }]),
		).toEqual([
			{ ...NO_DECORATION, repeatBegin: true },
			{ ...NO_DECORATION, repeatEnd: true, repeatTimesLabel: '4x' },
		]);
	});

	it('leaves a two-pass repeat to its dots alone', () => {
		expect(decorations([{ repeatEnd: true, repeatTimes: 2 }])).toEqual([
			{ ...NO_DECORATION, repeatEnd: true },
		]);
	});

	it('brackets an ending run as BEGIN, MID, END', () => {
		const [first, mid, last] = decorations([
			{
				ending: {
					number: '1',
					first: true,
					last: false,
					open: false,
					hidden: false,
				},
			},
			{
				ending: {
					number: '1',
					first: false,
					last: false,
					open: false,
					hidden: false,
				},
			},
			{
				ending: {
					number: '1',
					first: false,
					last: true,
					open: false,
					hidden: false,
				},
			},
		]);
		expect(first?.volta?.type).toBe(Volta.type.BEGIN);
		expect(mid?.volta?.type).toBe(Volta.type.MID);
		expect(last?.volta?.type).toBe(Volta.type.END);
	});

	it('closes a one-measure ending with both hooks', () => {
		expect(
			decorations([
				{
					ending: {
						number: '2',
						first: true,
						last: true,
						open: false,
						hidden: false,
					},
				},
			])[0]?.volta?.type,
		).toBe(Volta.type.BEGIN_END);
	});

	it('keeps a discontinued ending hookless on the right', () => {
		expect(
			decorations([
				{
					ending: {
						number: '2',
						first: false,
						last: true,
						open: true,
						hidden: false,
					},
				},
			])[0]?.volta?.type,
		).toBe(Volta.type.MID);
	});

	it('prints an ending number list with dots after each pass', () => {
		expect(
			decorations([
				{
					ending: {
						number: '1,2',
						first: true,
						last: true,
						open: false,
						hidden: false,
					},
				},
			])[0]?.volta?.label,
		).toBe('1. 2.');
	});

	it('omits the dot label when the ending number is empty', () => {
		expect(
			decorations([
				{
					ending: {
						number: '',
						first: true,
						last: true,
						open: false,
						hidden: false,
					},
				},
				{
					ending: {
						number: '  ',
						first: true,
						last: true,
						open: true,
						hidden: false,
					},
				},
			]).map((d) => [d.volta?.type, d.volta?.label]),
		).toEqual([
			[Volta.type.BEGIN_END, ''],
			[Volta.type.BEGIN, ''],
		]);
	});

	it('prints custom ending text verbatim and carries ending system scope', () => {
		const [decoration] = decorations([
			{
				ending: {
					number: '1,2',
					text: '1st & 2nd times',
					system: 'also-top',
					first: true,
					last: true,
					open: false,
					hidden: false,
				},
			},
		]);
		expect(decoration?.volta?.label).toBe('1st & 2nd times');
		expect(decoration?.volta?.system).toBe('also-top');
	});

	it('carries the jogs, label offset and wings through', () => {
		const [decoration] = decorations([
			{
				repeatEnd: true,
				geometry: {
					beginWinged: 'none',
					endWinged: 'curved',
					startJog: 30,
					endJog: 20,
					textX: 8,
				},
				ending: {
					number: '1',
					first: true,
					last: true,
					open: false,
					hidden: false,
				},
			},
		]);
		expect(decoration?.endWinged).toBe('curved');
		expect(decoration?.volta).toEqual({
			type: Volta.type.BEGIN_END,
			label: '1.',
			startJog: 30,
			endJog: 20,
			textX: 8,
		});
	});

	it('inherits closing repeat, wings, and volta end from a multi-rest run final measure', () => {
		const [lead, swallowed, nextLead] = decorations(
			[
				{
					repeatBegin: true,
					ending: {
						number: '1',
						first: true,
						last: false,
						open: false,
						hidden: false,
					},
					geometry: {
						...NO_BARLINE_GEOMETRY,
						beginWinged: 'straight',
						startJog: 25,
						textX: 6,
					},
				},
				{
					repeatEnd: true,
					repeatTimes: 3,
					ending: {
						number: '1',
						first: false,
						last: true,
						open: false,
						hidden: false,
					},
					geometry: {
						...NO_BARLINE_GEOMETRY,
						endWinged: 'curved',
						endJog: 18,
					},
				},
				{
					ending: {
						number: '2',
						first: true,
						last: false,
						open: false,
						hidden: false,
					},
				},
				{
					ending: {
						number: '2',
						first: false,
						last: true,
						open: true,
						hidden: false,
					},
				},
			],
			new Map([
				[0, 2],
				[2, 2],
			]),
		);
		expect(lead).toEqual({
			repeatBegin: true,
			repeatEnd: true,
			repeatTimesLabel: '3x',
			beginWinged: 'straight',
			endWinged: 'curved',
			volta: {
				type: Volta.type.BEGIN_END,
				label: '1.',
				startJog: 25,
				endJog: 18,
				textX: 6,
			},
		});
		// The swallowed final measure keeps its own repeatEnd so the measure after it
		// can still see prevRepeatEnd / suppressBegRepeat.
		expect(swallowed?.repeatEnd).toBe(true);
		// Discontinued 2nd ending stays open on the right.
		expect(nextLead?.volta?.type).toBe(Volta.type.BEGIN);
	});
});
