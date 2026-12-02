import { describe, expect, it } from 'bun:test';
import { Position, Rect } from 'core/geometry';
import { ColorStyle } from './color-style';
import { DefaultDecoration } from './default-decoration';
import { FakeDecoratable, NOTEHEAD } from './fake-decoratable';
import { FakeLayerHost } from './fake-layer-host';
import { HaloStyle } from './halo-style';
import { renderedScore } from './render-harness';

describe('DefaultDecoration', () => {
	it('the overlay layer is created lazily, on the first decoration', () => {
		const host = new FakeLayerHost();
		const colors = new DefaultDecoration(host, new ColorStyle());
		expect(host.created).toHaveLength(0);
		colors.set(
			new FakeDecoratable(new Rect(0, 0, 12, 10), NOTEHEAD),
			'#2962ff',
		);
		expect(host.created).toHaveLength(1);
	});

	it('a color stamps the notehead glyph in the color and reports has()', () => {
		const host = new FakeLayerHost();
		const colors = new DefaultDecoration(host, new ColorStyle());
		const target = new FakeDecoratable(new Rect(10, 10, 12, 10), NOTEHEAD);
		colors.set(target, '#2962ff');
		expect(colors.has(target)).toBe(true);
		// The exact glyph (text + font) vexflow drew, replayed in the chosen color.
		expect(host.marks('content')).toEqual(['text:q:#2962ff:30px Bravura']);
	});

	it('a glyph-less target (a rest) falls back to a filled ellipse', () => {
		const host = new FakeLayerHost();
		const colors = new DefaultDecoration(host, new ColorStyle());
		colors.set(new FakeDecoratable(new Rect(0, 0, 12, 10), null), '#2962ff');
		expect(host.marks('content')).toEqual(['fill:ellipse:#2962ff']);
	});

	it('set(null) clears the decoration, drawing nothing', () => {
		const host = new FakeLayerHost();
		const colors = new DefaultDecoration(host, new ColorStyle());
		const target = new FakeDecoratable(new Rect(0, 0, 12, 10), NOTEHEAD);
		colors.set(target, '#ff0000');
		colors.set(target, null);
		expect(colors.has(target)).toBe(false);
		expect(host.ops('content').at(-1)).toBe('clear');
		expect(host.marks('content')).toEqual([]);
	});

	it('the halo draws on a background layer in its color, behind the color layer', () => {
		const host = new FakeLayerHost();
		const colors = new DefaultDecoration(host, new ColorStyle());
		const halos = new DefaultDecoration(host, new HaloStyle());
		const target = new FakeDecoratable(new Rect(0, 0, 12, 10), NOTEHEAD);
		colors.set(target, '#2962ff');
		halos.set(target, 'rgba(41, 98, 255, 0.35)');
		// The color stamps the notehead on the content (over) layer; the halo fills its circle on the
		// background (behind) layer in the chosen color.
		expect(host.marks('content')).toEqual(['text:q:#2962ff:30px Bravura']);
		expect(host.marks('background')).toEqual([
			'fill:arc:rgba(41, 98, 255, 0.35)',
		]);
	});

	it('a halo set(null) removes it', () => {
		const host = new FakeLayerHost();
		const halos = new DefaultDecoration(host, new HaloStyle());
		const target = new FakeDecoratable(new Rect(0, 0, 12, 10), NOTEHEAD);
		halos.set(target, 'rgba(41, 98, 255, 0.35)');
		expect(halos.has(target)).toBe(true);
		halos.set(target, null);
		expect(halos.has(target)).toBe(false);
		expect(host.marks('background')).toEqual([]);
	});

	it('a repaint redraws neighbors whose bounds overlap the changed region', () => {
		const host = new FakeLayerHost();
		const colors = new DefaultDecoration(host, new ColorStyle());
		colors.set(
			new FakeDecoratable(new Rect(0, 0, 12, 10), NOTEHEAD),
			'#111111',
		);
		colors.set(
			new FakeDecoratable(new Rect(20, 0, 12, 10), NOTEHEAD),
			'#222222',
		);
		// The rects nearly touch, so clearing the second's padded region requires restamping the
		// first; otherwise its edge pixels would be wiped.
		expect(host.marks('content')).toEqual([
			'text:q:#111111:30px Bravura',
			'text:q:#222222:30px Bravura',
		]);
	});

	it('a repaint leaves decorations outside the changed region untouched', () => {
		const host = new FakeLayerHost();
		const colors = new DefaultDecoration(host, new ColorStyle());
		colors.set(
			new FakeDecoratable(new Rect(0, 0, 12, 10), NOTEHEAD),
			'#111111',
		);
		colors.set(
			new FakeDecoratable(new Rect(500, 0, 12, 10), NOTEHEAD),
			'#222222',
		);
		// The distant first decoration's pixels aren't in the cleared region, so it isn't redrawn.
		expect(host.marks('content')).toEqual(['text:q:#222222:30px Bravura']);
	});

	it('an off() while already off is a no-op that draws no layer and paints nothing', () => {
		const host = new FakeLayerHost();
		const colors = new DefaultDecoration(host, new ColorStyle());
		colors.set(new FakeDecoratable(new Rect(0, 0, 12, 10), NOTEHEAD), null);
		expect(host.created).toHaveLength(0);
	});

	it('dispose disposes the layer and clears state', () => {
		const host = new FakeLayerHost();
		const colors = new DefaultDecoration(host, new ColorStyle());
		const halos = new DefaultDecoration(host, new HaloStyle());
		const target = new FakeDecoratable(new Rect(0, 0, 12, 10), NOTEHEAD);
		colors.set(target, '#2962ff');
		halos.set(target, 'rgba(41, 98, 255, 0.35)');
		const content = host.layer('content');
		const background = host.layer('background');
		colors.dispose();
		halos.dispose();
		expect(content?.disposed).toBe(true);
		expect(background?.disposed).toBe(true);
		expect(colors.has(target)).toBe(false);
		expect(halos.has(target)).toBe(false);
	});

	it('ColorStyle paints and clears a note accidental alongside its notehead while HaloStyle stays on the notehead', async () => {
		const { score } = await renderedScore('accidentals.musicxml');
		const note = score.getElements().notes()[0];
		if (!note) {
			throw new Error('missing note');
		}
		const host = new FakeLayerHost();
		const colors = new DefaultDecoration(host, new ColorStyle());
		const halos = new DefaultDecoration(host, new HaloStyle());

		colors.set(note, '#e11d48');
		halos.set(note, 'rgba(225, 29, 72, 0.2)');

		const content = host.layer('content')?.recording;
		const background = host.layer('background')?.recording;
		const textOps = content?.ops.filter((op) => op.startsWith('text:')) ?? [];
		expect(textOps).toHaveLength(2);
		expect(background?.arcs).toEqual([
			{
				x: note.rect.x + note.rect.w / 2,
				y: note.rect.y + note.rect.h / 2,
			},
		]);

		const accidentalPos = content?.textPositions[1];
		if (!accidentalPos) {
			throw new Error('missing accidental stamp');
		}
		expect(accidentalPos.x).toBeLessThan(note.rect.x);

		colors.set(note, null);
		expect(
			content?.clears.some(({ x, y, w, h }) =>
				new Rect(x, y, w, h).contains(
					new Position(accidentalPos.x, accidentalPos.y),
				),
			),
		).toBe(true);
	});
});
