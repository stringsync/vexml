import { Note as MNote, type Part as MPart } from '@stringsync/mdom';
import type { Rect } from 'core/geometry';
import type { EditingVoice } from './editing-session';
import type { Element } from './element';
import type { ElementIndex } from './element-index';
import type { Measure } from './measure';

const BEAT_EPSILON = 1e-6;

/** A musical time position within a single part. */
export interface MusicalSlot {
	readonly part: MPart;
	readonly measureIndex: number;
	readonly beat: number;
}

/** Compare two musical slots in the same part, tolerating floating-point tuplet rounding. */
export function compareMusicalSlots(a: MusicalSlot, b: MusicalSlot): number {
	if (a.measureIndex !== b.measureIndex) {
		return a.measureIndex - b.measureIndex;
	}
	if (Math.abs(a.beat - b.beat) <= BEAT_EPSILON) {
		return 0;
	}
	return a.beat - b.beat;
}

/** Resolve a score-space pointer position to the nearest musical slot in a part. */
export function resolveMusicalSlot(
	elements: ElementIndex,
	point: { x: number; y: number },
	target: Element | null,
	lockedPart: MPart | null,
	activeVoice: EditingVoice | null,
): MusicalSlot | null {
	const direct = target
		?.getSources()
		.find((source): source is MNote => source instanceof MNote);
	if (direct && (!lockedPart || direct.part === lockedPart)) {
		return {
			part: direct.part,
			measureIndex: direct.measure.index,
			beat: direct.measureBeat ?? 0,
		};
	}

	const measure = closestMeasure(elements, point, lockedPart);
	const mMeasure = measure?.getSources()[0];
	if (!measure || !mMeasure) {
		return null;
	}

	const allNotes = measure.getVoices().flatMap((voice) => voice.getNotes());
	const voiceNotes = activeVoice
		? allNotes.filter((note) => {
				const source = note.getSources()[0];
				return (
					source?.part === activeVoice.part &&
					source?.voice === activeVoice.voice
				);
			})
		: allNotes;
	const candidates = voiceNotes.length > 0 ? voiceNotes : allNotes;

	let bestNote: MNote | null = null;
	let bestDist = Infinity;
	for (const note of candidates) {
		const source = note.getSources()[0];
		if (!source) {
			continue;
		}
		const centerX = note.rect.x + note.rect.w / 2;
		const dist = Math.abs(point.x - centerX);
		if (dist < bestDist) {
			bestDist = dist;
			bestNote = source;
		}
	}

	if (bestNote) {
		return {
			part: mMeasure.part,
			measureIndex: mMeasure.index,
			beat: bestNote.measureBeat ?? 0,
		};
	}

	const beat =
		point.x < measure.rect.x + measure.rect.w / 2 ? 0 : mMeasure.endBeat;
	return {
		part: mMeasure.part,
		measureIndex: mMeasure.index,
		beat,
	};
}

/** Collect every note in the anchor's part between two slots inclusively, in musical time order. */
export function collectMusicalRangeNotes(
	anchor: MusicalSlot,
	current: MusicalSlot,
	activeVoice: EditingVoice | null,
): MNote[] {
	const forward = compareMusicalSlots(anchor, current) <= 0;
	const start = forward ? anchor : current;
	const end = forward ? current : anchor;
	const part = anchor.part;
	const entries: { note: MNote; slot: MusicalSlot }[] = [];

	for (const measure of part.measures) {
		if (
			measure.index < start.measureIndex ||
			measure.index > end.measureIndex
		) {
			continue;
		}
		for (const note of measure.notes) {
			if (
				activeVoice &&
				(note.part !== activeVoice.part || note.voice !== activeVoice.voice)
			) {
				continue;
			}
			const slot: MusicalSlot = {
				part,
				measureIndex: measure.index,
				beat: note.measureBeat ?? 0,
			};
			if (
				compareMusicalSlots(slot, start) >= 0 &&
				compareMusicalSlots(slot, end) <= 0
			) {
				entries.push({ note, slot });
			}
		}
	}

	entries.sort((a, b) => compareMusicalSlots(a.slot, b.slot));
	return entries.map((entry) => entry.note);
}

function closestMeasure(
	elements: ElementIndex,
	point: { x: number; y: number },
	lockedPart: MPart | null,
): Measure | null {
	const systems = elements.systems();
	let bestSystem = systems[0] ?? null;
	let bestSysDist = Infinity;
	let bestSysCenter = Infinity;
	for (const system of systems) {
		const dist = verticalDistance(system.rect, point.y);
		const center = Math.abs(point.y - (system.rect.y + system.rect.h / 2));
		if (
			dist < bestSysDist ||
			(dist === bestSysDist && center < bestSysCenter)
		) {
			bestSysDist = dist;
			bestSysCenter = center;
			bestSystem = system;
		}
	}

	const matchesPart = (measure: Measure): boolean => {
		const source = measure.getSources()[0];
		return Boolean(source && (!lockedPart || source.part === lockedPart));
	};

	const systemMeasures = bestSystem
		? bestSystem
				.getMeasureBoxes()
				.flatMap((box) => box.getMeasures())
				.filter(matchesPart)
		: [];
	const candidates =
		systemMeasures.length > 0
			? systemMeasures
			: elements.measures().filter(matchesPart);

	let best: Measure | null = null;
	let bestV = Infinity;
	let bestH = Infinity;
	let bestHCenter = Infinity;
	for (const measure of candidates) {
		const v = verticalDistance(measure.rect, point.y);
		const h = horizontalDistance(measure.rect, point.x);
		const hCenter = Math.abs(point.x - (measure.rect.x + measure.rect.w / 2));
		if (
			v < bestV ||
			(v === bestV && h < bestH) ||
			(v === bestV && h === bestH && hCenter < bestHCenter)
		) {
			bestV = v;
			bestH = h;
			bestHCenter = hCenter;
			best = measure;
		}
	}
	return best;
}

function verticalDistance(rect: Rect, y: number): number {
	if (y < rect.y) {
		return rect.y - y;
	}
	if (y > rect.bottom) {
		return y - rect.bottom;
	}
	return 0;
}

function horizontalDistance(rect: Rect, x: number): number {
	if (x < rect.x) {
		return rect.x - x;
	}
	if (x > rect.right) {
		return x - rect.right;
	}
	return 0;
}
