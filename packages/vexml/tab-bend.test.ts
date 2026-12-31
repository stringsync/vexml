import { describe, expect, it } from 'bun:test';
import { Bend, GhostNote, TabNote, TabStave, TickContext } from 'vexflow/core';
import { DefaultScoreParser } from './default-score-parser';
import { DurationTranslator } from './duration-translator';
import { DynamicGlyphs } from './dynamic-glyphs';
import { ScoreReader, type TabBendMark } from './score-reader';
import { bendLabel, TabBend } from './tab-bend';
import { TabVoiceTranslator } from './tab-voice-translator';

describe('bendLabel', () => {
	it('formats whole and half steps', () => {
		expect(bendLabel(0)).toBe('0');
		expect(bendLabel(-0)).toBe('0');
		expect(bendLabel(1)).toBe('½');
		expect(bendLabel(-1)).toBe('-½');
		expect(bendLabel(2)).toBe('1');
		expect(bendLabel(-2)).toBe('-1');
		expect(bendLabel(3)).toBe('1½');
		expect(bendLabel(4)).toBe('2');
	});

	it('formats quarter-step fractions accurately', () => {
		expect(bendLabel(0.5)).toBe('¼');
		expect(bendLabel(-0.5)).toBe('-¼');
		expect(bendLabel(1.5)).toBe('¾');
		expect(bendLabel(-1.5)).toBe('-¾');
		expect(bendLabel(2.5)).toBe('1¼');
		expect(bendLabel(3.5)).toBe('1¾');
		expect(bendLabel(-3.5)).toBe('-1¾');
	});

	it('formats non-quarter fractions as trimmed decimals instead of truncating', () => {
		expect(bendLabel(0.25)).toBe('0.125');
		expect(bendLabel(-0.25)).toBe('-0.125');
		expect(bendLabel(1.2)).toBe('0.6');
		expect(bendLabel(2.4)).toBe('1.2');
	});
});

describe('TAB chord and tied-into bends', () => {
	it('attaches bends to non-lead chord notes and to every bent member of a chord', async () => {
		const [tickables] = await translateTab(`
			<measure number="1">
				${TAB_ATTRS}
				<note>
					<pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>
					<notations><technical><string>3</string><fret>7</fret></technical></notations>
				</note>
				<note>
					<chord/><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>
					<notations><technical><string>2</string><fret>8</fret><bend><bend-alter>2</bend-alter></bend></technical></notations>
				</note>
				<note>
					<pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>
					<notations><technical><string>3</string><fret>7</fret><bend><bend-alter>1</bend-alter></bend></technical></notations>
				</note>
				<note>
					<chord/><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type>
					<notations><technical><string>2</string><fret>8</fret><bend><bend-alter>2</bend-alter></bend></technical></notations>
				</note>
				<note>
					<pitch><step>D</step><octave>4</octave></pitch><duration>8</duration><voice>1</voice><type>half</type>
					<notations><technical><string>3</string><fret>7</fret><bend><bend-alter>2</bend-alter></bend></technical></notations>
				</note>
			</measure>
		`);
		const upperOnly = tickables?.[0] as TabNote;
		const bothBent = tickables?.[1] as TabNote;
		const control = tickables?.[2] as TabNote;

		const upperBends = upperOnly.getModifiersByType(Bend.CATEGORY) as TabBend[];
		expect(upperBends).toHaveLength(1);
		expect(upperBends[0]?.getIndex()).toBe(1);
		expect(upperBends[0]?.mark.semitones).toBe(2);

		const chordBends = bothBent.getModifiersByType(Bend.CATEGORY) as TabBend[];
		expect(chordBends).toHaveLength(2);
		expect(chordBends.map((b) => [b.getIndex(), b.mark.semitones])).toEqual([
			[0, 1],
			[1, 2],
		]);

		const controlBends = control.getModifiersByType(Bend.CATEGORY) as TabBend[];
		expect(controlBends).toHaveLength(1);
		expect(controlBends[0]?.getIndex()).toBe(0);
		expect(controlBends[0]?.mark.semitones).toBe(2);
	});

	it('keeps a hidden-fret TabNote for tied-into bends across barlines and system breaks, while leaving unbent held notes as ghosts', async () => {
		const [m1, m2, m3] = await translateTab(`
			<measure number="1">
				${TAB_ATTRS}
				<note>
					<pitch><step>D</step><octave>4</octave></pitch><duration>8</duration><tie type="start"/><voice>1</voice><type>half</type>
					<notations><tied type="start"/><technical><string>3</string><fret>7</fret><bend><bend-alter>2</bend-alter></bend></technical></notations>
				</note>
				<note>
					<pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><tie type="start"/><voice>1</voice><type>half</type>
					<notations><tied type="start"/><technical><string>3</string><fret>5</fret></technical></notations>
				</note>
			</measure>
			<measure number="2">
				<print new-system="yes"/>
				<note>
					<pitch><step>D</step><octave>4</octave></pitch><duration>8</duration><tie type="stop"/><voice>1</voice><type>half</type>
					<notations><tied type="stop"/><technical><string>3</string><fret>7</fret><bend><bend-alter>-2</bend-alter><release/></bend></technical></notations>
				</note>
				<note>
					<pitch><step>C</step><octave>4</octave></pitch><duration>8</duration><tie type="stop"/><voice>1</voice><type>half</type>
					<notations><tied type="stop"/><technical><string>3</string><fret>5</fret></technical></notations>
				</note>
			</measure>
			<measure number="3">
				<note>
					<pitch><step>D</step><octave>4</octave></pitch><duration>8</duration><tie type="start"/><voice>1</voice><type>half</type>
					<notations><tied type="start"/><technical><string>3</string><fret>7</fret></technical></notations>
				</note>
				<note>
					<pitch><step>D</step><octave>4</octave></pitch><duration>8</duration><tie type="stop"/><voice>1</voice><type>half</type>
					<notations><tied type="stop"/><technical><string>3</string><fret>7</fret><bend><bend-alter>2</bend-alter></bend></technical></notations>
				</note>
			</measure>
		`);
		expect(m1?.[0]).toBeInstanceOf(TabNote);

		const heldRelease = m2?.[0];
		expect(heldRelease).toBeInstanceOf(TabNote);
		expect((heldRelease as TabNote).getPositions()).toEqual([
			{ str: 3, fret: '' },
		]);
		expect(heldRelease?.getModifiersByType(Bend.CATEGORY)).toHaveLength(1);

		const unbentHeld = m2?.[1];
		expect(unbentHeld).toBeInstanceOf(GhostNote);

		const heldBend = m3?.[1];
		expect(heldBend).toBeInstanceOf(TabNote);
		expect((heldBend as TabNote).getPositions()).toEqual([
			{ str: 3, fret: '' },
		]);
		expect(heldBend?.getModifiersByType(Bend.CATEGORY)).toHaveLength(1);

		let cleared = 0;
		const stave = new TabStave(0, 60, 400);
		(heldBend as TabNote).setStave(stave);
		new TickContext()
			.addTickable(heldBend as TabNote)
			.preFormat()
			.setX(40);
		(heldBend as TabNote).setContext({
			clearRect() {
				cleared++;
			},
			fillText() {
				cleared++;
			},
		} as never);
		(heldBend as TabNote).drawPositions();
		expect(cleared).toBe(0);
	});
});

describe('TabBend multi-stage drawing', () => {
	const stage = (
		semitones: number,
		opts: Partial<{ release: boolean; preBend: boolean }> = {},
	) => ({
		semitones,
		release: opts.release ?? false,
		preBend: opts.preBend ?? false,
		shape: 'curved' as const,
		bar: null,
	});

	it('keeps a single plain bend as one rising leg with one arrowhead and label', () => {
		const s = stage(2);
		const { texts, strokes, fills } = recordBendDraw({ ...s, stages: [s] });
		expect(texts.map((t) => t.text)).toEqual(['1']);
		expect(strokes.filter((st) => st.kind === 'curve')).toHaveLength(1);
		expect(fills).toBe(1);
	});

	it('draws both stages of a progressive bend (½ then 1) rising left to right', () => {
		const s1 = stage(1);
		const s2 = stage(2);
		const { texts, strokes, fills } = recordBendDraw({
			...s1,
			stages: [s1, s2],
		});
		expect(texts.map((t) => t.text)).toEqual(['½', '1']);
		const [first, second] = texts;
		if (!first || !second) {
			throw new Error('expected two bend labels');
		}
		expect(second.x).toBeGreaterThan(first.x);
		expect(second.y).toBeLessThan(first.y);
		expect(strokes.filter((st) => st.kind === 'curve')).toHaveLength(2);
		expect(fills).toBe(2);
	});

	it('draws all three legs of a bend, release, bend sequence', () => {
		const s1 = stage(2);
		const s2 = stage(-2, { release: true });
		const s3 = stage(2);
		const { texts, strokes, fills } = recordBendDraw({
			...s1,
			release: true,
			stages: [s1, s2, s3],
		});
		expect(texts.map((t) => t.text)).toEqual(['1', '1']);
		const [first, second] = texts;
		if (!first || !second) {
			throw new Error('expected two bend labels');
		}
		expect(second.x).toBeGreaterThan(first.x);
		expect(strokes.filter((st) => st.kind === 'curve')).toHaveLength(3);
		expect(fills).toBe(2);
	});

	it('draws the release leg after a pre-bend and marks the bend as travelling', () => {
		const s1 = stage(2, { preBend: true });
		const s2 = stage(-2, { release: true });
		const { bend, texts, strokes, fills } = recordBendDraw({
			...s1,
			release: true,
			stages: [s1, s2],
		});
		expect(bend.travels()).toBe(true);
		expect(texts.map((t) => t.text)).toEqual(['1']);
		expect(strokes.filter((st) => st.kind === 'curve')).toHaveLength(1);
		expect(fills).toBe(2);
	});
});

function tabScore(measuresXml: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>G</part-name></score-part></part-list>
  <part id="P1">${measuresXml}</part>
</score-partwise>`;
}

const TAB_ATTRS = `<attributes>
  <divisions>4</divisions>
  <time><beats>4</beats><beat-type>4</beat-type></time>
  <clef><sign>TAB</sign><line>5</line></clef>
  <staff-details>
    <staff-lines>6</staff-lines>
    <staff-tuning line="1"><tuning-step>E</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
    <staff-tuning line="2"><tuning-step>A</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>
    <staff-tuning line="3"><tuning-step>D</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
    <staff-tuning line="4"><tuning-step>G</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
    <staff-tuning line="5"><tuning-step>B</tuning-step><tuning-octave>3</tuning-octave></staff-tuning>
    <staff-tuning line="6"><tuning-step>E</tuning-step><tuning-octave>4</tuning-octave></staff-tuning>
  </staff-details>
</attributes>`;

async function translateTab(measuresXml: string) {
	const mdoc = await new DefaultScoreParser().parse(tabScore(measuresXml));
	const reader = new ScoreReader(new DynamicGlyphs());
	const translator = new TabVoiceTranslator(
		new DurationTranslator(reader),
		reader,
		'none',
	);
	const part = mdoc.score.parts[0];
	if (!part) {
		throw new Error('expected part');
	}
	return part.measures.map((measure) => {
		const voice = measure.voices[0];
		if (!voice) {
			throw new Error('expected voice');
		}
		return translator.tickables(voice.chords, [64, 59, 55, 50, 45, 40]);
	});
}

function recordBendDraw(mark: TabBendMark, span = 120) {
	const texts: Array<{ text: string; x: number; y: number }> = [];
	const strokes: Array<{
		kind: 'line' | 'curve';
		x0: number;
		y0: number;
		x1: number;
		y1: number;
	}> = [];
	let fills = 0;
	let moveX = 0;
	let moveY = 0;
	const ctx = {
		save() {},
		restore() {},
		setFont() {},
		setStrokeStyle() {},
		setFillStyle() {},
		setLineWidth() {},
		measureText(text: string) {
			return { width: text.length * 7 };
		},
		fillText(text: string, x: number, y: number) {
			texts.push({ text, x, y });
		},
		beginPath() {},
		moveTo(x: number, y: number) {
			moveX = x;
			moveY = y;
		},
		lineTo(x: number, y: number) {
			strokes.push({ kind: 'line', x0: moveX, y0: moveY, x1: x, y1: y });
		},
		quadraticCurveTo(_cx: number, _cy: number, x: number, y: number) {
			strokes.push({ kind: 'curve', x0: moveX, y0: moveY, x1: x, y1: y });
		},
		closePath() {},
		stroke() {},
		fill() {
			fills++;
		},
	};
	const stave = new TabStave(0, 60, 400);
	const note = new TabNote({
		positions: [{ str: 3, fret: 7 }],
		duration: 'h',
	});
	note.setStave(stave);
	const bend = new TabBend(bendLabel(mark.semitones), mark);
	note.addModifier(bend, 0);
	new TickContext().addTickable(note).preFormat().setX(40);
	bend.setTextLine(2);
	bend.stretch(span);
	bend.setContext(ctx as never);
	bend.draw();
	return { bend, texts, strokes, fills };
}
