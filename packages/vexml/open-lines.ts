import type { MElement, Note } from '@stringsync/mdom';
import type { DirectionLineSpan } from './score-reader';

/** The words a `<dashes>` or `<bracket>` line continues, and the elements that print them. */
export interface LineLabel {
	text: string;
	words: readonly MElement[];
}

/** A line as read, with what pairing, extending and merging it depends on. */
export interface LabelledLine {
	span: DirectionLineSpan;
	number: string;
	staff: string;
	voiceId: string | null;
	label: LineLabel | null;
}

/** Where a note sounds, in measures and quarter-note beats. */
export interface NotePosition {
	measure: number;
	onset: number;
	end: number;
}

/** A started line waiting for its stop. */
export type OpenLine = Omit<LabelledLine, 'span'> & {
	span: Omit<DirectionLineSpan, 'to' | 'stopEnd'>;
};

/** The `<dashes>` and `<bracket>` lines started and not yet stopped, in the order they opened. */
export class OpenLines {
	private readonly byKey = new Map<string, OpenLine[]>();

	/** Open `line`, replacing one its own voice left unstopped under the same number. */
	open(line: OpenLine): void {
		const key = `${line.span.kind}:${line.number}`;
		let bucket = this.byKey.get(key);
		if (!bucket) {
			bucket = [];
			this.byKey.set(key, bucket);
		}
		const stale = bucket.findIndex(
			(other) => other.staff === line.staff && other.voiceId === line.voiceId,
		);
		if (stale >= 0) {
			bucket.splice(stale, 1);
		}
		bucket.push(line);
	}

	/**
	 * Take the line a stop ends: the one on its staff and voice, else on its staff, else the
	 * latest of its kind and number, since exporters leave `<staff>` and `<voice>` off either end.
	 */
	close(stop: LineStop): OpenLine | null {
		const key = `${stop.kind}:${stop.number}`;
		const candidates = this.byKey.get(key);
		if (!candidates || candidates.length === 0) {
			return null;
		}
		let index = -1;
		let staffIndex = -1;
		for (let i = candidates.length - 1; i >= 0; i--) {
			const candidate = candidates[i];
			if (!candidate) {
				continue;
			}
			if (candidate.staff === stop.staff) {
				if (candidate.voiceId === stop.voiceId) {
					index = i;
					break;
				}
				if (staffIndex < 0) {
					staffIndex = i;
				}
			}
		}
		let pick = candidates.length - 1;
		if (index >= 0) {
			pick = index;
		} else if (staffIndex >= 0) {
			pick = staffIndex;
		}
		const [line] = candidates.splice(pick, 1);
		if (candidates.length === 0) {
			this.byKey.delete(key);
		}
		return line ?? null;
	}
}

type LineStop = Pick<LabelledLine, 'number' | 'staff' | 'voiceId'> &
	Pick<DirectionLineSpan, 'kind'>;

/** Whether `label` is a playing technique that holds over notes ("let ring", "P.M."), rather
 * than an expression that arrives somewhere ("cresc."). */
export function isTechniqueLabel(label: LineLabel | null): boolean {
	return label !== null && TECHNIQUE_LABEL.test(label.text);
}

/**
 * Print a technique two voices of a staff share once: lines with the same label, on the same
 * side, whose spans overlap become one line over everything they cover. `repeatedWords` are the
 * labels the merged lines no longer print.
 */
export function mergeVoiceLines(
	lines: readonly LabelledLine[],
	positionOf: (note: Note) => NotePosition,
): { spans: DirectionLineSpan[]; repeatedWords: Set<MElement> } {
	const repeatedWords = new Set<MElement>();
	type MergedEntry = {
		line: LabelledLine;
		voices: Set<string | null>;
		end: { measure: number; beat: number };
	};
	const merged: MergedEntry[] = [];
	const byBucket = new Map<string, MergedEntry[]>();
	const ordered = lines
		.map((line) => ({ line, from: positionOf(line.span.from) }))
		.sort(
			(a, b) => a.from.measure - b.from.measure || a.from.onset - b.from.onset,
		);
	for (const { line, from } of ordered) {
		const isTechnique = isTechniqueLabel(line.label);
		const bucketKey = isTechnique
			? `${line.span.kind}:${line.span.above ? 1 : 0}:${line.staff}:${labelKey(line.label) ?? ''}`
			: null;
		const bucket = bucketKey !== null ? byBucket.get(bucketKey) : undefined;
		const host = bucket?.find(
			(other) => !other.voices.has(line.voiceId) && reaches(other.end, from),
		);
		const lineEnd = endOf(line.span, positionOf);
		if (!host) {
			const entry: MergedEntry = {
				line,
				voices: new Set([line.voiceId]),
				end: lineEnd,
			};
			merged.push(entry);
			if (bucketKey !== null) {
				if (bucket) {
					bucket.push(entry);
				} else {
					byBucket.set(bucketKey, [entry]);
				}
			}
			continue;
		}
		host.voices.add(line.voiceId);
		for (const word of line.label?.words ?? []) {
			repeatedWords.add(word);
		}
		if (
			lineEnd.measure > host.end.measure ||
			(lineEnd.measure === host.end.measure && lineEnd.beat > host.end.beat)
		) {
			const { to, runsUntil, stopEnd, stopEndLength } = line.span;
			host.line = {
				...host.line,
				span: { ...host.line.span, to, runsUntil, stopEnd, stopEndLength },
			};
			host.end = lineEnd;
		}
	}
	return { spans: merged.map(({ line }) => line.span), repeatedWords };
}

const TECHNIQUE_LABEL = /^(let ring|palm mut(e|ing)|p\.? ?m)[\s.\u2013-]*$/i;

function labelKey(label: LineLabel | null): string | null {
	return label?.text.toLowerCase().replace(/[^a-z]/g, '') ?? null;
}

function endOf(
	span: DirectionLineSpan,
	positionOf: (note: Note) => NotePosition,
): { measure: number; beat: number } {
	const at = positionOf(span.to);
	return {
		measure: at.measure,
		beat: span.runsUntil === undefined ? at.onset : at.end,
	};
}

function reaches(
	end: { measure: number; beat: number },
	from: NotePosition,
): boolean {
	return (
		end.measure > from.measure ||
		(end.measure === from.measure && end.beat >= from.onset)
	);
}
