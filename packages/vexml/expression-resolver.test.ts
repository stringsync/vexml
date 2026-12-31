import { describe, expect, it } from 'bun:test';
import {
	MDOMParser,
	type MDocument,
	type Note as MNote,
} from '@stringsync/mdom';
import { ExpressionResolver } from './expression-resolver';
import {
	DEFAULT_NOTE_EXPRESSION,
	type NoteExpression,
} from './playback-expression';

describe('ExpressionResolver', () => {
	it('returns the shared default expression for plain unmarked notes', () => {
		const doc = parse(measure(1, noteXml('C') + noteXml('D')));
		const resolved = exprs(doc);

		expect(at(resolved, 0)).toBe(DEFAULT_NOTE_EXPRESSION);
		expect(at(resolved, 1)).toBe(DEFAULT_NOTE_EXPRESSION);
	});

	describe('bends', () => {
		it('builds pitch curves for simple bend, pre-bend, bend-release, and whammy bar', () => {
			const doc = parse(
				measure(
					1,
					noteXml('G', 4, {
						notations:
							'<technical><bend><bend-alter>2</bend-alter></bend></technical>',
					}) +
						noteXml('A', 4, {
							notations:
								'<technical><bend><bend-alter>1</bend-alter><pre-bend/></bend></technical>',
						}) +
						noteXml('B', 4, {
							notations:
								'<technical><bend><bend-alter>2</bend-alter></bend><bend><bend-alter>-2</bend-alter><release/></bend></technical>',
						}) +
						noteXml('E', 4, {
							notations:
								'<technical><bend><bend-alter>-2</bend-alter><with-bar>dip</with-bar></bend></technical>',
						}),
				),
			);
			const resolved = exprs(doc);
			const bend = at(resolved, 0);
			const preBend = at(resolved, 1);
			const release = at(resolved, 2);
			const dip = at(resolved, 3);

			expect(bend.techniques).toContain('bend');
			expect(bend.pitchCurve).toEqual([
				{ offset: 0, semitones: 0 },
				{ offset: 0.25, semitones: 2 },
				{ offset: 1, semitones: 2 },
			]);

			expect(preBend.techniques).toContain('pre-bend');
			expect(preBend.pitchCurve).toEqual([
				{ offset: 0, semitones: 1 },
				{ offset: 1, semitones: 1 },
			]);

			expect(release.techniques).toEqual(['bend', 'bend-release']);
			expect(release.pitchCurve[0]).toEqual({ offset: 0, semitones: 0 });
			expect(Math.max(...release.pitchCurve.map((p) => p.semitones))).toBe(2);
			expect(release.pitchCurve.at(-1)).toEqual({ offset: 1, semitones: 0 });

			expect(dip.techniques).toContain('whammy-dip');
			expect(Math.min(...dip.pitchCurve.map((p) => p.semitones))).toBe(-2);
			expect(dip.pitchCurve.at(-1)).toEqual({ offset: 1, semitones: 0 });
		});

		it('carries bent pitch across a tie and releases smoothly on a tied release', () => {
			const doc = parse(
				measure(
					1,
					noteXml('G', 4, {
						tie: '<tie type="start"/>',
						notations:
							'<tied type="start"/><technical><bend><bend-alter>2</bend-alter></bend></technical>',
					}) +
						noteXml('G', 4, {
							tie: '<tie type="stop"/><tie type="start"/>',
							notations: '<tied type="stop"/><tied type="start"/>',
						}) +
						noteXml('G', 4, {
							tie: '<tie type="stop"/>',
							notations:
								'<tied type="stop"/><technical><bend><bend-alter>-2</bend-alter><release/></bend></technical>',
						}),
				),
			);
			const resolved = exprs(doc);
			const start = at(resolved, 0);
			const held = at(resolved, 1);
			const rel = at(resolved, 2);

			expect(start.pitchCurve.at(-1)?.semitones).toBe(2);
			expect(held.pitchCurve).toEqual([
				{ offset: 0, semitones: 2 },
				{ offset: 1, semitones: 2 },
			]);
			expect(rel.pitchCurve[0]).toEqual({ offset: 0, semitones: 2 });
			expect(rel.pitchCurve.at(-1)).toEqual({ offset: 1, semitones: 0 });
			expect(rel.techniques).toContain('bend-release');
		});
	});

	describe('slides, glissandos, and jazz bends', () => {
		it('builds continuous slide curves, distinguishes legato slides, and marks glissandos stepped', () => {
			const doc = parse(
				measure(
					1,
					// Shift slide E4 -> G4 (+3 semitones)
					noteXml('E', 4, { notations: '<slide type="start" number="1"/>' }) +
						noteXml('G', 4, { notations: '<slide type="stop" number="1"/>' }) +
						// Legato slide A4 -> C5 (+3 semitones) with slur
						noteXml('A', 4, {
							notations:
								'<slide type="start" number="1"/><slur type="start" number="1"/>',
						}) +
						noteXml('C', 5, {
							notations:
								'<slide type="stop" number="1"/><slur type="stop" number="1"/>',
						}),
				) +
					measure(
						2,
						// Stepped glissando C4 -> C5 (+12 semitones)
						noteXml('C', 4, {
							notations:
								'<glissando type="start" number="1" line-type="wavy"/>',
						}) +
							noteXml('C', 5, {
								notations: '<glissando type="stop" number="1"/>',
							}),
					),
			);
			const m1 = exprs(doc, 0);
			const m2 = exprs(doc, 1);
			const s1 = at(m1, 0);
			const s2 = at(m1, 1);
			const ls1 = at(m1, 2);
			const ls2 = at(m1, 3);
			const g1 = at(m2, 0);
			const g2 = at(m2, 1);

			expect(s1.pitchCurve).toEqual([
				{ offset: 0, semitones: 0 },
				{ offset: 0.45, semitones: 0 },
				{ offset: 1, semitones: 3 },
			]);
			expect(s1.pitchStepped).toBe(false);
			expect(s2.attack).toBe('normal');

			expect(ls1.pitchCurve.at(-1)).toEqual({ offset: 1, semitones: 3 });
			expect(ls2.attack).toBe('legato');
			expect(ls2.velocity).toBeLessThan(ls1.velocity);

			expect(g1.pitchStepped).toBe(true);
			expect(g1.pitchCurve.at(-1)).toEqual({ offset: 1, semitones: 12 });
			expect(g2.techniques).toContain('glissando');
		});

		it('glides up into a lone slide-in and up out of a lone slide-out', () => {
			const doc = parse(
				measure(
					1,
					noteXml('E', 4, { notations: '<slide type="stop" number="1"/>' }) +
						noteXml('G', 4, {
							notations:
								'<slide type="stop" number="2"/><slide type="start" number="1"/>',
						}),
				),
			);
			const slideIn = at(exprs(doc), 0);
			const inAndOut = at(exprs(doc), 1);

			expect(slideIn.pitchCurve).toEqual([
				{ offset: 0, semitones: -2 },
				{ offset: 0.25, semitones: 0 },
				{ offset: 1, semitones: 0 },
			]);
			expect(slideIn.pitchStepped).toBe(false);
			expect(slideIn.techniques).toContain('slide');
			expect(inAndOut.pitchCurve).toEqual([
				{ offset: 0, semitones: -2 },
				{ offset: 0.25, semitones: 0 },
				{ offset: 0.7, semitones: 0 },
				{ offset: 1, semitones: 2 },
			]);
		});

		it('leaves the note a paired slide arrives on flat', () => {
			const doc = parse(
				measure(
					1,
					noteXml('E', 4, { notations: '<slide type="start" number="1"/>' }) +
						noteXml('G', 4, { notations: '<slide type="stop" number="1"/>' }),
				),
			);
			expect(at(exprs(doc), 1).pitchCurve).toEqual([]);
		});

		it('builds entry and exit pitch curves for scoop, plop, doit, and falloff', () => {
			const doc = parse(
				measure(
					1,
					noteXml('C', 4, {
						notations: '<articulations><scoop/></articulations>',
					}) +
						noteXml('D', 4, {
							notations: '<articulations><plop/></articulations>',
						}) +
						noteXml('E', 4, {
							notations: '<articulations><doit/></articulations>',
						}) +
						noteXml('F', 4, {
							notations: '<articulations><falloff/></articulations>',
						}),
				),
			);
			const resolved = exprs(doc);

			expect(at(resolved, 0).pitchCurve[0]).toEqual({
				offset: 0,
				semitones: -2,
			});
			expect(at(resolved, 1).pitchCurve[0]).toEqual({
				offset: 0,
				semitones: 2,
			});
			expect(at(resolved, 2).pitchCurve.at(-1)).toEqual({
				offset: 1,
				semitones: 3,
			});
			expect(at(resolved, 3).pitchCurve.at(-1)).toEqual({
				offset: 1,
				semitones: -3,
			});
		});
	});

	describe('hammer-ons, pull-offs, taps, vibrato, mutes, harmonics', () => {
		it('marks hammer-on, pull-off, and tap attacks with softer legato onsets', () => {
			const doc = parse(
				measure(
					1,
					noteXml('E', 4, {
						notations:
							'<technical><hammer-on type="start" number="1"/></technical>',
					}) +
						noteXml('G', 4, {
							notations:
								'<technical><hammer-on type="stop" number="1"/><pull-off type="start" number="1"/></technical>',
						}) +
						noteXml('E', 4, {
							notations:
								'<technical><pull-off type="stop" number="1"/></technical>',
						}) +
						noteXml('B', 4, {
							notations: '<technical><tap hand="right"/></technical>',
						}),
				),
			);
			const resolved = exprs(doc);
			const n1 = at(resolved, 0);
			const n2 = at(resolved, 1);
			const n3 = at(resolved, 2);
			const n4 = at(resolved, 3);

			expect(n1.gate).toBe(1);
			expect(n2.attack).toBe('hammer-on');
			expect(n2.velocity).toBeLessThan(n1.velocity);
			expect(n2.techniques).toContain('hammer-on');
			expect(n3.attack).toBe('pull-off');
			expect(n3.techniques).toContain('pull-off');
			expect(n4.attack).toBe('tap');
			expect(n4.techniques).toContain('tap');
		});

		it('resolves vibrato wavy-lines, dead/ghost notes, palm mute, let ring, and harmonics', () => {
			const doc = parse(
				measure(
					1,
					noteXml('C', 4, {
						notations:
							'<ornaments><wavy-line type="start" number="1" smufl="wiggleVibratoWide"/><wavy-line type="stop" number="1"/></ornaments>',
					}) +
						noteXml('D', 4, { notehead: '<notehead>x</notehead>' }) +
						noteXml('E', 4, {
							notehead: '<notehead parentheses="yes">normal</notehead>',
						}) +
						noteXml('F', 4, {
							notations:
								'<tied type="let-ring"/><technical><other-technical>P.M.</other-technical><harmonic><artificial/></harmonic></technical>',
						}),
				),
			);
			const resolved = exprs(doc);
			const vib = at(resolved, 0);
			const dead = at(resolved, 1);
			const ghost = at(resolved, 2);
			const tech = at(resolved, 3);

			expect(vib.vibrato?.depthSemitones).toBe(0.45);
			expect(vib.techniques).toContain('vibrato');

			expect(dead.attack).toBe('muted');
			expect(dead.gate).toBe(0.15);
			expect(dead.techniques).toContain('dead-note');

			expect(ghost.attack).toBe('ghost');
			expect(ghost.velocity).toBeLessThan(0.35);
			expect(ghost.techniques).toContain('ghost-note');

			expect(tech.letRing).toBe(true);
			expect(tech.techniques).toContain('palm-mute');
			expect(tech.techniques).toContain('let-ring');
			expect(tech.techniques).toContain('harmonic-artificial');
		});

		it('tracks palm-mute and pizzicato text spans until released', () => {
			const doc = parse(
				measure(
					1,
					'<direction><direction-type><words>P.M.</words></direction-type></direction>' +
						noteXml('E', 3) +
						'<direction><direction-type><words>open</words></direction-type></direction>' +
						noteXml('E', 3) +
						'<direction><direction-type><words>pizz.</words></direction-type></direction>' +
						noteXml('G', 3) +
						'<direction><direction-type><words>arco</words></direction-type></direction>' +
						noteXml('G', 3),
				),
			);
			const resolved = exprs(doc);

			expect(at(resolved, 0).techniques).toContain('palm-mute');
			expect(at(resolved, 0).gate).toBe(0.45);
			expect(at(resolved, 1).techniques).not.toContain('palm-mute');
			expect(at(resolved, 2).techniques).toContain('pizzicato');
			expect(at(resolved, 2).gate).toBe(0.4);
			expect(at(resolved, 3).techniques).not.toContain('pizzicato');
		});
	});

	describe('articulations, dynamics, hairpins, arpeggios, fermatas, and pedals', () => {
		it('applies standard articulations, fermatas, and arpeggio roll delays', () => {
			const doc = parse(
				measure(
					1,
					noteXml('C', 4, {
						notations: '<articulations><staccato/><accent/></articulations>',
					}) +
						noteXml('D', 4, {
							notations: '<articulations><staccatissimo/></articulations>',
						}) +
						noteXml('E', 4, { notations: '<fermata>square</fermata>' }) +
						noteXml('C', 4, { notations: '<arpeggiate direction="down"/>' }) +
						noteXml('E', 4, {
							chord: true,
							notations: '<arpeggiate direction="down"/>',
						}) +
						noteXml('G', 4, {
							chord: true,
							notations: '<arpeggiate direction="down"/>',
						}),
				),
			);
			const resolved = exprs(doc);
			const staccAccent = at(resolved, 0);
			const staccatissimo = at(resolved, 1);
			const fermata = at(resolved, 2);
			const c4 = at(resolved, 3);
			const e4 = at(resolved, 4);
			const g4 = at(resolved, 5);

			expect(staccAccent.gate).toBe(0.5);
			expect(staccAccent.velocity).toBeGreaterThan(0.75);
			expect(staccatissimo.gate).toBe(0.25);
			expect(fermata.gate).toBe(1);
			expect(fermata.techniques).toContain('fermata');

			// Downward arpeggio strikes highest pitch first.
			expect(g4.onsetDelayMs).toBe(0);
			expect(e4.onsetDelayMs).toBe(25);
			expect(c4.onsetDelayMs).toBe(50);
		});

		it('keeps a staccato note short under a fermata', () => {
			const doc = parse(
				measure(
					1,
					noteXml('C', 4, {
						notations: '<fermata/><articulations><staccato/></articulations>',
					}),
				),
			);
			expect(at(exprs(doc), 0).gate).toBe(0.5);
		});

		it('rolls a grand-staff arpeggio from the bottom of the left hand to the top of the right', () => {
			const arp = '<arpeggiate/>';
			expect(
				rollDelays(
					grandStaff(
						[
							['C', 5, arp],
							['E', 5, arp],
						],
						[
							['C', 3, arp],
							['G', 3, arp],
						],
					),
				),
			).toEqual({ C3: 0, G3: 25, C5: 50, E5: 75 });
		});

		it('rolls a downward grand-staff arpeggio from the top, an undirected hand following the other', () => {
			const down = '<arpeggiate direction="down"/>';
			expect(
				rollDelays(
					grandStaff(
						[
							['C', 5, down],
							['E', 5, down],
						],
						[
							['C', 3, '<arpeggiate/>'],
							['G', 3, '<arpeggiate/>'],
						],
					),
				),
			).toEqual({ E5: 0, C5: 25, G3: 50, C3: 75 });
		});

		it.each([
			['number="1"', 'number="2"', { C3: 0, G3: 25, C5: 0, E5: 25 }],
			['unbroken="no"', 'unbroken="no"', { C3: 0, G3: 25, C5: 0, E5: 25 }],
			['direction="up"', 'direction="down"', { G3: 0, C3: 25, C5: 0, E5: 25 }],
		])('rolls hands marked %s and %s apart', (right, left, delays) => {
			const rightMark = `<arpeggiate ${right}/>`;
			const leftMark = `<arpeggiate ${left}/>`;
			expect(
				rollDelays(
					grandStaff(
						[
							['C', 5, rightMark],
							['E', 5, rightMark],
						],
						[
							['C', 3, leftMark],
							['G', 3, leftMark],
						],
					),
				),
			).toEqual(delays);
		});

		it('rolls two numbered arpeggios within one chord separately, unmarked notes with the first', () => {
			const one = '<arpeggiate number="1"/>';
			const two = '<arpeggiate number="2" direction="down"/>';
			expect(
				rollDelays(
					grandStaff(
						[
							['C', 5, one],
							['D', 5, ''],
							['G', 5, two],
							['B', 5, two],
						],
						[['C', 3, '']],
					),
				),
			).toEqual({ C5: 0, D5: 25, B5: 0, G5: 25, C3: 0 });
		});

		it('strikes a pitch both hands write once, and rolls a single left-hand note under a chord', () => {
			const arp = '<arpeggiate/>';
			const resolved = exprs(
				grandStaff(
					[
						['C', 4, arp],
						['E', 4, arp],
					],
					[['C', 4, arp]],
				),
			);
			expect(resolved.map((e) => e.onsetDelayMs)).toEqual([0, 25, 0]);
			expect(
				rollDelays(
					grandStaff(
						[
							['C', 5, arp],
							['E', 5, arp],
						],
						[['C', 3, arp]],
					),
				),
			).toEqual({ C3: 0, C5: 25, E5: 50 });
		});

		it('interpolates hairpins across barlines into target dynamics and handles sfz/fp', () => {
			const doc = parse(
				measure(
					1,
					'<direction><direction-type><dynamics><p/></dynamics></direction-type></direction>' +
						'<direction><direction-type><wedge type="crescendo" number="1"/></direction-type></direction>' +
						noteXml('C') +
						noteXml('D') +
						noteXml('E') +
						noteXml('F') +
						'<direction><direction-type><wedge type="stop" number="1"/></direction-type></direction>',
				) +
					measure(
						2,
						'<direction><direction-type><dynamics><f/></dynamics></direction-type></direction>' +
							noteXml('G') +
							'<direction><direction-type><dynamics><sfz/></dynamics></direction-type></direction>' +
							noteXml('A') +
							noteXml('B'),
					),
			);
			const m1 = exprs(doc, 0).map((e) => e.velocity);
			const m2 = exprs(doc, 1).map((e) => e.velocity);

			// Strictly rising from p (0.39) toward f (0.75) across bar 1.
			expect(at(m1, 0)).toBeCloseTo(0.39, 2);
			expect(at(m1, 1)).toBeGreaterThan(at(m1, 0));
			expect(at(m1, 2)).toBeGreaterThan(at(m1, 1));
			expect(at(m1, 3)).toBeGreaterThan(at(m1, 2));
			expect(at(m2, 0)).toBeCloseTo(0.75, 2);
			// sfz spikes on A then drops back to sustained f on B.
			expect(at(m2, 1)).toBeCloseTo(0.92, 2);
			expect(at(m2, 2)).toBeCloseTo(0.75, 2);
		});

		it('extracts damper, change, and half-pedal events in beat order', () => {
			const doc = parse(
				measure(
					1,
					'<direction><direction-type><pedal type="start"/></direction-type></direction>' +
						noteXml('C') +
						'<direction><direction-type><pedal type="change"/></direction-type></direction>' +
						noteXml('D') +
						'<sound damper-pedal="50"/>' +
						noteXml('E') +
						'<direction><direction-type><pedal type="stop"/></direction-type></direction>' +
						noteXml('F'),
				),
			);
			const resolver = new ExpressionResolver(doc.score.parts);
			expect(resolver.pedalsOf(0)).toEqual([
				{
					partId: 'P1',
					measureIndex: 0,
					measureBeat: 0,
					pedal: 'damper',
					depth: 1,
				},
				{
					partId: 'P1',
					measureIndex: 0,
					measureBeat: 1,
					pedal: 'damper',
					depth: 0,
				},
				{
					partId: 'P1',
					measureIndex: 0,
					measureBeat: 1,
					pedal: 'damper',
					depth: 1,
				},
				{
					partId: 'P1',
					measureIndex: 0,
					measureBeat: 2,
					pedal: 'damper',
					depth: 0.5,
				},
				{
					partId: 'P1',
					measureIndex: 0,
					measureBeat: 3,
					pedal: 'damper',
					depth: 0,
				},
			]);
		});
	});
});

function parse(measuresXml: string): MDocument {
	return new MDOMParser().parseFromString(`<?xml version="1.0"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list>
  <part id="P1">${measuresXml}</part>
</score-partwise>`);
}

function measure(num: number, body: string, withAttrs = num === 1): string {
	const attrs = withAttrs
		? '<attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'
		: '';
	return `<measure number="${num}">${attrs}${body}</measure>`;
}

function noteXml(step: string, octave = 4, opts: NoteXmlOptions = {}): string {
	const alter = opts.alter ? `<alter>${opts.alter}</alter>` : '';
	const chord = opts.chord ? '<chord/>' : '';
	const dur = opts.dur ?? 2;
	const type = opts.type ?? 'quarter';
	const tie = opts.tie ?? '';
	const head = opts.notehead ?? '';
	const notations = opts.notations
		? `<notations>${opts.notations}</notations>`
		: '';
	return `<note${opts.attrs ? ` ${opts.attrs}` : ''}>${chord}<pitch><step>${step}</step>${alter}<octave>${octave}</octave></pitch><duration>${dur}</duration>${tie}<type>${type}</type>${head}${notations}</note>`;
}

type HandNote = readonly [step: string, octave: number, notations: string];

function grandStaff(
	right: readonly HandNote[],
	left: readonly HandNote[],
): MDocument {
	const hand = (notes: readonly HandNote[], staff: number) =>
		notes
			.map(([step, octave, notations], i) =>
				noteXml(step, octave, {
					chord: i > 0,
					notations,
					notehead: `<staff>${staff}</staff>`,
				}),
			)
			.join('');
	return parse(
		measure(
			1,
			`${hand(right, 1)}<backup><duration>2</duration></backup>${hand(left, 2)}`,
		),
	);
}

function rollDelays(doc: MDocument): Record<string, number> {
	const resolved = exprs(doc);
	return Object.fromEntries(
		measureNotes(doc).map((note, i) => [
			`${note.pitch?.step}${note.pitch?.octave}`,
			at(resolved, i).onsetDelayMs,
		]),
	);
}

interface NoteXmlOptions {
	alter?: number;
	dur?: number;
	type?: string;
	chord?: boolean;
	notations?: string;
	notehead?: string;
	tie?: string;
	attrs?: string;
}

function measureNotes(doc: MDocument, measureIndex = 0): MNote[] {
	const notes = doc.score.parts[0]?.measures[measureIndex]?.notes;
	if (!notes) {
		throw new Error(`Missing measure ${measureIndex}`);
	}
	return notes;
}

function exprs(doc: MDocument, measureIndex = 0): NoteExpression[] {
	const resolver = new ExpressionResolver(doc.score.parts);
	return measureNotes(doc, measureIndex).map((note) => resolver.of(note));
}

function at<T>(items: readonly T[], index: number): T {
	const item = items[index];
	if (item === undefined) {
		throw new Error(`Missing item at index ${index}`);
	}
	return item;
}
