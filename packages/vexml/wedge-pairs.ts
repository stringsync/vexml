import type { Part } from '@stringsync/mdom';
import { EPSILON } from './constants';
import type { WedgeMark } from './score-reader';

export type WedgePairs = {
	/* Each opening marker with the stop that closes it, in the order of the stops. */
	pairs: { from: WedgeMark; to: WedgeMark }[];
	/* Opening markers no stop has closed yet. */
	open: WedgeMark[];
	/* Stops with nothing open to close. */
	orphans: WedgeMark[];
};

type OpenWedge = {
	part: Part;
	from: WedgeMark;
	/* The wedge still open when `from` opened under the same number. */
	displaced: WedgeMark | null;
};

/*
 * Pair hairpin markers by part and `number`, in document order. Numbers are only unique within
 * a part, so two parts can each hold a hairpin 1 open across the same barline.
 *
 * Where one hairpin ends and the next begins, a score can write the new start before the old
 * stop. That stop closes the earlier hairpin, never the one opening on its own beat.
 */
export function pairWedges(marks: readonly WedgeMark[]): WedgePairs {
	const pairs: WedgePairs['pairs'] = [];
	const orphans: WedgeMark[] = [];
	const open = new Map<string, OpenWedge>();
	const partIds = new Map<Part, number>();
	const keyOf = (part: Part, number: string) => {
		let id = partIds.get(part);
		if (id === undefined) {
			id = partIds.size;
			partIds.set(part, id);
		}
		return `${id}:${number}`;
	};
	for (const mark of marks) {
		const part = mark.lead.part;
		const key = keyOf(part, mark.number);
		const current = open.get(key);
		if (mark.type === 'start') {
			if (current) {
				open.delete(key);
			}
			open.set(key, { part, from: mark, displaced: current?.from ?? null });
			continue;
		}
		if (!current) {
			orphans.push(mark);
			continue;
		}
		if (current.displaced && isSameBeat(current.from, mark)) {
			pairs.push({ from: current.displaced, to: mark });
			current.displaced = null;
			continue;
		}
		pairs.push({ from: current.from, to: mark });
		open.delete(key);
	}
	return {
		pairs,
		open: [...open.values()].map((wedge) => wedge.from),
		orphans,
	};
}

function isSameBeat(start: WedgeMark, stop: WedgeMark): boolean {
	return (
		start.lead === stop.lead &&
		!stop.trailing &&
		Math.abs((start.subBeat?.fraction ?? 0) - (stop.subBeat?.fraction ?? 0)) <
			EPSILON
	);
}
