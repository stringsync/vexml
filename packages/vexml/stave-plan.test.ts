import { beforeEach, describe, expect, it } from 'bun:test';
import { MDocument } from '@stringsync/mdom';
import {
	BRACE_LEFT_OVERHANG,
	BRACKET_GLYPH_OVERHANG,
	BRACKET_X_SHIFT,
	PART_GROUP_STEP,
	SQUARE_BRACKET_ARM,
} from './constants';
import { DefaultScoreParser } from './default-score-parser';
import { FakeReadCounter } from './fake-read-counter';
import type { PartGroup } from './score-reader';
import { StavePlan, type StaveVisibility } from './stave-plan';

function required<T>(value: T | null | undefined, name: string): T {
	if (value == null) {
		throw new Error(`missing ${name}`);
	}
	return value;
}

describe('StavePlan', () => {
	let staves: StavePlan;

	beforeEach(() => {
		staves = new NotationOnlyPlan({ showTabs: true, showNotation: true });
	});

	it('reads implicit single-staff counts once across cross-part pairing queries', () => {
		const document = score([null, null]);
		const counters = document.score.parts.map(
			(part) => new FakeReadCounter(part),
		);
		const parts = counters.map((counter) => counter.view);

		expect(staves.partsPairTabWithNotation(parts)).toBe(false);
		expect(staves.partsPairTabWithNotation(parts)).toBe(false);
		expect(staves.visibleNumbers(required(parts[0], 'part'))).toEqual(['1']);
		expect(counters.map((c) => c.readsOf('staveCount'))).toEqual([1, 1]);
	});

	it('reads explicit multi-staff counts once across cross-part pairing queries', () => {
		const document = score([2, 2]);
		const counters = document.score.parts.map(
			(part) => new FakeReadCounter(part),
		);
		const parts = counters.map((counter) => counter.view);

		expect(staves.partsPairTabWithNotation(parts)).toBe(false);
		expect(staves.partsPairTabWithNotation(parts)).toBe(false);
		expect(staves.visibleNumbers(required(parts[0], 'part'))).toEqual([
			'1',
			'2',
		]);
		expect(counters.map((c) => c.readsOf('staveCount'))).toEqual([1, 1]);
	});

	it('preserves notation and tab visibility filtering', () => {
		const document = score([2]);
		const part = required(document.score.parts[0], 'part');
		required(part.measures[0], 'measure').setClef({
			sign: 'TAB',
			line: 5,
			staff: '2',
		});

		expect(plan().visibleNumbers(part)).toEqual(['1', '2']);
		expect(plan({ showTabs: false }).visibleNumbers(part)).toEqual(['1']);
		expect(plan({ showNotation: false }).visibleNumbers(part)).toEqual(['2']);
		expect(plan({ showTabs: false }).pairsTabWithNotation(part)).toBe(false);
		expect(plan({ showNotation: false }).pairsTabWithNotation(part)).toBe(
			false,
		);
	});

	it('preserves split notation and tab pairing under visibility filtering', () => {
		const document = score([null, null]);
		const parts = document.score.parts;
		const tab = required(parts[1], 'tab part');
		required(tab.measures[0], 'measure').setClef({ sign: 'TAB', line: 5 });

		expect(plan().partsPairTabWithNotation(parts)).toBe(true);
		expect(plan({ showTabs: false }).partsPairTabWithNotation(parts)).toBe(
			false,
		);
		expect(plan({ showNotation: false }).partsPairTabWithNotation(parts)).toBe(
			false,
		);
	});

	it('counts a second staff from its numbered clefs when <staves> is absent', () => {
		const document = score([null]);
		const part = required(document.score.parts[0], 'part');
		const measure = required(part.measures[0], 'measure');
		measure.setClef({ sign: 'G', line: 2, staff: '1' });
		measure.setClef({ sign: 'F', line: 4, staff: '2' });

		expect(plan().visibleNumbers(part)).toEqual(['1', '2']);
	});

	it('reads staff counts afresh for a new render after a source edit', () => {
		const document = score([null]);
		const part = required(document.score.parts[0], 'part');
		expect(plan().visibleNumbers(part)).toEqual(['1']);

		required(part.measures[0], 'measure').setStaveCount(2);

		expect(plan().visibleNumbers(part)).toEqual(['1', '2']);
	});

	it('offsets an outer part-group bracket clear of an inner braced multi-stave part', () => {
		const document = score([1, 2, 1]);
		const parts = document.score.parts;
		const percGroup: PartGroup = {
			fromPart: 1,
			toPart: 2,
			symbol: 'bracket',
			depth: 0,
			name: null,
			abbreviation: null,
		};
		const sp = plan();

		expect(sp.partGroupOffset(percGroup, parts, [percGroup])).toBe(
			BRACE_LEFT_OVERHANG,
		);
		expect(sp.systemOverhang(parts, [percGroup])).toBe(
			BRACKET_X_SHIFT + BRACKET_GLYPH_OVERHANG + BRACE_LEFT_OVERHANG,
		);
	});

	it('does not inflate system overhang for a duplicate single-part braced group on a grand staff', () => {
		const document = score([1, 2]);
		const parts = document.score.parts;
		const pianoGroup: PartGroup = {
			fromPart: 1,
			toPart: 1,
			symbol: 'brace',
			depth: 0,
			name: null,
			abbreviation: null,
		};

		expect(plan().systemOverhang(parts, [pianoGroup])).toBe(
			BRACE_LEFT_OVERHANG,
		);
	});

	it('resolves <part-symbol> kind and top-staff/bottom-staff range', async () => {
		const document =
			await new DefaultScoreParser().parse(`<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list>
    <score-part id="P1"><part-name>Square</part-name></score-part>
    <score-part id="P2"><part-name>Organ</part-name></score-part>
    <score-part id="P3"><part-name>Line</part-name></score-part>
    <score-part id="P4"><part-name>None</part-name></score-part>
  </part-list>
  <part id="P1"><measure number="1"><attributes><divisions>1</divisions><staves>4</staves><part-symbol top-staff="2" bottom-staff="3">square</part-symbol></attributes></measure></part>
  <part id="P2"><measure number="1"><attributes><divisions>1</divisions><staves>3</staves><part-symbol top-staff="1" bottom-staff="2">brace</part-symbol></attributes></measure></part>
  <part id="P3"><measure number="1"><attributes><divisions>1</divisions><staves>2</staves><part-symbol>line</part-symbol></attributes></measure></part>
  <part id="P4"><measure number="1"><attributes><divisions>1</divisions><staves>2</staves><part-symbol>none</part-symbol></attributes></measure></part>
</score-partwise>`);
		const [squarePart, organPart, linePart, nonePart] = document.score.parts;
		const sp = plan();

		expect(sp.partSymbolOf(required(squarePart, 'square'))).toEqual({
			kind: 'square',
			topStaff: '2',
			bottomStaff: '3',
			partial: true,
		});
		expect(sp.partSymbolOf(required(organPart, 'organ'))).toEqual({
			kind: 'brace',
			topStaff: '1',
			bottomStaff: '2',
			partial: true,
		});
		expect(sp.partSymbolOf(required(linePart, 'line'))).toEqual({
			kind: 'line',
			topStaff: '1',
			bottomStaff: '2',
			partial: false,
		});
		expect(sp.partSymbolOf(required(nonePart, 'none'))).toBeNull();
		expect(sp.systemOverhang([required(squarePart, 'square')])).toBe(
			BRACKET_X_SHIFT + SQUARE_BRACKET_ARM,
		);
		expect(sp.systemOverhang([required(linePart, 'line')])).toBe(
			BRACKET_X_SHIFT + 1,
		);
	});

	it('offsets an outer part-group bracket clear of an inner part-group brace', () => {
		const document = score([1, 1, 1]);
		const parts = document.score.parts;
		const outer: PartGroup = {
			fromPart: 0,
			toPart: 2,
			symbol: 'bracket',
			depth: 0,
			name: null,
			abbreviation: null,
		};
		const inner: PartGroup = {
			fromPart: 1,
			toPart: 2,
			symbol: 'brace',
			depth: 1,
			name: null,
			abbreviation: null,
		};
		const groups = [outer, inner];
		const sp = plan();

		expect(sp.partGroupOffset(inner, parts, groups)).toBe(0);
		expect(sp.partGroupOffset(outer, parts, groups)).toBe(
			BRACKET_X_SHIFT + BRACE_LEFT_OVERHANG,
		);
		expect(sp.systemOverhang(parts, groups)).toBe(
			BRACKET_X_SHIFT +
				BRACKET_GLYPH_OVERHANG +
				BRACKET_X_SHIFT +
				BRACE_LEFT_OVERHANG,
		);
	});

	it('offsets an outer part-group bracket past a single-stave inner brace without double-counting duplicate grand-staff braces', () => {
		const singleStaveDoc = score([1, 1]);
		const outerSingle: PartGroup = {
			fromPart: 0,
			toPart: 1,
			symbol: 'bracket',
			depth: 0,
			name: null,
			abbreviation: null,
		};
		const innerSingle: PartGroup = {
			fromPart: 1,
			toPart: 1,
			symbol: 'brace',
			depth: 1,
			name: null,
			abbreviation: null,
		};
		expect(
			plan().partGroupOffset(outerSingle, singleStaveDoc.score.parts, [
				outerSingle,
				innerSingle,
			]),
		).toBe(BRACE_LEFT_OVERHANG);

		const grandStaffDoc = score([1, 2]);
		expect(
			plan().partGroupOffset(outerSingle, grandStaffDoc.score.parts, [
				outerSingle,
				innerSingle,
			]),
		).toBe(BRACE_LEFT_OVERHANG);
	});

	it('keeps PART_GROUP_STEP for non-brace nested part groups', () => {
		const document = score([1, 1, 1]);
		const parts = document.score.parts;
		const outer: PartGroup = {
			fromPart: 0,
			toPart: 2,
			symbol: 'line',
			depth: 0,
			name: null,
			abbreviation: null,
		};
		const inner: PartGroup = {
			fromPart: 1,
			toPart: 2,
			symbol: 'bracket',
			depth: 1,
			name: null,
			abbreviation: null,
		};
		expect(plan().partGroupOffset(outer, parts, [outer, inner])).toBe(
			PART_GROUP_STEP,
		);
	});
});

function plan(visibility: Partial<StaveVisibility> = {}): StavePlan {
	return new StavePlan({ showTabs: true, showNotation: true, ...visibility });
}

function score(staveCounts: Array<number | null>): MDocument {
	const document = MDocument.empty();
	staveCounts.forEach((staveCount, index) => {
		const part = document.score.addPart({
			id: `P${index + 1}`,
			name: `Part ${index + 1}`,
		});
		const measure = part.addMeasure();
		if (staveCount !== null) {
			measure.setStaveCount(staveCount);
		}
	});
	return document;
}

/* A plan that takes every staff for notation, so the tests count only the stave reads. */
class NotationOnlyPlan extends StavePlan {
	override isTab(): boolean {
		return false;
	}
}
