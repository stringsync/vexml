import { beforeEach, describe, expect, it } from 'bun:test';
import {
	Accidental,
	Beam,
	CanvasContext,
	Formatter,
	Modifier,
	Stave,
	StaveNote,
	Voice,
} from 'vexflow/core';
import { Appearance } from './appearance';
import {
	SLUR_ACCIDENTAL_GAP,
	SLUR_FERMATA_GAP,
	SLUR_FLAG_GAP,
} from './constants';
import { FakePaintProbe } from './fake-paint-probe';
import { PaintContext } from './paint-context';
import { PaintList } from './paint-list';
import { ProbeTextCanvas } from './probe-text-canvas';
import { SlurBow } from './slur-bow';
import { SlurCurveFactory } from './slur-curve-factory';
import { SlurObstacles } from './slur-obstacles';
import { SlurShape } from './slur-shape';
import { StaveArticulation } from './stave-articulation';

describe('SlurShape interior fermata clearance', () => {
	let ctx: CanvasContext;

	beforeEach(() => {
		new ProbeTextCanvas(new FakePaintProbe()).install();
		ctx = new CanvasContext(
			new PaintContext(
				new PaintList(),
				new FakePaintProbe(),
				null,
			) as unknown as CanvasRenderingContext2D,
		);
	});

	it('arches cleanly above an interior upright fermata even on a compact slur', () => {
		const stave = new Stave(10, 40, 120);
		stave.setContext(ctx).draw();
		const n1 = new StaveNote({
			keys: ['d/5'],
			duration: 'q',
			stemDirection: -1,
		});
		const n2 = new StaveNote({
			keys: ['f/5'],
			duration: 'h',
			stemDirection: -1,
		});
		const n3 = new StaveNote({
			keys: ['e/5'],
			duration: 'q',
			stemDirection: -1,
		});
		const fermata = new StaveArticulation('a@a')
			.markFermata()
			.setPosition(Modifier.Position.ABOVE);
		n2.addModifier(fermata);
		const voice = new Voice({ numBeats: 4, beatValue: 4 }).addTickables([
			n1,
			n2,
			n3,
		]);
		new Formatter().joinVoices([voice]).format([voice], 90);
		voice.draw(ctx, stave);

		const obstacles = new SlurObstacles();
		const bow = new SlurBow(obstacles, {
			from: n1,
			to: n3,
			isGrace: false,
			crossStave: false,
			mayGhost: false,
			bulgeUp: true,
			ghost: false,
			tiedFrom: false,
			tiedTo: false,
		});
		const chord = {
			xL: n1.getAbsoluteX(),
			xR: n3.getAbsoluteX(),
			yL: bow.endpointY(n1),
			yR: bow.endpointY(n3),
		};
		const shape = new SlurShape(bow, [n1, n2, n3], chord);
		const box = fermata.getBoundingBox();
		const minClearance = Math.min(
			...[0.25, 0.5, 0.75].map((f) => {
				const x = box.getX() + f * box.getW();
				const s = (x - chord.xL) / (chord.xR - chord.xL);
				const chordY = chord.yL + s * (chord.yR - chord.yL);
				return box.getY() - (chordY - shape.riseAt(s));
			}),
		);
		expect(minClearance).toBeGreaterThanOrEqual(SLUR_FERMATA_GAP - 0.1);
		expect(shape.blocked).toBe(false);
	});

	it('arches cleanly below an interior inverted fermata on a below-stave slur', () => {
		const stave = new Stave(10, 40, 120);
		stave.setContext(ctx).draw();
		const n1 = new StaveNote({
			keys: ['f/4'],
			duration: 'q',
			stemDirection: 1,
		});
		const n2 = new StaveNote({
			keys: ['d/4'],
			duration: 'h',
			stemDirection: 1,
		});
		const n3 = new StaveNote({
			keys: ['e/4'],
			duration: 'q',
			stemDirection: 1,
		});
		const fermata = new StaveArticulation('a@u')
			.markFermata()
			.setPosition(Modifier.Position.BELOW);
		n2.addModifier(fermata);
		const voice = new Voice({ numBeats: 4, beatValue: 4 }).addTickables([
			n1,
			n2,
			n3,
		]);
		new Formatter().joinVoices([voice]).format([voice], 90);
		voice.draw(ctx, stave);

		const obstacles = new SlurObstacles();
		const bow = new SlurBow(obstacles, {
			from: n1,
			to: n3,
			isGrace: false,
			crossStave: false,
			mayGhost: false,
			bulgeUp: false,
			ghost: false,
			tiedFrom: false,
			tiedTo: false,
		});
		const chord = {
			xL: n1.getAbsoluteX(),
			xR: n3.getAbsoluteX(),
			yL: bow.endpointY(n1),
			yR: bow.endpointY(n3),
		};
		const shape = new SlurShape(bow, [n1, n2, n3], chord);
		const box = fermata.getBoundingBox();
		const fermataBottom = box.getY() + box.getH();
		const minClearance = Math.min(
			...[0.25, 0.5, 0.75].map((f) => {
				const x = box.getX() + f * box.getW();
				const s = (x - chord.xL) / (chord.xR - chord.xL);
				const chordY = chord.yL + s * (chord.yR - chord.yL);
				return chordY + shape.riseAt(s) - fermataBottom;
			}),
		);
		expect(minClearance).toBeGreaterThanOrEqual(SLUR_FERMATA_GAP - 0.1);
		expect(shape.blocked).toBe(false);
	});
});

describe('SlurShape interior upward flag clearance', () => {
	let ctx: CanvasContext;

	beforeEach(() => {
		new ProbeTextCanvas(new FakePaintProbe()).install();
		ctx = new CanvasContext(
			new PaintContext(
				new PaintList(),
				new FakePaintProbe(),
				null,
			) as unknown as CanvasRenderingContext2D,
		);
	});

	it('arches cleanly above an intermediate upward eighth-note flag on a compact slur', () => {
		const stave = new Stave(10, 40, 100);
		stave.setContext(ctx).draw();
		const n1 = new StaveNote({
			keys: ['c/5'],
			duration: '8',
			stemDirection: -1,
		});
		const n2 = new StaveNote({
			keys: ['a/4'],
			duration: '8',
			stemDirection: 1,
		});
		const n3 = new StaveNote({
			keys: ['c/5'],
			duration: '8',
			stemDirection: -1,
		});
		const voice = new Voice({ numBeats: 3, beatValue: 8 }).addTickables([
			n1,
			n2,
			n3,
		]);
		new Formatter().joinVoices([voice]).format([voice], 70);
		voice.draw(ctx, stave);

		const obstacles = new SlurObstacles();
		const bow = new SlurBow(obstacles, {
			from: n1,
			to: n3,
			isGrace: false,
			crossStave: false,
			mayGhost: false,
			bulgeUp: true,
			ghost: false,
			tiedFrom: false,
			tiedTo: false,
		});
		const chord = {
			xL: n1.getAbsoluteX(),
			xR: n3.getAbsoluteX(),
			yL: bow.endpointY(n1),
			yR: bow.endpointY(n3),
		};
		const shape = new SlurShape(bow, [n1, n2, n3], chord);
		const flag = obstacles.upwardFlagSpan(n2);
		expect(flag).not.toBeNull();
		const flagWidth = (flag?.right ?? 0) - (flag?.left ?? 0);
		const minClearance = Math.min(
			...[0, 0.35].map((f) => {
				const x = (flag?.left ?? 0) + f * flagWidth;
				const s = (x - chord.xL) / (chord.xR - chord.xL);
				const chordY = chord.yL + s * (chord.yR - chord.yL);
				return (flag?.top ?? 0) - (chordY - shape.riseAt(s));
			}),
		);
		expect(minClearance).toBeGreaterThanOrEqual(SLUR_FLAG_GAP - 0.1);
		expect(shape.blocked).toBe(false);
	});
});

describe('SlurShape interior accidental clearance', () => {
	let ctx: CanvasContext;

	beforeEach(() => {
		new ProbeTextCanvas(new FakePaintProbe()).install();
		ctx = new CanvasContext(
			new PaintContext(
				new PaintList(),
				new FakePaintProbe(),
				null,
			) as unknown as CanvasRenderingContext2D,
		);
	});

	it('clears the left edge of an interior flat on an ascending slur', () => {
		const stave = new Stave(10, 40, 300).addClef('bass');
		stave.setContext(ctx).draw();
		const note = (key: string, acc?: string) => {
			const n = new StaveNote({
				keys: [key],
				duration: '8',
				clef: 'bass',
				stemDirection: -1,
			});
			if (acc) {
				n.addModifier(new Accidental(acc));
			}
			return n;
		};
		const notes = [
			note('a/2'),
			note('f/3', 'b'),
			note('g/3', 'n'),
			note('a/3'),
			note('c/4'),
			note('e/4'),
		];
		const voice = new Voice({ numBeats: 6, beatValue: 8 }).addTickables(notes);
		new Formatter().joinVoices([voice]).format([voice], 220);
		voice.draw(ctx, stave);

		const obstacles = new SlurObstacles();
		const [from, flatNote, , , , to] = notes;
		if (!from || !flatNote || !to) {
			throw new Error('expected six notes');
		}
		const bow = new SlurBow(obstacles, {
			from,
			to,
			isGrace: false,
			crossStave: false,
			mayGhost: false,
			bulgeUp: true,
			ghost: false,
			tiedFrom: false,
			tiedTo: false,
		});
		const chord = {
			xL: from.getAbsoluteX(),
			xR: to.getAbsoluteX(),
			yL: bow.endpointY(from),
			yR: bow.endpointY(to),
		};
		const shape = new SlurShape(bow, notes, chord);
		const box = obstacles.accidentalBoxes(flatNote)[0];
		expect(box).toBeDefined();
		if (!box) {
			return;
		}
		const minClearance = Math.min(
			...[0, 0.5, 1].map((f) => {
				const x = box.getX() + f * box.getW();
				const s = (x - chord.xL) / (chord.xR - chord.xL);
				const chordY = chord.yL + s * (chord.yR - chord.yL);
				return box.getY() - (chordY - shape.riseAt(s));
			}),
		);
		expect(SLUR_ACCIDENTAL_GAP).toBeGreaterThanOrEqual(4);
		expect(minClearance).toBeGreaterThanOrEqual(SLUR_ACCIDENTAL_GAP - 0.1);
		expect(shape.blocked).toBe(false);
	});

	it('clears the edges of an interior accidental on a below-stave descending slur', () => {
		const stave = new Stave(10, 40, 300).addClef('treble');
		stave.setContext(ctx).draw();
		const note = (key: string, acc?: string) => {
			const n = new StaveNote({
				keys: [key],
				duration: '8',
				clef: 'treble',
				stemDirection: 1,
			});
			if (acc) {
				n.addModifier(new Accidental(acc));
			}
			return n;
		};
		const notes = [
			note('e/5'),
			note('g/4', 'n'),
			note('f/4', 'b'),
			note('e/4'),
			note('c/4'),
			note('a/3'),
		];
		const voice = new Voice({ numBeats: 6, beatValue: 8 }).addTickables(notes);
		new Formatter().joinVoices([voice]).format([voice], 220);
		voice.draw(ctx, stave);

		const obstacles = new SlurObstacles();
		const [from, accNote, , , , to] = notes;
		if (!from || !accNote || !to) {
			throw new Error('expected six notes');
		}
		const bow = new SlurBow(obstacles, {
			from,
			to,
			isGrace: false,
			crossStave: false,
			mayGhost: false,
			bulgeUp: false,
			ghost: false,
			tiedFrom: false,
			tiedTo: false,
		});
		const chord = {
			xL: from.getAbsoluteX(),
			xR: to.getAbsoluteX(),
			yL: bow.endpointY(from),
			yR: bow.endpointY(to),
		};
		const shape = new SlurShape(bow, notes, chord);
		const box = obstacles.accidentalBoxes(accNote)[0];
		expect(box).toBeDefined();
		if (!box) {
			return;
		}
		const accBottom = box.getY() + box.getH();
		const minClearance = Math.min(
			...[0, 0.5, 1].map((f) => {
				const x = box.getX() + f * box.getW();
				const s = (x - chord.xL) / (chord.xR - chord.xL);
				const chordY = chord.yL + s * (chord.yR - chord.yL);
				return chordY + shape.riseAt(s) - accBottom;
			}),
		);
		expect(minClearance).toBeGreaterThanOrEqual(SLUR_ACCIDENTAL_GAP - 0.1);
		expect(shape.blocked).toBe(false);
	});

	it('does not lift endpoints when an interior accidental sits well below the arc', () => {
		const stave = new Stave(10, 40, 200).addClef('treble');
		stave.setContext(ctx).draw();
		const n1 = new StaveNote({
			keys: ['d/5'],
			duration: 'q',
			stemDirection: -1,
		});
		const n2 = new StaveNote({
			keys: ['f/4'],
			duration: 'q',
			stemDirection: -1,
		});
		n2.addModifier(new Accidental('b'));
		const n3 = new StaveNote({
			keys: ['d/5'],
			duration: 'q',
			stemDirection: -1,
		});
		const voice = new Voice({ numBeats: 3, beatValue: 4 }).addTickables([
			n1,
			n2,
			n3,
		]);
		new Formatter().joinVoices([voice]).format([voice], 140);
		voice.draw(ctx, stave);

		const obstacles = new SlurObstacles();
		const bow = new SlurBow(obstacles, {
			from: n1,
			to: n3,
			isGrace: false,
			crossStave: false,
			mayGhost: false,
			bulgeUp: true,
			ghost: false,
			tiedFrom: false,
			tiedTo: false,
		});
		const chord = {
			xL: n1.getAbsoluteX(),
			xR: n3.getAbsoluteX(),
			yL: bow.endpointY(n1),
			yR: bow.endpointY(n3),
		};
		const shape = new SlurShape(bow, [n1, n2, n3], chord);
		expect(shape.yShift).toBe(bow.baseYShift);
		expect(shape.blocked).toBe(false);
	});
});

describe('compressed cross-staff slur geometry', () => {
	let ctx: CanvasContext;

	beforeEach(() => {
		new ProbeTextCanvas(new FakePaintProbe()).install();
		ctx = new CanvasContext(
			new PaintContext(
				new PaintList(),
				new FakePaintProbe(),
				null,
			) as unknown as CanvasRenderingContext2D,
		);
	});

	it('bounds cpY and control-point horizontal lean on compressed cross-staff beamed slurs in both orientations', () => {
		const treble = new Stave(10, 40, 120).addClef('treble');
		const bass = new Stave(10, 155, 120).addClef('bass');
		treble.setContext(ctx).draw();
		bass.setContext(ctx).draw();

		const makeCrossNote = (
			stave: Stave,
			key: string,
			clef: string,
			stemDirection: number,
		) =>
			new StaveNote({
				keys: [key],
				clef,
				duration: '8',
				stemDirection,
			}).setStave(stave);

		const n1 = makeCrossNote(treble, 'c/5', 'treble', -1);
		const n2 = makeCrossNote(bass, 'g/3', 'bass', 1);
		const n3 = makeCrossNote(bass, 'c/3', 'bass', 1);
		const beam = new Beam([n1, n2, n3]);
		const voice = new Voice({ numBeats: 3, beatValue: 8 }).addTickables([
			n1,
			n2,
			n3,
		]);
		// Compress horizontally to ~35px across a ~115px vertical cross-staff drop.
		new Formatter().joinVoices([voice]).format([voice], 35);
		voice.draw(ctx, treble);
		n2.setStave(bass);
		n3.setStave(bass);
		beam.setContext(ctx);

		const factory = new SlurCurveFactory(Appearance.NONE);
		const obstacles = new SlurObstacles();

		const measure = (bulgeUp: boolean) => {
			const from = bulgeUp ? n3 : n1;
			const to = bulgeUp ? n1 : n3;
			const bow = new SlurBow(obstacles, {
				from,
				to,
				isGrace: false,
				crossStave: true,
				mayGhost: false,
				bulgeUp,
				ghost: false,
				tiedFrom: false,
				tiedTo: false,
			});
			const chord = {
				xL: Math.min(from.getAbsoluteX(), to.getAbsoluteX()),
				xR: Math.max(from.getAbsoluteX(), to.getAbsoluteX()),
				yL: bow.endpointY(from),
				yR: bow.endpointY(to),
			};
			const width = chord.xR - chord.xL;
			const shape = new SlurShape(bow, [n1, n2, n3], chord);
			const built = factory.create(bow, {} as never, {
				from,
				to,
				openX: undefined,
				shape,
			});
			const cps = built.curve.renderOptions.cps;
			return {
				width,
				cpY: shape.cpY,
				cp0x: Math.abs(cps[0]?.x ?? Infinity),
				cp1x: Math.abs(cps[1]?.x ?? Infinity),
			};
		};

		const down = measure(false);
		const up = measure(true);
		// Cross-staff cpY stays bounded relative to horizontal width rather than growing with full hypot.
		expect(down.cpY).toBeLessThanOrEqual(down.width * 0.5 + 0.01);
		expect(up.cpY).toBeLessThanOrEqual(up.width * 0.5 + 0.01);
		// Unit-normal clamped lean prevents sideways circular loops (previously ~150px).
		expect(down.cp0x).toBeLessThanOrEqual(down.width * 0.75 + 0.01);
		expect(down.cp1x).toBeLessThanOrEqual(down.width * 0.75 + 0.01);
		expect(up.cp0x).toBeLessThanOrEqual(up.width * 0.75 + 0.01);
		expect(up.cp1x).toBeLessThanOrEqual(up.width * 0.75 + 0.01);
	});

	it('falls back to the bulge-side stem tip with tight beam attachment on steep cross-staff shared-beam slurs in both orientations, while keeping wide slurs on noteheads', () => {
		const buildPair = (formatWidth: number) => {
			const treble = new Stave(10, 40, Math.max(120, formatWidth + 80)).addClef(
				'treble',
			);
			const bass = new Stave(10, 155, Math.max(120, formatWidth + 80)).addClef(
				'bass',
			);
			treble.setContext(ctx).draw();
			bass.setContext(ctx).draw();
			const n1 = new StaveNote({
				keys: ['c/5'],
				clef: 'treble',
				duration: '8',
				stemDirection: -1,
			}).setStave(treble);
			const n2 = new StaveNote({
				keys: ['g/3'],
				clef: 'bass',
				duration: '8',
				stemDirection: 1,
			}).setStave(bass);
			const n3 = new StaveNote({
				keys: ['c/3'],
				clef: 'bass',
				duration: '8',
				stemDirection: 1,
			}).setStave(bass);
			const beam = new Beam([n1, n2, n3]);
			const voice = new Voice({ numBeats: 3, beatValue: 8 }).addTickables([
				n1,
				n2,
				n3,
			]);
			new Formatter().joinVoices([voice]).format([voice], formatWidth);
			voice.draw(ctx, treble);
			n2.setStave(bass);
			n3.setStave(bass);
			beam.setContext(ctx);
			return { n1, n3 };
		};

		const obstacles = new SlurObstacles();
		const steep = buildPair(35);
		// Descending steep cross-staff beam (bulgeUp=false): n1 has down-stem toward bow.
		const downBow = new SlurBow(obstacles, {
			from: steep.n1,
			to: steep.n3,
			isGrace: false,
			crossStave: true,
			mayGhost: false,
			bulgeUp: false,
			ghost: false,
			tiedFrom: false,
			tiedTo: false,
		});
		expect(downBow.atStemTip(steep.n1)).toBe(true);
		expect(downBow.atStemTip(steep.n3)).toBe(false);
		expect(downBow.endpointY(steep.n1)).toBe(
			steep.n1.getStemExtents().topY - 6,
		);

		const upBow = new SlurBow(obstacles, {
			from: steep.n3,
			to: steep.n1,
			isGrace: false,
			crossStave: true,
			mayGhost: false,
			bulgeUp: true,
			ghost: false,
			tiedFrom: false,
			tiedTo: false,
		});
		expect(upBow.atStemTip(steep.n3)).toBe(true);
		expect(upBow.atStemTip(steep.n1)).toBe(false);
		expect(upBow.endpointY(steep.n3)).toBe(steep.n3.getStemExtents().topY + 6);

		// Control: wide cross-staff shared-beam slur (width >= |dy|) keeps notehead anchors.
		const wide = buildPair(260);
		const wideBow = new SlurBow(obstacles, {
			from: wide.n1,
			to: wide.n3,
			isGrace: false,
			crossStave: true,
			mayGhost: false,
			bulgeUp: false,
			ghost: false,
			tiedFrom: false,
			tiedTo: false,
		});
		expect(wideBow.atStemTip(wide.n1)).toBe(false);
		expect(wideBow.atStemTip(wide.n3)).toBe(false);
	});
});
