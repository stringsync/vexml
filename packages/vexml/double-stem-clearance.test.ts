import { describe, expect, it } from 'bun:test';
import { MDOMParser } from '@stringsync/mdom';
import { Stave, Stem, TickContext } from 'vexflow/core';
import { renderedScore } from './render-harness';
import { VexmlStaveNote } from './vexml-stave-note';

describe('double-stem clearance', () => {
	it('drops below-staff lyrics on low double-stem notes to clear the downward stem', async () => {
		const dbl = await renderMarkings(
			score(
				note('G', 4, 'double', { text: 'dai' }) +
					note('E', 4, 'double', { text: 'low' }),
			),
		);
		const down = await renderMarkings(
			score(
				note('G', 4, 'down', { text: 'dai' }) +
					note('E', 4, 'down', { text: 'low' }),
			),
		);
		const up = await renderMarkings(
			score(
				note('G', 4, 'up', { text: 'dai' }) +
					note('E', 4, 'up', { text: 'low' }),
			),
		);

		const dblDrop = (dbl.lyrics[0]?.rect.y ?? 0) - dbl.stave.bottom;
		const downDrop = (down.lyrics[0]?.rect.y ?? 0) - down.stave.bottom;
		const upDrop = (up.lyrics[0]?.rect.y ?? 0) - up.stave.bottom;
		expect(dblDrop).toBeGreaterThan(upDrop + 10);
		expect(dblDrop).toBeCloseTo(downDrop, 1);
	});

	it('drops below-staff dynamics and words on low double-stem notes to clear the downward stem', async () => {
		const body = (stem: 'double' | 'down' | 'up') =>
			`<direction placement="below"><direction-type><dynamics><f/></dynamics></direction-type></direction>` +
			note('E', 4, stem) +
			`<direction placement="below"><direction-type><words>dolce</words></direction-type></direction>` +
			note('E', 4, stem);

		const dbl = await renderMarkings(score(body('double')));
		const down = await renderMarkings(score(body('down')));
		const up = await renderMarkings(score(body('up')));

		const dblDynDrop = (dbl.dynamics[0]?.rect.y ?? 0) - dbl.stave.bottom;
		const downDynDrop = (down.dynamics[0]?.rect.y ?? 0) - down.stave.bottom;
		const upDynDrop = (up.dynamics[0]?.rect.y ?? 0) - up.stave.bottom;
		expect(dblDynDrop).toBeGreaterThan(upDynDrop + 10);
		expect(dblDynDrop).toBeCloseTo(downDynDrop, 1);

		const dblWordDrop = (dbl.texts[0]?.rect.y ?? 0) - dbl.stave.bottom;
		const downWordDrop = (down.texts[0]?.rect.y ?? 0) - down.stave.bottom;
		const upWordDrop = (up.texts[0]?.rect.y ?? 0) - up.stave.bottom;
		expect(dblWordDrop).toBeGreaterThan(upWordDrop + 10);
		expect(dblWordDrop).toBeCloseTo(downWordDrop, 1);
	});

	it('lifts above-staff lyrics, dynamics and words on high double-stem notes to clear the upward stem', async () => {
		const body = (stem: 'double' | 'down' | 'up') =>
			`<direction placement="above"><direction-type><dynamics><f/></dynamics></direction-type></direction>` +
			note('F', 5, stem, { text: 'high', placement: 'above' }) +
			`<direction placement="above"><direction-type><words>dolce</words></direction-type></direction>` +
			note('F', 5, stem, { text: 'top', placement: 'above' });

		const dbl = await renderMarkings(score(body('double')));
		const up = await renderMarkings(score(body('up')));
		const down = await renderMarkings(score(body('down')));

		const dblLyricRise = dbl.stave.top - (dbl.lyrics[0]?.rect.bottom ?? 0);
		const upLyricRise = up.stave.top - (up.lyrics[0]?.rect.bottom ?? 0);
		const downLyricRise = down.stave.top - (down.lyrics[0]?.rect.bottom ?? 0);
		expect(dblLyricRise).toBeGreaterThan(downLyricRise + 10);
		expect(dblLyricRise).toBeCloseTo(upLyricRise, 1);

		const dblDynRise = dbl.stave.top - (dbl.dynamics[0]?.rect.bottom ?? 0);
		const upDynRise = up.stave.top - (up.dynamics[0]?.rect.bottom ?? 0);
		const downDynRise = down.stave.top - (down.dynamics[0]?.rect.bottom ?? 0);
		expect(dblDynRise).toBeGreaterThan(downDynRise + 10);
		expect(dblDynRise).toBeCloseTo(upDynRise, 1);

		const dblWordRise = dbl.stave.top - (dbl.texts[0]?.rect.bottom ?? 0);
		const upWordRise = up.stave.top - (up.texts[0]?.rect.bottom ?? 0);
		const downWordRise = down.stave.top - (down.texts[0]?.rect.bottom ?? 0);
		expect(dblWordRise).toBeGreaterThan(downWordRise + 10);
		expect(dblWordRise).toBeCloseTo(upWordRise, 1);
	});

	it('includes the opposite stem in VexmlStaveNote bounding boxes for both orientations', () => {
		const stave = new Stave(0, 40, 200);
		const make = (key: string, stemDirection: number, doubleStem: boolean) => {
			const n = new VexmlStaveNote({
				keys: [key],
				duration: 'h',
				stemDirection,
			});
			n.doubleStem = doubleStem;
			n.setStave(stave);
			new TickContext().addTickable(n).preFormat();
			return n;
		};

		const lowSingle = make('e/4', Stem.UP, false);
		const lowDouble = make('e/4', Stem.UP, true);
		const lowSingleBox = lowSingle.getBoundingBox();
		const lowDoubleBox = lowDouble.getBoundingBox();
		expect(lowDoubleBox.getY() + lowDoubleBox.getH()).toBeGreaterThan(
			lowSingleBox.getY() + lowSingleBox.getH() + 20,
		);

		const highSingle = make('f/5', Stem.DOWN, false);
		const highDouble = make('f/5', Stem.DOWN, true);
		const highSingleBox = highSingle.getBoundingBox();
		const highDoubleBox = highDouble.getBoundingBox();
		expect(highDoubleBox.getY()).toBeLessThan(highSingleBox.getY() - 20);
	});
});

function score(measureBody: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name></part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>8</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      ${measureBody}
    </measure>
  </part>
</score-partwise>`;
}

function note(
	step: string,
	octave: number,
	stem: 'double' | 'down' | 'up',
	lyric?: { text: string; placement?: 'above' | 'below' },
): string {
	return `<note>
  <pitch><step>${step}</step><octave>${octave}</octave></pitch>
  <duration>16</duration>
  <voice>1</voice>
  <type>half</type>
  <stem>${stem}</stem>
  ${lyric ? `<lyric${lyric.placement ? ` placement="${lyric.placement}"` : ''}><syllabic>single</syllabic><text>${lyric.text}</text></lyric>` : ''}
</note>`;
}

async function renderMarkings(xml: string) {
	const { score: rendered } = await renderedScore(
		new MDOMParser().parseFromString(xml),
	);
	const markings = rendered.getElements().markings();
	const stave = rendered.getElements().measures()[0]?.getStaves()[0]?.getRect();
	if (!stave) {
		throw new Error('no stave');
	}
	return {
		stave,
		lyrics: markings.filter((m) => m.getKind() === 'lyric'),
		dynamics: markings.filter((m) => m.getKind() === 'dynamic'),
		texts: markings.filter((m) => m.getKind() === 'text'),
	};
}
