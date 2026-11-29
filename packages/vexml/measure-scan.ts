import type {
	Direction,
	MElement,
	Measure as MMeasure,
	Part as MPart,
} from '@stringsync/mdom';
import type { PedalKind } from './playback-expression';

/** One pedal state change located within a document measure, before repeat unrolling. */
export interface MeasurePedalMark {
	readonly partId: string;
	readonly measureIndex: number;
	readonly measureBeat: number;
	readonly pedal: PedalKind;
	readonly depth: number;
}

export interface MeasureScan {
	readonly divisions: number;
	readonly timeBeats: number;
	readonly timeBeatType: number;
	readonly lengthBeats: number;
	readonly elementBeats: Map<MElement, number>;
}

/**
 * Lightweight pedal-only reader for `SequenceFactory` so rendered scores don't
 * pay for a second full note-expression walk just to collect sustain pedals.
 */
export function readPartPedals(parts: readonly MPart[]): MeasurePedalMark[] {
	const pedals: MeasurePedalMark[] = [];
	for (const part of parts) {
		const partPedals: MeasurePedalMark[] = [];
		let divisions = 1;
		for (const measure of part.measures) {
			const scan = scanMeasure(measure, divisions);
			divisions = scan.divisions;
			collectMeasurePedals(part.id, measure, scan.elementBeats, partPedals);
		}
		partPedals.sort(
			(a, b) =>
				a.measureIndex - b.measureIndex || a.measureBeat - b.measureBeat,
		);
		pedals.push(...partPedals);
	}
	return pedals;
}

/** Single linear pass over one measure's children: O(children) instead of O(children^2). */
export function scanMeasure(
	measure: MMeasure,
	carriedDivisions: number,
	carriedBeats = 4,
	carriedBeatType = 4,
): MeasureScan {
	let divisions = carriedDivisions;
	let timeBeats = carriedBeats;
	let timeBeatType = carriedBeatType;
	let cursorDiv = 0;
	let lastNoteOnsetDiv = 0;
	let maxEndBeats = 0;
	const elementBeats = new Map<MElement, number>();

	for (const child of measure.children) {
		if (!('tag' in child)) {
			continue;
		}
		const el = child as MElement;
		const tag = el.tag;
		if (tag === 'attributes') {
			const divText = el.child('divisions')?.text;
			if (divText != null) {
				const parsed = Number(divText);
				if (parsed > 0) {
					divisions = parsed;
				}
			}
			const time = el.child('time');
			if (time) {
				const b = Number(time.child('beats')?.text);
				const bt = Number(time.child('beat-type')?.text);
				if (b > 0 && bt > 0) {
					timeBeats = b;
					timeBeatType = bt;
				}
			}
		} else if (tag === 'backup') {
			const dur = Number(el.child('duration')?.text ?? 0);
			cursorDiv = Math.max(0, cursorDiv - dur);
		} else if (tag === 'forward') {
			const dur = Number(el.child('duration')?.text ?? 0);
			cursorDiv += dur;
			maxEndBeats = Math.max(maxEndBeats, cursorDiv / divisions);
		} else if (tag === 'note') {
			const isChord = el.child('chord') !== null;
			const isGrace = el.child('grace') !== null;
			const onsetDiv = isChord ? lastNoteOnsetDiv : cursorDiv;
			elementBeats.set(el, onsetDiv / divisions);
			if (!isChord) {
				lastNoteOnsetDiv = onsetDiv;
				if (!isGrace) {
					const dur = Number(el.child('duration')?.text ?? 0);
					cursorDiv = onsetDiv + dur;
					maxEndBeats = Math.max(maxEndBeats, cursorDiv / divisions);
				}
			}
		} else if (tag === 'direction' || tag === 'sound') {
			elementBeats.set(el, cursorDiv / divisions);
		}
	}

	const lengthBeats =
		maxEndBeats > 0 ? maxEndBeats : timeBeats * (4 / timeBeatType);
	return { divisions, timeBeats, timeBeatType, lengthBeats, elementBeats };
}

/** Collect `<pedal>` and `<sound *-pedal>` marks from one measure into `out`. */
export function collectMeasurePedals(
	partId: string,
	measure: MMeasure,
	elementBeats: ReadonlyMap<MElement, number>,
	out: MeasurePedalMark[],
): void {
	const seen = new Set<string>();
	for (const direction of measure.directions) {
		const pedals = direction.pedals;
		if (pedals.length === 0) {
			continue;
		}
		const base = elementBeats.get(direction) ?? 0;
		const offset = direction.offset;
		const beat =
			offset?.sound && offset.beats !== null ? base + offset.beats : base;
		for (const pedal of pedals) {
			const type = pedal.pedalType;
			if (type === 'start') {
				out.push({
					partId,
					measureIndex: measure.index,
					measureBeat: beat,
					pedal: 'damper',
					depth: 1,
				});
				seen.add(`damper:${beat}`);
			} else if (type === 'stop') {
				out.push({
					partId,
					measureIndex: measure.index,
					measureBeat: beat,
					pedal: 'damper',
					depth: 0,
				});
				seen.add(`damper:${beat}`);
			} else if (type === 'change') {
				out.push({
					partId,
					measureIndex: measure.index,
					measureBeat: beat,
					pedal: 'damper',
					depth: 0,
				});
				out.push({
					partId,
					measureIndex: measure.index,
					measureBeat: beat,
					pedal: 'damper',
					depth: 1,
				});
				seen.add(`damper:${beat}`);
			} else if (type === 'sostenuto') {
				out.push({
					partId,
					measureIndex: measure.index,
					measureBeat: beat,
					pedal: 'sostenuto',
					depth: 1,
				});
				seen.add(`sostenuto:${beat}`);
			}
		}
	}

	for (const sound of measure.sounds) {
		const damper = sound.damperPedal;
		const soft = sound.softPedal;
		const sost = sound.sostenutoPedal;
		if (damper === null && soft === null && sost === null) {
			continue;
		}
		const host =
			sound.parent?.tag === 'direction' ? (sound.parent as Direction) : null;
		const base = host
			? (elementBeats.get(host) ?? 0)
			: (elementBeats.get(sound) ?? 0);
		const hostOffset = host?.offset;
		const ownOffset = sound.offset;
		const beat =
			base +
			(hostOffset?.sound ? (hostOffset.beats ?? 0) : 0) +
			(ownOffset?.sound ? (ownOffset.beats ?? 0) : 0);
		for (const [kind, value] of [
			['damper', damper],
			['soft', soft],
			['sostenuto', sost],
		] as const) {
			if (value !== null && !seen.has(`${kind}:${beat}`)) {
				out.push({
					partId,
					measureIndex: measure.index,
					measureBeat: beat,
					pedal: kind,
					depth: Math.min(1, Math.max(0, value / 100)),
				});
			}
		}
	}
}
