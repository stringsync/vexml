import { describe, expect, it } from 'bun:test';
import { type Chord, MDOMParser } from '@stringsync/mdom';
import {
	CanvasContext,
	GraceNoteGroup,
	Modifier,
	ModifierContext,
	Stave,
	StaveNote,
	Stem,
	TickContext,
} from 'vexflow/core';
import { DynamicGlyphs } from './dynamic-glyphs';
import { FakePaintProbe } from './fake-paint-probe';
import { FingeringAnnotation } from './fingering-annotation';
import { isDiamondHarmonic } from './harmonic-kind';
import { LyricAnnotation } from './lyric-annotation';
import { NotationTranslator } from './notation-translator';
import { NoteheadArticulation } from './notehead-articulation';
import { PaintContext } from './paint-context';
import { PaintList } from './paint-list';
import { ProbeTextCanvas } from './probe-text-canvas';
import { ScoreReader } from './score-reader';
import { StaveArticulation } from './stave-articulation';
import { StaveOrnament } from './stave-ornament';
import { StaveTremolo } from './stave-tremolo';
import { StringNumberAnnotation } from './string-number-annotation';
import { TabBend } from './tab-bend';
import { TechnicalArrow } from './technical-arrow';
import { UnbrokenArpeggio } from './unbroken-arpeggio';
import { VexmlGraceNote } from './vexml-grace-note';
import { WoodwindHole } from './woodwind-hole';

describe('NotationTranslator articulations', () => {
	it('places strong accents above the stave regardless of stem direction unless placement="below"', () => {
		const [upChord, downChord, belowChord] = parseChords(`
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><articulations><strong-accent/></articulations></notations></note>
			<note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><notations><articulations><strong-accent/></articulations></notations></note>
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><articulations><strong-accent placement="below"/></articulations></notations></note>
		`);
		if (!upChord || !downChord || !belowChord) {
			throw new Error('expected three chords');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);

		const upNote = makeNote('g/4', Stem.UP);
		translator.attach(upNote, upChord);
		const upMark = upNote.getModifiers()[0];
		expect(upMark).toBeInstanceOf(StaveArticulation);
		expect(upMark).not.toBeInstanceOf(NoteheadArticulation);
		expect(upMark?.getPosition()).toBe(Modifier.Position.ABOVE);

		const downNote = makeNote('d/5', Stem.DOWN);
		translator.attach(downNote, downChord);
		const downMark = downNote.getModifiers()[0];
		expect(downMark).toBeInstanceOf(StaveArticulation);
		expect(downMark?.getPosition()).toBe(Modifier.Position.ABOVE);

		const belowNote = makeNote('g/4', Stem.UP);
		translator.attach(belowNote, belowChord);
		const belowMark = belowNote.getModifiers()[0];
		expect(belowMark).toBeInstanceOf(StaveArticulation);
		expect(belowMark?.getPosition()).toBe(Modifier.Position.BELOW);
	});

	it('keeps accents and staccatissimo wedges outside the stave', () => {
		const chords = parseChords(`
			<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><articulations><accent/></articulations></notations></note>
			<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><articulations><staccatissimo/></articulations></notations></note>
		`);
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);
		new ProbeTextCanvas(new FakePaintProbe()).install();
		const ctx = new CanvasContext(
			new PaintContext(
				new PaintList(),
				new FakePaintProbe(),
				null,
			) as unknown as CanvasRenderingContext2D,
		);
		const stave = new Stave(0, 0, 200);

		const outside = chords.map((chord) => {
			const note = makeNote('a/4', Stem.UP, stave);
			translator.attach(note, chord);
			new TickContext().addTickable(note).preFormat().setX(50);
			const mark = note.getModifiers()[0] as StaveArticulation;
			mark.setContext(ctx);
			mark.draw();
			return mark.getY() > stave.getYForLine(4);
		});
		expect(outside).toEqual([true, true]);
	});

	it('marks end accents outside a slur while keeping staccato inside', () => {
		const [startChord, midChord, stopChord] = parseChords(`
			<note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><notations><articulations><accent/><staccato/></articulations><slur type="start" number="1" placement="above"/></notations></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><notations><articulations><accent/></articulations></notations></note>
			<note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><notations><articulations><accent/></articulations><slur type="stop" number="1"/></notations></note>
		`);
		if (!startChord || !midChord || !stopChord) {
			throw new Error('expected three chords');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);

		const startNote = makeNote('d/5', Stem.DOWN);
		translator.attach(startNote, startChord);
		const [startAccent, startStaccato] =
			startNote.getModifiers() as StaveArticulation[];
		expect(startAccent?.sitsOutsideSlur(startNote)).toBe(true);
		expect(startStaccato?.sitsOutsideSlur(startNote)).toBe(false);

		const midNote = makeNote('e/5', Stem.DOWN);
		translator.attach(midNote, midChord);
		const [midAccent] = midNote.getModifiers() as StaveArticulation[];
		expect(midAccent?.sitsOutsideSlur(midNote)).toBe(false);

		// Stop marker inherits placement="above" from its start partner.
		const stopNote = makeNote('d/5', Stem.DOWN);
		translator.attach(stopNote, stopChord);
		const [stopAccent] = stopNote.getModifiers() as StaveArticulation[];
		expect(stopAccent?.sitsOutsideSlur(stopNote)).toBe(true);
	});

	it('honours explicit placement on tenuto lines while keeping unspecified tenutos on the notehead side', () => {
		const [aboveChord, belowChord, defaultChord] = parseChords(`
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><articulations><tenuto placement="above"/></articulations></notations></note>
			<note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><notations><articulations><tenuto placement="below"/></articulations></notations></note>
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><articulations><tenuto/></articulations></notations></note>
		`);
		if (!aboveChord || !belowChord || !defaultChord) {
			throw new Error('expected three chords');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);

		const aboveNote = makeNote('g/4', Stem.UP);
		translator.attach(aboveNote, aboveChord);
		const aboveMark = aboveNote.getModifiers()[0];
		expect(aboveMark).toBeInstanceOf(StaveArticulation);
		expect(aboveMark).not.toBeInstanceOf(NoteheadArticulation);
		expect(aboveMark?.getPosition()).toBe(Modifier.Position.ABOVE);

		const belowNote = makeNote('d/5', Stem.DOWN);
		translator.attach(belowNote, belowChord);
		const belowMark = belowNote.getModifiers()[0];
		expect(belowMark).toBeInstanceOf(StaveArticulation);
		expect(belowMark).not.toBeInstanceOf(NoteheadArticulation);
		expect(belowMark?.getPosition()).toBe(Modifier.Position.BELOW);

		const defaultNote = makeNote('g/4', Stem.UP);
		translator.attach(defaultNote, defaultChord);
		const defaultMark = defaultNote.getModifiers()[0];
		expect(defaultMark).toBeInstanceOf(NoteheadArticulation);
		expect(defaultMark?.getPosition()).toBe(Modifier.Position.BELOW);
	});

	it('attaches trill marks from every chord member and honours explicit placement', () => {
		const [doubleTrill, belowTrill, aboveTrill] = parseChords(`
			<note><pitch><step>A</step><octave>4</octave></pitch><duration>8</duration><type>half</type><notations><ornaments><trill-mark/></ornaments></notations></note>
			<note><chord/><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration><type>half</type><notations><ornaments><trill-mark/></ornaments></notations></note>
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><ornaments><trill-mark placement="below"/></ornaments></notations></note>
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><ornaments><trill-mark placement="above"/></ornaments></notations></note>
		`);
		if (!doubleTrill || !belowTrill || !aboveTrill) {
			throw new Error('expected three chords');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);

		const chordNote = new StaveNote({
			keys: ['a/4', 'c/5'],
			duration: 'h',
			stemDirection: Stem.DOWN,
		});
		translator.attach(chordNote, doubleTrill);
		const chordTrills = chordNote
			.getModifiers()
			.filter((m): m is StaveOrnament => m instanceof StaveOrnament);
		expect(chordTrills).toHaveLength(2);
		expect(chordTrills.every((t) => t.isTrill && !t.explicitPlacement)).toBe(
			true,
		);

		const belowNote = makeNote('g/4', Stem.DOWN);
		translator.attach(belowNote, belowTrill);
		const belowMark = belowNote.getModifiers()[0] as StaveOrnament;
		expect(belowMark).toBeInstanceOf(StaveOrnament);
		expect(belowMark.explicitPlacement).toBe(true);
		expect(belowMark.getPosition()).toBe(Modifier.Position.BELOW);

		const aboveNote = makeNote('g/4', Stem.DOWN);
		translator.attach(aboveNote, aboveTrill);
		const aboveMark = aboveNote.getModifiers()[0] as StaveOrnament;
		expect(aboveMark).toBeInstanceOf(StaveOrnament);
		expect(aboveMark.explicitPlacement).toBe(true);
		expect(aboveMark.getPosition()).toBe(Modifier.Position.ABOVE);
	});

	it('defers above accidental-marks on a wavy-line to TrillLine while keeping below marks', () => {
		const [aboveWavy, belowWavy] = parseChords(`
			<note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><ornaments><wavy-line number="1" type="continue"/><accidental-mark placement="above">natural</accidental-mark></ornaments></notations></note>
			<note><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><ornaments><wavy-line number="1" type="continue"/><accidental-mark placement="below">flat</accidental-mark></ornaments></notations></note>
		`);
		if (!aboveWavy || !belowWavy) {
			throw new Error('expected two wavy-line chords');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);
		const aboveNote = makeNote('b/4', Stem.DOWN);
		translator.attach(aboveNote, aboveWavy);
		expect(aboveNote.getModifiers()).toHaveLength(0);

		const belowNote = makeNote('b/4', Stem.DOWN);
		translator.attach(belowNote, belowWavy);
		expect(belowNote.getModifiers()).toHaveLength(1);
		expect(belowNote.getModifiers()[0]?.getPosition()).toBe(
			Modifier.Position.BELOW,
		);
	});

	it('adds ornament glyph descent to lower-accidental padding so descenders stay clear', () => {
		class DescendingProbe extends FakePaintProbe {
			override measureText() {
				return {
					width: 12,
					actualBoundingBoxAscent: 10,
					actualBoundingBoxDescent: 4,
					actualBoundingBoxLeft: 0,
					actualBoundingBoxRight: 12,
				} as TextMetrics;
			}
		}
		new ProbeTextCanvas(new DescendingProbe()).install();
		const stave = new Stave(0, 40, 200);
		const note = makeNote('c/5', Stem.DOWN, stave);
		const ornament = new StaveOrnament('\uE569').setLowerAccidental('db');
		note.addModifier(ornament);
		const mc = new ModifierContext();
		note.addToModifierContext(mc);
		mc.preFormat();
		new TickContext().addTickable(note).preFormat().setX(60);
		ornament.getBoundingBox();
		expect(
			ornament.renderOptions.accidentalLowerPadding,
		).toBeGreaterThanOrEqual(9);
	});

	it('scales grace-note articulations and places them outside the stave', () => {
		const [staccChord, accentChord, aboveChord] = parseChords(`
			<note><grace slash="yes"/><pitch><step>G</step><octave>4</octave></pitch><type>eighth</type><notations><articulations><staccato/></articulations></notations></note>
			<note><grace slash="yes"/><pitch><step>B</step><octave>4</octave></pitch><type>eighth</type><notations><articulations><accent/></articulations></notations></note>
			<note><grace slash="yes"/><pitch><step>G</step><octave>4</octave></pitch><type>eighth</type><notations><articulations><staccato placement="above"/></articulations></notations></note>
		`);
		if (!staccChord || !accentChord || !aboveChord) {
			throw new Error('expected three grace chords');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);
		new ProbeTextCanvas(new FakePaintProbe()).install();
		const ctx = new CanvasContext(
			new PaintContext(
				new PaintList(),
				new FakePaintProbe(),
				null,
			) as unknown as CanvasRenderingContext2D,
		);
		const stave = new Stave(0, 0, 200);
		const topLine = stave.getYForLine(0);
		const bottomLine = stave.getYForLine(4);

		const drawGrace = (key: string, chord: Chord) => {
			const grace = new VexmlGraceNote({
				keys: [key],
				duration: '8',
				slash: true,
				stemDirection: Stem.UP,
			});
			translator.attachGrace(grace, chord);
			const host = makeNote('a/4', Stem.UP, stave);
			const group = new GraceNoteGroup([grace]);
			group.preFormat();
			host.addModifier(group, 0);
			new TickContext().addTickable(host).preFormat().setX(80);
			host.setContext(ctx).draw();
			return {
				grace,
				mark: grace.getModifiers()[0] as StaveArticulation,
			};
		};

		const stacc = drawGrace('g/4', staccChord);
		const accent = drawGrace('b/4', accentChord);
		const above = drawGrace('g/4', aboveChord);
		const regularSize = new StaveArticulation('a>').fontSizeInPoints;

		expect(stacc.mark.fontSizeInPoints).toBeCloseTo(
			regularSize * stacc.grace.getFontScale(),
			5,
		);
		expect(stacc.mark.getY()).toBeGreaterThan(bottomLine);
		expect(accent.mark.fontSizeInPoints).toBeCloseTo(
			regularSize * accent.grace.getFontScale(),
			5,
		);
		expect(accent.mark.getY()).toBeGreaterThan(bottomLine);
		expect(above.mark.getPosition()).toBe(Modifier.Position.ABOVE);
		expect(above.mark.getY()).toBeLessThan(topLine);
	});

	it('marks default fermatas invertible while preserving explicit type="upright" and type="inverted"', () => {
		const [defaultChord, uprightChord, invertedChord, angledChord] =
			parseChords(`
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><fermata>normal</fermata></notations></note>
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><fermata type="upright">normal</fermata></notations></note>
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><fermata type="inverted">normal</fermata></notations></note>
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><fermata>angled</fermata></notations></note>
		`);
		if (!defaultChord || !uprightChord || !invertedChord || !angledChord) {
			throw new Error('expected four chords');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);

		const defaultNote = makeNote('g/4', Stem.DOWN);
		translator.attach(defaultNote, defaultChord);
		const defaultFermata = defaultNote.getModifiers()[0] as StaveArticulation;
		expect(defaultFermata.getPosition()).toBe(Modifier.Position.ABOVE);
		defaultFermata.invertFermata();
		expect(defaultFermata.getPosition()).toBe(Modifier.Position.BELOW);
		expect(defaultFermata.getText()).toBe('\uE4C1');

		const uprightNote = makeNote('g/4', Stem.DOWN);
		translator.attach(uprightNote, uprightChord);
		const uprightFermata = uprightNote.getModifiers()[0] as StaveArticulation;
		uprightFermata.invertFermata();
		expect(uprightFermata.getPosition()).toBe(Modifier.Position.ABOVE);
		expect(uprightFermata.getText()).toBe('\uE4C0');

		const invertedNote = makeNote('g/4', Stem.UP);
		translator.attach(invertedNote, invertedChord);
		const invertedFermata = invertedNote.getModifiers()[0] as StaveArticulation;
		expect(invertedFermata.getPosition()).toBe(Modifier.Position.BELOW);
		expect(invertedFermata.getText()).toBe('\uE4C1');

		const angledNote = makeNote('g/4', Stem.DOWN);
		translator.attach(angledNote, angledChord);
		const angledFermata = angledNote.getModifiers()[0] as StaveArticulation;
		angledFermata.invertFermata();
		expect(angledFermata.getPosition()).toBe(Modifier.Position.BELOW);
		expect(angledFermata.getText()).toBe('\uE4C5');
	});

	it('draws bare <harmonic/> as a normal notehead with a harmonic circle above while keeping <natural/> and <artificial/> as diamonds', () => {
		const [bare, natural, artificial, sounding, touching, base] = parseChords(`
			<note><pitch><step>G</step><octave>3</octave></pitch><duration>4</duration><type>quarter</type><notations><technical><harmonic/></technical></notations></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><notations><technical><harmonic><natural/></harmonic></technical></notations></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><notations><technical><harmonic><artificial/></harmonic></technical></notations></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><notations><technical><harmonic><sounding-pitch/></harmonic></technical></notations></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><notations><technical><harmonic><touching-pitch/></harmonic></technical></notations></note>
			<note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><notations><technical><harmonic><base-pitch/></harmonic></technical></notations></note>
		`);
		if (!bare || !natural || !artificial || !sounding || !touching || !base) {
			throw new Error('expected six chords');
		}
		const reader = new ScoreReader(new DynamicGlyphs());
		const translator = new NotationTranslator(reader);

		expect(isDiamondHarmonic(bare.lead, reader)).toBe(false);
		expect(isDiamondHarmonic(natural.lead, reader)).toBe(true);
		expect(isDiamondHarmonic(artificial.lead, reader)).toBe(true);
		expect(isDiamondHarmonic(sounding.lead, reader)).toBe(false);
		expect(isDiamondHarmonic(touching.lead, reader)).toBe(true);
		expect(isDiamondHarmonic(base.lead, reader)).toBe(false);

		const modifiersOf = (chord: Chord) => {
			const note = makeNote('g/4', Stem.DOWN);
			translator.attach(note, chord);
			return note.getModifiers();
		};
		expect(modifiersOf(bare)).toHaveLength(1);
		expect(modifiersOf(bare)[0]).toBeInstanceOf(StaveArticulation);
		expect(modifiersOf(bare)[0]?.getPosition()).toBe(Modifier.Position.ABOVE);
		expect(modifiersOf(sounding)).toHaveLength(1);
		expect(modifiersOf(natural)).toHaveLength(0);
		expect(modifiersOf(artificial)).toHaveLength(0);
		expect(modifiersOf(touching)).toHaveLength(0);
		expect(modifiersOf(base)).toHaveLength(0);
	});

	it('places lower-note open-string and sounding-pitch harmonic circles below single-stemmed chords unless explicit or shared with a higher note', () => {
		const [
			lowerOpen,
			upperOpen,
			bothOpen,
			middleOpen,
			explicitAbove,
			lowerHarmonic,
			bothHarmonic,
		] = parseChords(`
			<note><pitch><step>D</step><octave>4</octave></pitch><duration>8</duration><type>half</type><notations><technical><open-string/></technical></notations></note>
			<note><chord/><pitch><step>B</step><octave>4</octave></pitch><duration>8</duration><type>half</type></note>

			<note><pitch><step>B</step><octave>4</octave></pitch><duration>8</duration><type>half</type></note>
			<note><chord/><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><type>half</type><notations><technical><open-string/></technical></notations></note>

			<note><pitch><step>D</step><octave>4</octave></pitch><duration>8</duration><type>half</type><notations><technical><open-string/></technical></notations></note>
			<note><chord/><pitch><step>A</step><octave>4</octave></pitch><duration>8</duration><type>half</type><notations><technical><open-string/></technical></notations></note>

			<note><pitch><step>G</step><octave>3</octave></pitch><duration>8</duration><type>half</type></note>
			<note><chord/><pitch><step>D</step><octave>4</octave></pitch><duration>8</duration><type>half</type><notations><technical><open-string/></technical></notations></note>
			<note><chord/><pitch><step>B</step><octave>4</octave></pitch><duration>8</duration><type>half</type></note>

			<note><pitch><step>D</step><octave>4</octave></pitch><duration>8</duration><type>half</type><notations><technical><open-string placement="above"/></technical></notations></note>
			<note><chord/><pitch><step>B</step><octave>4</octave></pitch><duration>8</duration><type>half</type></note>

			<note><pitch><step>A</step><octave>4</octave></pitch><duration>8</duration><type>half</type><notations><technical><harmonic><natural/><sounding-pitch/></harmonic></technical></notations></note>
			<note><chord/><pitch><step>F</step><alter>1</alter><octave>5</octave></pitch><duration>8</duration><type>half</type></note>

			<note><pitch><step>A</step><octave>4</octave></pitch><duration>8</duration><type>half</type><notations><technical><harmonic><natural/><sounding-pitch/></harmonic></technical></notations></note>
			<note><chord/><pitch><step>E</step><octave>5</octave></pitch><duration>8</duration><type>half</type><notations><technical><harmonic><natural/><sounding-pitch/></harmonic></technical></notations></note>
		`);
		if (
			!lowerOpen ||
			!upperOpen ||
			!bothOpen ||
			!middleOpen ||
			!explicitAbove ||
			!lowerHarmonic ||
			!bothHarmonic
		) {
			throw new Error('expected seven chords');
		}
		const reader = new ScoreReader(new DynamicGlyphs());
		const translator = new NotationTranslator(reader);
		const positionsOf = (chord: Chord, keys: string[]) => {
			const note = new StaveNote({
				keys,
				duration: 'h',
				stemDirection: Stem.UP,
			});
			translator.attach(note, chord);
			return note.getModifiers().map((m) => m.getPosition());
		};

		expect(positionsOf(lowerOpen, ['d/4', 'b/4'])).toEqual([
			Modifier.Position.BELOW,
		]);
		expect(positionsOf(upperOpen, ['b/4', 'e/5'])).toEqual([
			Modifier.Position.ABOVE,
		]);
		expect(positionsOf(bothOpen, ['d/4', 'a/4'])).toEqual([
			Modifier.Position.ABOVE,
			Modifier.Position.ABOVE,
		]);
		expect(positionsOf(middleOpen, ['g/3', 'd/4', 'b/4'])).toEqual([
			Modifier.Position.ABOVE,
		]);
		expect(positionsOf(explicitAbove, ['d/4', 'b/4'])).toEqual([
			Modifier.Position.ABOVE,
		]);
		expect(positionsOf(lowerHarmonic, ['a/4', 'f#/5'])).toEqual([
			Modifier.Position.BELOW,
		]);
		expect(positionsOf(bothHarmonic, ['a/4', 'e/5'])).toEqual([
			Modifier.Position.ABOVE,
			Modifier.Position.ABOVE,
		]);
	});

	it('defaults unplaced lower-stave keyboard fingerings below the bass stave while honouring explicit placement', () => {
		const doc = new MDOMParser().parseFromString(`
			<score-partwise version="4.0">
				<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
				<part id="P1">
					<measure number="1">
						<attributes>
							<divisions>4</divisions>
							<staves>2</staves>
							<clef number="1"><sign>G</sign><line>2</line></clef>
							<clef number="2"><sign>F</sign><line>4</line></clef>
						</attributes>
						<note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><staff>1</staff><notations><technical><fingering>1</fingering></technical></notations></note>
						<backup><duration>4</duration></backup>
						<note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><voice>2</voice><type>quarter</type><staff>2</staff><notations><technical><fingering>5</fingering></technical></notations></note>
						<note><pitch><step>D</step><octave>3</octave></pitch><duration>4</duration><voice>2</voice><type>quarter</type><staff>2</staff><notations><technical><fingering placement="above">4</fingering></technical></notations></note>
					</measure>
				</part>
			</score-partwise>
		`);
		const chords = doc.score?.parts[0]?.measures[0]?.chords ?? [];
		const [upperChord, lowerDefaultChord, lowerExplicitAboveChord] = chords;
		if (!upperChord || !lowerDefaultChord || !lowerExplicitAboveChord) {
			throw new Error('expected three grand-staff chords');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);

		const upperNote = makeNote('e/4', Stem.UP);
		translator.attach(upperNote, upperChord);
		const upperFingering = upperNote.getModifiers()[0] as FingeringAnnotation;
		expect(upperFingering).toBeInstanceOf(FingeringAnnotation);
		expect(upperFingering.below).toBe(false);

		const lowerDefaultNote = makeNote('c/3', Stem.UP);
		translator.attach(lowerDefaultNote, lowerDefaultChord);
		const lowerDefaultFingering =
			lowerDefaultNote.getModifiers()[0] as FingeringAnnotation;
		expect(lowerDefaultFingering).toBeInstanceOf(FingeringAnnotation);
		expect(lowerDefaultFingering.below).toBe(true);

		const lowerAboveNote = makeNote('d/3', Stem.DOWN);
		translator.attach(lowerAboveNote, lowerExplicitAboveChord);
		const lowerAboveFingering =
			lowerAboveNote.getModifiers()[0] as FingeringAnnotation;
		expect(lowerAboveFingering).toBeInstanceOf(FingeringAnnotation);
		expect(lowerAboveFingering.below).toBe(false);
	});

	it('italicizes <pluck> and stacks <fingering>, <pluck>, and <string> in outward order', () => {
		const [combined, pluckOnly] = parseChords(`
			<note>
				<pitch><step>C</step><octave>5</octave></pitch>
				<duration>4</duration><type>quarter</type>
				<notations>
					<technical>
						<string>2</string>
						<pluck>i</pluck>
						<fingering>1</fingering>
					</technical>
				</notations>
			</note>
			<note>
				<pitch><step>E</step><octave>4</octave></pitch>
				<duration>4</duration><type>quarter</type>
				<notations>
					<technical>
						<pluck>p</pluck>
					</technical>
				</notations>
			</note>
		`);
		if (!combined || !pluckOnly) {
			throw new Error('expected two guitar chords');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);

		const combinedNote = makeNote('c/5', Stem.DOWN);
		translator.attach(combinedNote, combined);
		const mods = combinedNote.getModifiers();
		expect(mods).toHaveLength(3);
		const [lh, rh, str] = mods;
		expect(lh).toBeInstanceOf(FingeringAnnotation);
		expect((lh as FingeringAnnotation).getText()).toBe('1');
		expect((lh as FingeringAnnotation).italic).toBe(false);
		expect((lh as FingeringAnnotation).fontInfo.style).toBe('normal');
		expect(rh).toBeInstanceOf(FingeringAnnotation);
		expect((rh as FingeringAnnotation).getText()).toBe('i');
		expect((rh as FingeringAnnotation).italic).toBe(true);
		expect((rh as FingeringAnnotation).fontInfo.style).toBe('italic');
		expect(str?.constructor.name).toBe('StringNumberAnnotation');

		const pluckNote = makeNote('e/4', Stem.UP);
		translator.attach(pluckNote, pluckOnly);
		const pluckMod = pluckNote.getModifiers()[0] as FingeringAnnotation;
		expect(pluckMod).toBeInstanceOf(FingeringAnnotation);
		expect(pluckMod.getText()).toBe('p');
		expect(pluckMod.italic).toBe(true);
		expect(pluckMod.fontInfo.style).toBe('italic');
	});

	it('places unplaced guitar single-note <string> numbers below low notes and above high notes while preserving chords, explicit placement, and bowed-string defaults', () => {
		const guitarDoc = new MDOMParser().parseFromString(`
			<score-partwise version="4.0">
				<part-list><score-part id="P1"><part-name>Classical Guitar</part-name></score-part></part-list>
				<part id="P1">
					<measure number="1">
						<attributes><divisions>4</divisions><clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef></attributes>
						<note><pitch><step>A</step><octave>2</octave></pitch><duration>4</duration><type>quarter</type><notations><technical><string>5</string></technical></notations></note>
						<note><pitch><step>D</step><octave>3</octave></pitch><duration>4</duration><type>quarter</type><notations><technical><string>4</string></technical></notations></note>
						<note><pitch><step>B</step><octave>3</octave></pitch><duration>4</duration><type>quarter</type><notations><technical><string>2</string></technical></notations></note>
						<note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><technical><string>1</string></technical></notations></note>
						<note><pitch><step>A</step><octave>2</octave></pitch><duration>4</duration><type>quarter</type><notations><technical><string placement="above">5</string></technical></notations></note>
						<note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><technical><string placement="below">1</string></technical></notations></note>
						<note><pitch><step>D</step><octave>3</octave></pitch><duration>4</duration><type>quarter</type><notations><technical><string>4</string></technical></notations></note>
						<note><chord/><pitch><step>G</step><octave>3</octave></pitch><duration>4</duration><type>quarter</type><notations><technical><string>3</string></technical></notations></note>
					</measure>
				</part>
			</score-partwise>
		`);
		const guitarChords = guitarDoc.score?.parts[0]?.measures[0]?.chords ?? [];
		const [lowA, lowD, midB, highE, explicitAbove, explicitBelow, lowChord] =
			guitarChords;
		if (
			!lowA ||
			!lowD ||
			!midB ||
			!highE ||
			!explicitAbove ||
			!explicitBelow ||
			!lowChord
		) {
			throw new Error('expected seven guitar chords');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);
		const stringBelow = (key: string, chord: Chord) => {
			const note = makeNote(key, Stem.UP);
			translator.attach(note, chord);
			const mod = note.getModifiers()[0] as StringNumberAnnotation;
			expect(mod).toBeInstanceOf(StringNumberAnnotation);
			return mod.below;
		};
		expect(stringBelow('a/3', lowA)).toBe(true);
		expect(stringBelow('d/4', lowD)).toBe(true);
		expect(stringBelow('b/4', midB)).toBe(false);
		expect(stringBelow('e/5', highE)).toBe(false);
		expect(stringBelow('a/3', explicitAbove)).toBe(false);
		expect(stringBelow('e/5', explicitBelow)).toBe(true);

		const chordNote = new StaveNote({
			keys: ['d/4', 'g/4'],
			duration: 'q',
			stemDirection: Stem.UP,
		});
		translator.attach(chordNote, lowChord);
		expect(
			chordNote.getModifiers().map((m) => (m as StringNumberAnnotation).below),
		).toEqual([false, false]);

		// Bowed strings (Behind Bars p. 394) keep single-voice string designations above even on low notes.
		const violinDoc = new MDOMParser().parseFromString(`
			<score-partwise version="4.0">
				<part-list>
					<score-part id="P1">
						<part-name/>
						<score-instrument id="P1-I1">
							<instrument-name>Violin</instrument-name>
							<instrument-sound>strings.violin</instrument-sound>
						</score-instrument>
					</score-part>
				</part-list>
				<part id="P1">
					<measure number="1">
						<attributes><divisions>4</divisions><clef><sign>G</sign><line>2</line></clef></attributes>
						<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><technical><string>3</string></technical></notations></note>
					</measure>
				</part>
			</score-partwise>
		`);
		const violinChord = violinDoc.score?.parts[0]?.measures[0]?.chords[0];
		if (!violinChord) {
			throw new Error('expected violin chord');
		}
		expect(stringBelow('d/4', violinChord)).toBe(false);
	});

	it('left-aligns melisma and tied-note syllables by default while keeping single-note, phrasing-slur, and explicit justify', () => {
		const chords = parseChords(`
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>Plain</text></lyric></note>
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><slur type="start" number="1"/></notations><lyric number="1"><syllabic>single</syllabic><text>Stay</text></lyric></note>
			<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><slur type="stop" number="1"/></notations></note>
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><tie type="start"/><notations><tied type="start"/></notations><lyric number="1"><syllabic>single</syllabic><text>true</text></lyric></note>
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><tie type="stop"/><notations><tied type="stop"/></notations></note>
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>hold</text><extend/></lyric></note>
			<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><slur type="start" number="2"/></notations><lyric number="1"><syllabic>begin</syllabic><text>phras</text></lyric></note>
			<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><notations><slur type="stop" number="2"/></notations><lyric number="1"><syllabic>end</syllabic><text>ing</text></lyric></note>
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type><lyric number="1" justify="center"><syllabic>single</syllabic><text>mid</text><extend/></lyric></note>
			<note><pitch><step>A</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>quarter</type></note>
		`);
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);
		const justifyOf = (index: number) => {
			const chord = chords[index];
			if (!chord) {
				throw new Error(`expected chord ${index}`);
			}
			const note = makeNote('g/4', Stem.UP);
			translator.attach(note, chord);
			const lyric = note
				.getModifiers()
				.find((m): m is LyricAnnotation => m instanceof LyricAnnotation);
			if (!lyric) {
				throw new Error(`expected lyric on chord ${index}`);
			}
			return lyric.justify;
		};
		expect(justifyOf(0)).toBe('center'); // plain single-note syllable
		expect(justifyOf(1)).toBe('left'); // slurred melisma
		expect(justifyOf(3)).toBe('left'); // tied note
		expect(justifyOf(5)).toBe('left'); // <extend/>
		expect(justifyOf(7)).toBe('center'); // phrasing slur with syllable on next note
		expect(justifyOf(9)).toBe('center'); // explicit justify="center" wins over <extend/>
	});

	it('renders empty <elision/> as an undertie while keeping explicit text and smufl glyphs', () => {
		const [twoElided, threeElided, explicitText, smuflElision] = parseChords(`
			<note>
				<pitch><step>G</step><octave>4</octave></pitch>
				<duration>4</duration><type>quarter</type>
				<lyric number="1"><syllabic>single</syllabic><text>ma</text><elision/><syllabic>single</syllabic><text>un</text></lyric>
			</note>
			<note>
				<pitch><step>A</step><octave>4</octave></pitch>
				<duration>4</duration><type>quarter</type>
				<lyric number="1"><syllabic>single</syllabic><text>tra</text><elision/><syllabic>single</syllabic><text>o</text><elision/><syllabic>single</syllabic><text>il</text></lyric>
			</note>
			<note>
				<pitch><step>B</step><octave>4</octave></pitch>
				<duration>4</duration><type>quarter</type>
				<lyric number="1"><syllabic>single</syllabic><text>di</text><elision>_</elision><syllabic>single</syllabic><text>al</text></lyric>
			</note>
			<note>
				<pitch><step>A</step><octave>4</octave></pitch>
				<duration>4</duration><type>quarter</type>
				<lyric number="1"><syllabic>single</syllabic><text>e</text><elision smufl="lyricsElision"/><syllabic>single</syllabic><text>il</text></lyric>
			</note>
		`);
		if (!twoElided || !threeElided || !explicitText || !smuflElision) {
			throw new Error('expected four lyric chords');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);
		const lyricTextOf = (chord: Chord) => {
			const note = makeNote('g/4', Stem.UP);
			translator.attach(note, chord);
			const lyric = note.getModifiers()[0] as LyricAnnotation;
			expect(lyric).toBeInstanceOf(LyricAnnotation);
			return lyric.getText();
		};
		expect(lyricTextOf(twoElided)).toBe('ma\u203Fun');
		expect(lyricTextOf(threeElided)).toBe('tra\u203Fo\u203Fil');
		expect(lyricTextOf(explicitText)).toBe('di_al');
		expect(lyricTextOf(smuflElision)).toBe('e\uE551il');
	});

	it('preserves per-span color and font overrides on <text> and <elision> children', () => {
		const [styled, uniform] = parseChords(`
			<note>
				<pitch><step>C</step><octave>5</octave></pitch>
				<duration>4</duration><type>whole</type>
				<lyric number="1" color="#FF0000">
					<text>f</text>
					<elision color="#00FF00">‿</elision>
					<text color="#0000FF" font-style="italic" font-weight="bold" font-size="15" font-family="Georgia">g</text>
					<elision/>
					<text>h</text>
				</lyric>
			</note>
			<note>
				<pitch><step>C</step><octave>5</octave></pitch>
				<duration>4</duration><type>whole</type>
				<lyric number="1" color="#FF0000">
					<text>a</text>
					<elision/>
					<text>b</text>
				</lyric>
			</note>
		`);
		if (!styled || !uniform) {
			throw new Error('expected two lyric chords');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
			{ documentFonts: { textFont: 'sans-serif' } },
		);
		const styledNote = makeNote('c/5', Stem.DOWN);
		translator.attach(styledNote, styled);
		const styledLyric = styledNote.getModifiers()[0] as LyricAnnotation;
		expect(styledLyric).toBeInstanceOf(LyricAnnotation);
		expect(styledLyric.getText()).toBe('f\u203Fg\u203Fh');
		expect(styledLyric.spans).toEqual([
			{
				text: 'f',
				family: 'sans-serif',
				italic: false,
				bold: false,
				scale: 1,
				color: '#FF0000',
			},
			{
				text: '\u203F',
				family: 'sans-serif',
				italic: false,
				bold: false,
				scale: 1,
				color: '#00FF00',
			},
			{
				text: 'g',
				family: "'Georgia', sans-serif",
				italic: true,
				bold: true,
				scale: 1.5,
				color: '#0000FF',
			},
			{
				text: '\u203F',
				family: 'sans-serif',
				italic: false,
				bold: false,
				scale: 1,
				color: '#FF0000',
			},
			{
				text: 'h',
				family: 'sans-serif',
				italic: false,
				bold: false,
				scale: 1,
				color: '#FF0000',
			},
		]);

		const uniformNote = makeNote('c/5', Stem.DOWN);
		translator.attach(uniformNote, uniform);
		const uniformLyric = uniformNote.getModifiers()[0] as LyricAnnotation;
		expect(uniformLyric).toBeInstanceOf(LyricAnnotation);
		expect(uniformLyric.spans).toEqual([]);
		expect(uniformLyric.color).toBe('#FF0000');
	});

	it('attaches bowing marks after open-string/harmonic circles and fermatas', () => {
		const [chord] = parseChords(`
			<note>
				<pitch><step>A</step><octave>4</octave></pitch>
				<duration>4</duration><type>quarter</type>
				<notations>
					<articulations><accent/></articulations>
					<technical><up-bow/><harmonic/></technical>
					<fermata>normal</fermata>
				</notations>
			</note>
		`);
		if (!chord) {
			throw new Error('expected chord');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);
		const note = makeNote('a/4', Stem.UP);
		translator.attach(note, chord);
		const above = note
			.getModifiers()
			.filter(
				(m): m is StaveArticulation =>
					m instanceof StaveArticulation &&
					m.getPosition() === Modifier.Position.ABOVE,
			);
		expect(above).toHaveLength(3);
		expect(above[0]?.fermata).toBe(false);
		expect(above[0]?.bowing).toBe(false);
		expect(above[1]?.fermata).toBe(true);
		expect(above[2]?.bowing).toBe(true);
	});

	it('honours explicit placement on regular articulations and strong-accent type="down"', () => {
		const [staccatoAbove, accentBelow, marcatoDown, marcatoDownAbove] =
			parseChords(`
				<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><articulations><staccato placement="above"/></articulations></notations></note>
				<note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><notations><articulations><accent placement="below"/></articulations></notations></note>
				<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><articulations><strong-accent type="down"/></articulations></notations></note>
				<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><articulations><strong-accent type="down" placement="above"/></articulations></notations></note>
			`);
		if (!staccatoAbove || !accentBelow || !marcatoDown || !marcatoDownAbove) {
			throw new Error('expected four chords');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);

		const n1 = makeNote('g/4', Stem.UP);
		translator.attach(n1, staccatoAbove);
		const m1 = n1.getModifiers()[0];
		expect(m1).toBeInstanceOf(StaveArticulation);
		expect(m1).not.toBeInstanceOf(NoteheadArticulation);
		expect(m1?.getPosition()).toBe(Modifier.Position.ABOVE);

		const n2 = makeNote('d/5', Stem.DOWN);
		translator.attach(n2, accentBelow);
		const m2 = n2.getModifiers()[0];
		expect(m2).toBeInstanceOf(StaveArticulation);
		expect(m2).not.toBeInstanceOf(NoteheadArticulation);
		expect(m2?.getPosition()).toBe(Modifier.Position.BELOW);

		const n3 = makeNote('g/4', Stem.UP);
		translator.attach(n3, marcatoDown);
		const m3 = n3.getModifiers()[0] as StaveArticulation;
		expect(m3.getPosition()).toBe(Modifier.Position.BELOW);
		expect(m3.getText()).toBe('\uE4AD');

		const n4 = makeNote('g/4', Stem.UP);
		translator.attach(n4, marcatoDownAbove);
		const m4 = n4.getModifiers()[0] as StaveArticulation;
		expect(m4.getPosition()).toBe(Modifier.Position.ABOVE);
		expect(m4.getText()).toBe('\uE4AD');
	});

	it('attaches notation bends, other-technical, woodwind holes, extended arrows, and numbered arpeggios', () => {
		const [bendChord, holeArrowChord, arpChord] = parseChords(`
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><technical><bend><bend-alter>2</bend-alter></bend><other-technical>P.M.</other-technical></technical></notations></note>
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><technical><hole><hole-type>thumb</hole-type><hole-closed location="top">half</hole-closed><hole-shape>square</hole-shape></hole><arrow><circular-arrow>clockwise</circular-arrow></arrow></technical></notations></note>
			<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><arpeggiate number="1" direction="up"/></notations></note>
			<note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><arpeggiate number="1" direction="up"/></notations></note>
			<note><chord/><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><notations><arpeggiate number="2" direction="down"/></notations></note>
			<note><chord/><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><notations><arpeggiate number="2" direction="down"/></notations></note>
		`);
		if (!bendChord || !holeArrowChord || !arpChord) {
			throw new Error('expected three chords');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);

		const n1 = makeNote('g/4', Stem.UP);
		translator.attach(n1, bendChord);
		expect(n1.getModifiers().some((m) => m instanceof TabBend)).toBe(true);
		expect(
			n1.getModifiers().some((m) => m instanceof FingeringAnnotation),
		).toBe(true);

		const n2 = makeNote('g/4', Stem.UP);
		translator.attach(n2, holeArrowChord);
		expect(n2.getModifiers().some((m) => m instanceof WoodwindHole)).toBe(true);
		expect(n2.getModifiers().some((m) => m instanceof TechnicalArrow)).toBe(
			true,
		);

		const n3 = new StaveNote({
			keys: ['c/4', 'e/4', 'c/5', 'e/5'],
			duration: 'q',
		});
		n3.setStave(new Stave(0, 0, 200));
		translator.attach(n3, arpChord);
		const arps = n3
			.getModifiers()
			.filter((m): m is UnbrokenArpeggio => m instanceof UnbrokenArpeggio);
		expect(arps.map((a) => a.number)).toEqual([1, 2]);
	});

	it('marks explicit-number arpeggios cross-staff joinable, plain unnumbered same-staff joinable, and isolates unbroken="no" strokes', () => {
		const [numbered, plain, optedOut] = parseChords(`
			<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><notations><arpeggiate number="1"/></notations></note>
			<note><chord/><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><notations><arpeggiate number="1"/></notations></note>
			<note><pitch><step>D</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><arpeggiate/></notations></note>
			<note><chord/><pitch><step>F</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><arpeggiate/></notations></note>
			<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><arpeggiate number="1" unbroken="no"/></notations></note>
			<note><chord/><pitch><step>B</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><arpeggiate number="1" unbroken="no"/></notations></note>
		`);
		if (!numbered || !plain || !optedOut) {
			throw new Error('expected three chords');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);

		const numberedNote = new StaveNote({ keys: ['c/5', 'e/5'], duration: 'q' });
		translator.attach(numberedNote, numbered);
		const numberedMod = numberedNote.getModifiers()[0];
		expect(numberedMod).toBeInstanceOf(UnbrokenArpeggio);
		expect((numberedMod as UnbrokenArpeggio).number).toBe(1);
		expect((numberedMod as UnbrokenArpeggio).joinScope).toBe('cross-staff');
		expect((numberedMod as unknown as { allVoices: boolean }).allVoices).toBe(
			false,
		);

		const plainNote = new StaveNote({ keys: ['d/4', 'f/4'], duration: 'q' });
		translator.attach(plainNote, plain);
		const plainMod = plainNote.getModifiers()[0];
		expect(plainMod).toBeInstanceOf(UnbrokenArpeggio);
		expect((plainMod as UnbrokenArpeggio).joinScope).toBe('same-staff');
		expect((plainMod as unknown as { allVoices: boolean }).allVoices).toBe(
			false,
		);

		const optedOutNote = new StaveNote({ keys: ['g/4', 'b/4'], duration: 'q' });
		translator.attach(optedOutNote, optedOut);
		const optedOutMod = optedOutNote.getModifiers()[0];
		expect(optedOutMod).not.toBeInstanceOf(UnbrokenArpeggio);
		expect((optedOutMod as unknown as { allVoices: boolean }).allVoices).toBe(
			false,
		);
	});

	it('limits a partial arpeggio to only the chord notes carrying <arpeggiate/>', () => {
		const [partialChord] = parseChords(`
			<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type></note>
			<note><chord/><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><notations><arpeggiate/></notations></note>
			<note><chord/><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><type>quarter</type><notations><arpeggiate/></notations></note>
		`);
		if (!partialChord) {
			throw new Error('expected partial arpeggio chord');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);
		const note = new StaveNote({
			keys: ['c/4', 'e/5', 'g/5'],
			duration: 'q',
		});
		note.setStave(new Stave(0, 0, 200));
		translator.attach(note, partialChord);
		const arps = note
			.getModifiers()
			.filter((m): m is UnbrokenArpeggio => m instanceof UnbrokenArpeggio);
		expect(arps).toHaveLength(1);
		expect(arps[0]?.joinScope).toBe('same-staff');
		expect(arps[0]?.getIndex()).toBe(1);
	});

	it('applies lyric@time-only prefixes, per-verse lyric-font sizing, lyric font-style/weight, and notations footnote/level', () => {
		const doc = new MDOMParser().parseFromString(`
			<score-partwise version="4.0">
				<defaults>
					<lyric-font number="1" font-size="10"/>
					<lyric-font number="2" font-size="15" font-style="italic"/>
				</defaults>
				<part-list><score-part id="P1"><part-name/></score-part></part-list>
				<part id="P1">
					<measure number="1">
						<attributes><divisions>4</divisions><clef><sign>G</sign><line>2</line></clef></attributes>
						<note>
							<pitch><step>C</step><octave>5</octave></pitch>
							<duration>4</duration><voice>1</voice><type>quarter</type>
							<notations>
								<footnote>ed.</footnote>
								<level parentheses="yes">var.</level>
							</notations>
							<lyric number="1" time-only="1"><text font-weight="bold">One</text></lyric>
							<lyric number="2" time-only="2"><text>Two</text></lyric>
						</note>
						<note>
							<pitch><step>D</step><octave>5</octave></pitch>
							<duration>4</duration><voice>1</voice><type>quarter</type>
							<lyric number="1" time-only="1"><text>more</text></lyric>
							<lyric number="2" time-only="2"><text>next</text></lyric>
						</note>
					</measure>
				</part>
			</score-partwise>
		`);
		const chords = doc.score?.parts[0]?.measures[0]?.chords ?? [];
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);
		const first = makeNote('c/5', Stem.DOWN);
		const second = makeNote('d/5', Stem.DOWN);
		const c0 = chords[0];
		const c1 = chords[1];
		if (!c0 || !c1) {
			throw new Error('expected two chords');
		}
		translator.attach(first, c0);
		translator.attach(second, c1);

		const firstLyrics = first
			.getModifiers()
			.filter((m): m is LyricAnnotation => m instanceof LyricAnnotation);
		expect(firstLyrics.map((l) => l.getText())).toEqual(['1. One', '2. Two']);
		expect(firstLyrics[1]?.textSize).toBeCloseTo(
			(firstLyrics[0]?.textSize ?? 0) * 1.5,
			2,
		);
		expect(firstLyrics[0]?.fontInfo.weight).toBe('bold');
		expect(firstLyrics[1]?.fontInfo.style).toBe('italic');

		const secondLyrics = second
			.getModifiers()
			.filter((m): m is LyricAnnotation => m instanceof LyricAnnotation);
		expect(secondLyrics.map((l) => l.getText())).toEqual(['more', 'next']);
	});

	it('attaches single-note tremolos from non-first chord notes without duplicating', () => {
		const [beamedChord, flaggedChord, duplicateChord] = parseChords(`
			<note>
				<pitch><step>A</step><octave>3</octave></pitch>
				<duration>2</duration><voice>1</voice><type>eighth</type>
				<beam number="1">begin</beam>
			</note>
			<note>
				<chord/>
				<pitch><step>D</step><octave>4</octave></pitch>
				<duration>2</duration><voice>1</voice><type>eighth</type>
				<notations><ornaments><tremolo type="single">2</tremolo></ornaments></notations>
			</note>
			<note>
				<pitch><step>F</step><octave>5</octave></pitch>
				<duration>2</duration><voice>1</voice><type>eighth</type>
			</note>
			<note>
				<chord/>
				<pitch><step>C</step><octave>6</octave></pitch>
				<duration>2</duration><voice>1</voice><type>eighth</type>
				<notations><ornaments><tremolo type="single">3</tremolo></ornaments></notations>
			</note>
			<note>
				<pitch><step>C</step><octave>4</octave></pitch>
				<duration>4</duration><voice>1</voice><type>quarter</type>
				<notations><ornaments><tremolo type="single">1</tremolo></ornaments></notations>
			</note>
			<note>
				<chord/>
				<pitch><step>E</step><octave>4</octave></pitch>
				<duration>4</duration><voice>1</voice><type>quarter</type>
				<notations><ornaments><tremolo type="single">2</tremolo></ornaments></notations>
			</note>
		`);
		if (!beamedChord || !flaggedChord || !duplicateChord) {
			throw new Error('expected three chords');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);
		const stave = new Stave(0, 0, 200);
		const beamedNote = new StaveNote({
			keys: ['a/3', 'd/4'],
			duration: '8',
			stemDirection: Stem.UP,
		});
		beamedNote.setStave(stave);
		const initialBeamedStem = beamedNote.getStemLength();
		translator.attach(beamedNote, beamedChord);

		const flaggedNote = new StaveNote({
			keys: ['f/5', 'c/6'],
			duration: '8',
			stemDirection: Stem.DOWN,
		});
		flaggedNote.setStave(stave);
		const initialFlaggedStem = flaggedNote.getStemLength();
		translator.attach(flaggedNote, flaggedChord);

		const duplicateNote = new StaveNote({
			keys: ['c/4', 'e/4'],
			duration: 'q',
			stemDirection: Stem.UP,
		});
		duplicateNote.setStave(stave);
		translator.attach(duplicateNote, duplicateChord);

		const tremolosOf = (n: StaveNote) =>
			n
				.getModifiers()
				.filter((m): m is StaveTremolo => m instanceof StaveTremolo);

		expect(tremolosOf(beamedNote).map((t) => t.strokeCount)).toEqual([2]);
		// Beamed chord leaves stem sizing to SpacedBeam rather than extending eagerly.
		expect(beamedNote.getStemLength()).toBe(initialBeamedStem);

		expect(tremolosOf(flaggedNote).map((t) => t.strokeCount)).toEqual([3]);
		// Unbeamed flagged chord with 3 strokes extends its stem.
		expect(flaggedNote.getStemLength()).toBeGreaterThan(initialFlaggedStem);

		// Duplicate <tremolo> on multiple chord members attaches only once.
		expect(tremolosOf(duplicateNote).map((t) => t.strokeCount)).toEqual([1]);
	});

	it('attaches lyrics from non-first chord notes in verse order and honors per-note print-lyric="no"', () => {
		const chords = parseChords(`
			<note>
				<pitch><step>E</step><octave>5</octave></pitch>
				<duration>4</duration><voice>1</voice><type>quarter</type>
				<lyric number="1"><text>normal</text></lyric>
			</note>
			<note>
				<chord/>
				<pitch><step>C</step><octave>5</octave></pitch>
				<duration>4</duration><voice>1</voice><type>quarter</type>
				<lyric number="3"><text>slash</text></lyric>
			</note>
			<note>
				<chord/>
				<pitch><step>A</step><octave>4</octave></pitch>
				<duration>4</duration><voice>1</voice><type>quarter</type>
				<lyric number="2"><text>triangle</text></lyric>
			</note>
			<note print-lyric="no">
				<chord/>
				<pitch><step>F</step><octave>4</octave></pitch>
				<duration>4</duration><voice>1</voice><type>quarter</type>
				<lyric number="4"><text>hidden</text></lyric>
			</note>
		`);
		const chord = chords[0];
		if (!chord) {
			throw new Error('expected one chord');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);
		const note = new StaveNote({
			keys: ['f/4', 'a/4', 'c/5', 'e/5'],
			duration: 'q',
			stemDirection: Stem.DOWN,
		});
		note.setStave(new Stave(0, 0, 200));
		translator.attach(note, chord);

		const lyrics = note
			.getModifiers()
			.filter((m): m is LyricAnnotation => m instanceof LyricAnnotation);
		expect(lyrics.map((l) => [l.verseIndex, l.getText()])).toEqual([
			[0, 'normal'],
			[1, 'triangle'],
			[2, 'slash'],
		]);
	});

	it('resolves lyric visibility precedence across note print-object, print-lyric, and lyric print-object', () => {
		const chords = parseChords(`
			<note print-object="no">
				<pitch><step>A</step><octave>5</octave></pitch>
				<duration>4</duration><voice>1</voice><type>quarter</type>
				<lyric number="1"><text>E</text></lyric>
			</note>
			<note print-object="no" print-lyric="yes">
				<pitch><step>A</step><octave>5</octave></pitch>
				<duration>4</duration><voice>1</voice><type>quarter</type>
				<lyric number="1"><text>K1</text></lyric>
				<lyric number="2" print-object="no"><text>K2</text></lyric>
				<lyric number="3"><text>K3</text></lyric>
			</note>
			<note print-lyric="no">
				<pitch><step>A</step><octave>5</octave></pitch>
				<duration>4</duration><voice>1</voice><type>quarter</type>
				<lyric number="1"><text>J1</text></lyric>
				<lyric number="2" print-object="yes"><text>J2</text></lyric>
				<lyric number="3"><text>J3</text></lyric>
			</note>
			<note print-object="no" print-lyric="no">
				<pitch><step>A</step><octave>5</octave></pitch>
				<duration>4</duration><voice>1</voice><type>quarter</type>
				<lyric number="1"><text>L1</text></lyric>
				<lyric number="2" print-object="yes"><text>L2</text></lyric>
				<lyric number="3"><text>L3</text></lyric>
			</note>
		`);
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);
		const texts = chords.map((chord) => {
			const note = makeNote('a/5', Stem.DOWN);
			translator.attach(note, chord);
			return note
				.getModifiers()
				.filter((m): m is LyricAnnotation => m instanceof LyricAnnotation)
				.map((l) => l.getText());
		});
		expect(texts).toEqual([[], ['K1', 'K3'], ['J2'], ['L2']]);
	});

	it('splits mixed above and below <fingering> elements on one note into separate labels per side', () => {
		const [mixedChord, subChord] = parseChords(`
			<note>
				<pitch><step>C</step><octave>5</octave></pitch>
				<duration>4</duration><voice>1</voice><type>quarter</type>
				<notations>
					<technical>
						<fingering placement="above">0</fingering>
						<fingering placement="above">1</fingering>
						<fingering placement="above">2</fingering>
						<fingering placement="below">3</fingering>
						<fingering placement="below">4</fingering>
						<fingering placement="below">5</fingering>
					</technical>
				</notations>
			</note>
			<note>
				<pitch><step>C</step><octave>5</octave></pitch>
				<duration>4</duration><voice>1</voice><type>quarter</type>
				<notations>
					<technical>
						<fingering placement="below">5</fingering>
						<fingering substitution="yes">4</fingering>
						<fingering alternate="yes">3</fingering>
					</technical>
				</notations>
			</note>
		`);
		if (!mixedChord || !subChord) {
			throw new Error('expected two chords');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);

		const mixedNote = makeNote('c/5', Stem.DOWN);
		translator.attach(mixedNote, mixedChord);
		const mixedMods = mixedNote
			.getModifiers()
			.filter(
				(m): m is FingeringAnnotation => m instanceof FingeringAnnotation,
			);
		expect(
			mixedMods.map((m) => ({ text: m.getText(), below: m.below })),
		).toEqual([
			{ text: '0 1 2', below: false },
			{ text: '3 4 5', below: true },
		]);

		// Unplaced substitution/alternate fingerings stay on the preceding mark's side.
		const subNote = makeNote('c/5', Stem.DOWN);
		translator.attach(subNote, subChord);
		const subMods = subNote
			.getModifiers()
			.filter(
				(m): m is FingeringAnnotation => m instanceof FingeringAnnotation,
			);
		expect(subMods.map((m) => ({ text: m.getText(), below: m.below }))).toEqual(
			[{ text: '5-4(3)', below: true }],
		);
	});

	it('stacks multiple plain <fingering> elements on a chord note vertically outward', () => {
		const [mixedChord, singleNoteChord, belowChord, subChord] = parseChords(`
			<note>
				<pitch><step>C</step><octave>5</octave></pitch>
				<duration>8</duration><voice>1</voice><type>half</type>
				<notations>
					<technical>
						<fingering>1</fingering>
						<fingering>3</fingering>
						<fingering>5</fingering>
					</technical>
				</notations>
			</note>
			<note>
				<chord/>
				<pitch><step>E</step><octave>5</octave></pitch>
				<duration>8</duration><voice>1</voice><type>half</type>
				<notations>
					<technical>
						<fingering>3</fingering>
					</technical>
				</notations>
			</note>
			<note>
				<chord/>
				<pitch><step>G</step><octave>5</octave></pitch>
				<duration>8</duration><voice>1</voice><type>half</type>
			</note>
			<note>
				<pitch><step>C</step><octave>5</octave></pitch>
				<duration>8</duration><voice>1</voice><type>half</type>
				<notations>
					<technical>
						<fingering>5</fingering>
						<fingering>3</fingering>
						<fingering>1</fingering>
					</technical>
				</notations>
			</note>
			<note>
				<chord/>
				<pitch><step>E</step><octave>5</octave></pitch>
				<duration>8</duration><voice>1</voice><type>half</type>
			</note>
			<note>
				<chord/>
				<pitch><step>G</step><octave>5</octave></pitch>
				<duration>8</duration><voice>1</voice><type>half</type>
			</note>
			<note>
				<pitch><step>C</step><octave>3</octave></pitch>
				<duration>8</duration><voice>1</voice><type>half</type>
				<notations>
					<technical>
						<fingering placement="below">5</fingering>
						<fingering placement="below">3</fingering>
						<fingering placement="below">1</fingering>
					</technical>
				</notations>
			</note>
			<note>
				<chord/>
				<pitch><step>E</step><octave>3</octave></pitch>
				<duration>8</duration><voice>1</voice><type>half</type>
			</note>
			<note>
				<chord/>
				<pitch><step>G</step><octave>3</octave></pitch>
				<duration>8</duration><voice>1</voice><type>half</type>
			</note>
			<note>
				<pitch><step>C</step><octave>5</octave></pitch>
				<duration>8</duration><voice>1</voice><type>half</type>
				<notations>
					<technical>
						<fingering>5</fingering>
						<fingering substitution="yes">4</fingering>
						<fingering alternate="yes">3</fingering>
						<fingering>1</fingering>
					</technical>
				</notations>
			</note>
			<note>
				<chord/>
				<pitch><step>E</step><octave>5</octave></pitch>
				<duration>8</duration><voice>1</voice><type>half</type>
			</note>
		`);
		if (!mixedChord || !singleNoteChord || !belowChord || !subChord) {
			throw new Error('expected four chords');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);
		const readFingerings = (staveNote: StaveNote) =>
			staveNote
				.getModifiers()
				.filter(
					(m): m is FingeringAnnotation => m instanceof FingeringAnnotation,
				)
				.map((m) => ({ text: m.getText(), below: m.below }));

		const mixedNote = new StaveNote({
			keys: ['c/5', 'e/5', 'g/5'],
			duration: 'h',
			stemDirection: Stem.DOWN,
		});
		translator.attach(mixedNote, mixedChord);
		expect(readFingerings(mixedNote)).toEqual([
			{ text: '1', below: false },
			{ text: '3', below: false },
			{ text: '5', below: false },
			{ text: '3', below: false },
		]);

		const secondNote = new StaveNote({
			keys: ['c/5', 'e/5', 'g/5'],
			duration: 'h',
			stemDirection: Stem.DOWN,
		});
		translator.attach(secondNote, singleNoteChord);
		expect(readFingerings(secondNote)).toEqual([
			{ text: '5', below: false },
			{ text: '3', below: false },
			{ text: '1', below: false },
		]);

		const belowNote = new StaveNote({
			keys: ['c/3', 'e/3', 'g/3'],
			duration: 'h',
			stemDirection: Stem.UP,
		});
		translator.attach(belowNote, belowChord);
		expect(readFingerings(belowNote)).toEqual([
			{ text: '1', below: true },
			{ text: '3', below: true },
			{ text: '5', below: true },
		]);

		const subNote = new StaveNote({
			keys: ['c/5', 'e/5'],
			duration: 'h',
			stemDirection: Stem.DOWN,
		});
		translator.attach(subNote, subChord);
		expect(readFingerings(subNote)).toEqual([
			{ text: '5-4(3)', below: false },
			{ text: '1', below: false },
		]);
	});

	it('honors placement="above" on lyrics and indexes above and below verses independently', () => {
		const [chord] = parseChords(`
			<note>
				<pitch><step>E</step><octave>5</octave></pitch>
				<duration>4</duration><voice>1</voice><type>quarter</type>
				<lyric number="1" placement="above"><syllabic>single</syllabic><text>Above</text></lyric>
				<lyric number="2"><syllabic>single</syllabic><text>Below</text></lyric>
			</note>
		`);
		if (!chord) {
			throw new Error('expected one chord');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);
		const note = makeNote('e/5', Stem.UP);
		translator.attach(note, chord);

		const lyrics = note
			.getModifiers()
			.filter((m): m is LyricAnnotation => m instanceof LyricAnnotation);
		expect(
			lyrics.map((l) => ({
				text: l.getText(),
				placement: l.placement,
				verseIndex: l.verseIndex,
			})),
		).toEqual([
			{ text: 'Above', placement: 'above', verseIndex: 0 },
			{ text: 'Below', placement: 'below', verseIndex: 0 },
		]);
	});

	it('attaches lyrics on rest notes while still ignoring print-lyric="no"', () => {
		const [restWithLyric, hiddenLyricRest] = parseChords(`
			<note>
				<rest/>
				<duration>4</duration><voice>1</voice><type>quarter</type>
				<lyric number="1"><text>C</text></lyric>
			</note>
			<note print-lyric="no">
				<rest/>
				<duration>4</duration><voice>1</voice><type>quarter</type>
				<lyric number="1"><text>hidden</text></lyric>
			</note>
		`);
		if (!restWithLyric || !hiddenLyricRest) {
			throw new Error('expected two rest chords');
		}
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);
		const restNote = new StaveNote({ keys: ['b/4'], duration: 'qr' });
		translator.attachRest(restNote, restWithLyric);
		const lyrics = restNote
			.getModifiers()
			.filter((m): m is LyricAnnotation => m instanceof LyricAnnotation);
		expect(lyrics.map((l) => l.getText())).toEqual(['C']);

		const hiddenNote = new StaveNote({ keys: ['b/4'], duration: 'qr' });
		translator.attachRest(hiddenNote, hiddenLyricRest);
		expect(
			hiddenNote.getModifiers().filter((m) => m instanceof LyricAnnotation),
		).toHaveLength(0);
	});

	it('resolves lyric extendColor from <extend color>, falling back to <lyric color> or null', () => {
		const chords = parseChords(`
			<note>
				<pitch><step>C</step><octave>5</octave></pitch>
				<duration>4</duration><voice>1</voice><type>quarter</type>
				<lyric number="1" color="#0000FF">
					<syllabic>single</syllabic><text>red</text><extend type="start" color="#FF0000"/>
				</lyric>
			</note>
			<note>
				<pitch><step>D</step><octave>5</octave></pitch>
				<duration>4</duration><voice>1</voice><type>quarter</type>
				<lyric number="1" color="#0066CC">
					<syllabic>single</syllabic><text>blue</text><extend/>
				</lyric>
			</note>
			<note>
				<pitch><step>E</step><octave>5</octave></pitch>
				<duration>4</duration><voice>1</voice><type>quarter</type>
				<lyric number="1">
					<syllabic>single</syllabic><text color="#00AA00">plain</text><extend/>
				</lyric>
			</note>
		`);
		const translator = new NotationTranslator(
			new ScoreReader(new DynamicGlyphs()),
		);
		const colors = chords.map((chord) => {
			const note = makeNote('c/5', Stem.DOWN);
			translator.attach(note, chord);
			const lyric = note
				.getModifiers()
				.find((m): m is LyricAnnotation => m instanceof LyricAnnotation);
			return { text: lyric?.color, extend: lyric?.extendColor };
		});
		expect(colors).toEqual([
			{ text: '#0000FF', extend: '#FF0000' },
			{ text: '#0066CC', extend: '#0066CC' },
			{ text: '#00AA00', extend: null },
		]);
	});
});

function parseChords(notesXml: string): Chord[] {
	const doc = new MDOMParser().parseFromString(`
		<score-partwise version="4.0">
			<part-list><score-part id="P1"><part-name/></score-part></part-list>
			<part id="P1">
				<measure number="1">
					<attributes><divisions>4</divisions><clef><sign>G</sign><line>2</line></clef></attributes>
					${notesXml}
				</measure>
			</part>
		</score-partwise>
	`);
	const measure = doc.score?.parts[0]?.measures[0];
	if (!measure) {
		throw new Error('expected measure');
	}
	return measure.chords;
}

function makeNote(
	key: string,
	stemDirection: number,
	stave = new Stave(0, 0, 200),
): StaveNote {
	const note = new StaveNote({ keys: [key], duration: 'q', stemDirection });
	note.setStave(stave);
	return note;
}
