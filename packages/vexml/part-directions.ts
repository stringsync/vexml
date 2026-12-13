import type {
	Direction,
	MElement,
	Note as MNote,
	Part as MPart,
	Sound,
} from '@stringsync/mdom';
import {
	collectMeasurePedals,
	type MeasurePedalMark,
	type MeasureScan,
	scanMeasure,
} from './measure-scan';
import { DEFAULT_VELOCITY } from './playback-expression';

export { type MeasurePedalMark, readPartPedals } from './measure-scan';

/**
 * Part-wide musical direction state collected in one O(N) forward pass:
 * note beats, dynamics, hairpins (crescendo/diminuendo), sustain pedals, and
 * text performance spans (`P.M.`, `let ring`, `pizz.`/`arco`).
 */
export class PartDirections {
	readonly pedals: readonly MeasurePedalMark[];
	private readonly notePos = new Map<MNote, number>();
	private readonly dynamics: readonly DynamicEvent[];
	private readonly wedges: readonly WedgeSpan[];
	private readonly palmMuteSpans: readonly TextSpan[];
	private readonly letRingSpans: readonly TextSpan[];
	private readonly pizzSpans: readonly TextSpan[];

	constructor(part: MPart) {
		const dynamics: DynamicEvent[] = [];
		const wedges: WedgeSpan[] = [];
		const pedals: MeasurePedalMark[] = [];
		const palmMuteSpans: TextSpan[] = [];
		const letRingSpans: TextSpan[] = [];
		const pizzSpans: TextSpan[] = [];

		let openPalmMute: { pos: number; staff: string | null } | null = null;
		let openLetRing: { pos: number; staff: string | null } | null = null;
		let openPizz: { pos: number; staff: string | null } | null = null;

		const measureOffsets: number[] = [];
		const directionPos = new Map<MElement, number>();
		const measureIndexOf = new Map<(typeof part.measures)[number], number>();
		const scans: MeasureScan[] = [];
		let divisions = 1;
		let timeBeats = 4;
		let timeBeatType = 4;
		let cursor = 0;

		for (const [mIdx, measure] of part.measures.entries()) {
			measureIndexOf.set(measure, mIdx);
			measureOffsets.push(cursor);
			const scan = scanMeasure(measure, divisions, timeBeats, timeBeatType);
			divisions = scan.divisions;
			timeBeats = scan.timeBeats;
			timeBeatType = scan.timeBeatType;
			scans.push(scan);
			for (const [el, beat] of scan.elementBeats) {
				const pos = cursor + beat;
				if (el.tag === 'note') {
					this.notePos.set(el as MNote, pos);
				} else {
					directionPos.set(el, pos);
				}
			}
			cursor += scan.lengthBeats;
		}

		const posOfDirection = (dir: Direction): number => {
			const base =
				directionPos.get(dir) ??
				measureOffsets[measureIndexOf.get(dir.measure) ?? dir.measure.index] ??
				0;
			const offset = dir.offset;
			return offset?.sound && offset.beats !== null
				? base + offset.beats
				: base;
		};

		const beatOfSound = (sound: Sound, scan: MeasureScan): number => {
			const host =
				sound.parent?.tag === 'direction' ? (sound.parent as Direction) : null;
			const base = host
				? (scan.elementBeats.get(host) ?? 0)
				: (scan.elementBeats.get(sound) ?? 0);
			const hostOffset = host?.offset;
			const ownOffset = sound.offset;
			return (
				base +
				(hostOffset?.sound ? (hostOffset.beats ?? 0) : 0) +
				(ownOffset?.sound ? (ownOffset.beats ?? 0) : 0)
			);
		};

		for (const [mIdx, measure] of part.measures.entries()) {
			const scan = scans[mIdx];
			if (!scan) {
				continue;
			}
			const mOffset = measureOffsets[mIdx] ?? 0;
			collectMeasurePedals(part.id, measure, scan.elementBeats, pedals);

			for (const direction of measure.directions) {
				const pos = posOfDirection(direction);
				const staff = explicitStaff(direction);

				for (const dyn of direction.dynamics) {
					for (const rawMark of dyn.marks) {
						const mark = rawMark.trim().toLowerCase();
						const accent = ACCENT_DYNAMICS[mark];
						if (accent) {
							dynamics.push({
								pos,
								staff,
								level: accent.attack,
								accentOnly: true,
								afterLevel: accent.after,
							});
							continue;
						}
						const level = DYNAMIC_LEVELS[mark];
						if (level !== undefined) {
							dynamics.push({
								pos,
								staff,
								level,
								accentOnly: false,
								afterLevel: null,
							});
						}
					}
				}

				for (const wedge of direction.wedges) {
					if (
						wedge.wedgeType !== 'crescendo' &&
						wedge.wedgeType !== 'diminuendo'
					) {
						continue;
					}
					const partner = wedge.partner;
					if (!partner) {
						continue;
					}
					const stopPos = posOfDirection(partner.direction);
					if (stopPos > pos) {
						wedges.push({
							startPos: pos,
							stopPos,
							staff,
							type: wedge.wedgeType,
							nienteStart: wedge.niente,
							nienteStop: partner.niente,
						});
					}
				}

				const text = direction.words.join(' ').trim();
				if (text) {
					const dashStart = direction.dashes.find(
						(d) => d.getAttribute('type') === 'start',
					);
					const dashStopPos = dashStart?.partner
						? posOfDirection(dashStart.partner.direction)
						: null;

					if (PALM_MUTE_START.test(text)) {
						if (dashStopPos !== null) {
							palmMuteSpans.push(span(pos, dashStopPos, staff, true));
						} else {
							openPalmMute = { pos, staff };
						}
					} else if (PALM_MUTE_END.test(text) && openPalmMute) {
						palmMuteSpans.push(
							span(openPalmMute.pos, pos, openPalmMute.staff, false),
						);
						openPalmMute = null;
					}

					if (LET_RING_START.test(text)) {
						if (dashStopPos !== null) {
							letRingSpans.push(span(pos, dashStopPos, staff, true));
						} else {
							openLetRing = { pos, staff };
						}
					} else if (
						(PALM_MUTE_START.test(text) || PALM_MUTE_END.test(text)) &&
						openLetRing
					) {
						letRingSpans.push(
							span(openLetRing.pos, pos, openLetRing.staff, false),
						);
						openLetRing = null;
					}

					if (PIZZ_START.test(text)) {
						openPizz = { pos, staff };
					} else if (ARCO_START.test(text) && openPizz) {
						pizzSpans.push(span(openPizz.pos, pos, openPizz.staff, false));
						openPizz = null;
					}
				}
			}

			for (const sound of measure.sounds) {
				const beat = beatOfSound(sound, scan);
				const pos = mOffset + beat;
				const parentDirection =
					sound.parent?.tag === 'direction'
						? (sound.parent as Direction)
						: null;
				const staff = parentDirection ? explicitStaff(parentDirection) : null;

				const hasPrintedDynamic =
					parentDirection !== null && parentDirection.dynamics.length > 0;
				if (sound.dynamics !== null && !hasPrintedDynamic) {
					dynamics.push({
						pos,
						staff,
						level: musicXmlDynamicsToVelocity(sound.dynamics),
						accentOnly: false,
						afterLevel: null,
					});
				}

				if (sound.pizzicato === true) {
					openPizz = { pos, staff };
				} else if (sound.pizzicato === false && openPizz) {
					pizzSpans.push(span(openPizz.pos, pos, openPizz.staff, false));
					openPizz = null;
				}
			}
		}

		const endPos = Number.POSITIVE_INFINITY;
		if (openPalmMute) {
			palmMuteSpans.push(
				span(openPalmMute.pos, endPos, openPalmMute.staff, false),
			);
		}
		if (openLetRing) {
			letRingSpans.push(
				span(openLetRing.pos, endPos, openLetRing.staff, false),
			);
		}
		if (openPizz) {
			pizzSpans.push(span(openPizz.pos, endPos, openPizz.staff, false));
		}

		dynamics.sort((a, b) => a.pos - b.pos);
		pedals.sort(
			(a, b) =>
				a.measureIndex - b.measureIndex || a.measureBeat - b.measureBeat,
		);
		this.dynamics = dynamics;
		this.wedges = wedges;
		this.pedals = pedals;
		this.palmMuteSpans = palmMuteSpans;
		this.letRingSpans = letRingSpans;
		this.pizzSpans = pizzSpans;
	}

	/** Cumulative document beat position of `note`, computed in the single scan. */
	posOf(note: MNote): number {
		return this.notePos.get(note) ?? 0;
	}

	/** Base normalized velocity for `note` at `pos` on `staff`, accounting for dynamics and hairpins. */
	velocityAt(note: MNote, pos: number, staff: string): number {
		const rawDyn = note.getAttribute('dynamics');
		if (rawDyn !== null) {
			return musicXmlDynamicsToVelocity(Number(rawDyn));
		}
		if (this.wedges.length > 0) {
			const activeWedge = this.wedges.find(
				(w) =>
					(w.staff === null || w.staff === staff) &&
					pos >= w.startPos - POS_EPSILON &&
					pos <= w.stopPos + POS_EPSILON,
			);
			if (activeWedge) {
				const startLevel = activeWedge.nienteStart
					? 0.05
					: this.dynamicLevelAt(activeWedge.startPos, staff, false);
				const afterDyn = this.dynamics.find(
					(d) =>
						(d.staff === null || d.staff === staff) &&
						!d.accentOnly &&
						d.pos >= activeWedge.stopPos - POS_EPSILON &&
						d.pos <= activeWedge.stopPos + 0.5,
				);
				let targetLevel: number;
				if (afterDyn) {
					targetLevel = afterDyn.level;
				} else if (
					activeWedge.nienteStop &&
					activeWedge.type === 'diminuendo'
				) {
					targetLevel = 0.05;
				} else {
					targetLevel = clamp(
						startLevel + (activeWedge.type === 'crescendo' ? 0.18 : -0.18),
						0.08,
						1.0,
					);
				}
				const spanLen = activeWedge.stopPos - activeWedge.startPos;
				const frac =
					spanLen > 0 ? clamp01((pos - activeWedge.startPos) / spanLen) : 1;
				return startLevel + (targetLevel - startLevel) * frac;
			}
		}
		if (this.dynamics.length === 0) {
			return DEFAULT_VELOCITY;
		}
		return this.dynamicLevelAt(pos, staff, true);
	}

	isPalmMutedAt(pos: number, staff: string): boolean {
		return (
			this.palmMuteSpans.length > 0 && inAnySpan(pos, staff, this.palmMuteSpans)
		);
	}

	isLetRingAt(pos: number, staff: string): boolean {
		return (
			this.letRingSpans.length > 0 && inAnySpan(pos, staff, this.letRingSpans)
		);
	}

	isPizzicatoAt(pos: number, staff: string): boolean {
		return this.pizzSpans.length > 0 && inAnySpan(pos, staff, this.pizzSpans);
	}

	private dynamicLevelAt(
		pos: number,
		staff: string,
		allowAccentAtPos: boolean,
	): number {
		let sustained = DEFAULT_VELOCITY;
		let accentHere: number | null = null;
		for (const d of this.dynamics) {
			if (d.staff !== null && d.staff !== staff) {
				continue;
			}
			if (d.pos > pos + POS_EPSILON) {
				break;
			}
			const atSamePos = Math.abs(d.pos - pos) <= POS_EPSILON;
			if (d.accentOnly) {
				if (atSamePos && allowAccentAtPos) {
					accentHere = d.level;
				} else if (d.afterLevel !== null) {
					sustained = d.afterLevel;
				}
			} else {
				sustained = d.level;
				if (atSamePos) {
					accentHere = null;
				}
			}
		}
		return accentHere ?? sustained;
	}
}

function explicitStaff(direction: Direction): string | null {
	return direction.child('staff')?.text?.trim() ?? null;
}

function span(
	startPos: number,
	stopPos: number,
	staff: string | null,
	inclusiveStop: boolean,
): TextSpan {
	return { startPos, stopPos, staff, inclusiveStop };
}

function inAnySpan(
	pos: number,
	staff: string,
	spans: readonly TextSpan[],
): boolean {
	return spans.some((s) => {
		if (s.staff !== null && s.staff !== staff) {
			return false;
		}
		if (pos < s.startPos - POS_EPSILON) {
			return false;
		}
		return s.inclusiveStop
			? pos <= s.stopPos + POS_EPSILON
			: pos < s.stopPos - POS_EPSILON;
	});
}

function musicXmlDynamicsToVelocity(percent: number): number {
	return clamp((percent / 100) * MUSICXML_FORTE_RATIO, 0.05, 1.0);
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

function clamp01(value: number): number {
	return clamp(value, 0, 1);
}

/** Normalized velocity for MusicXML dynamic markings (forte ≈ 90/127 ≈ 0.71). */
const DYNAMIC_LEVELS: Readonly<Record<string, number>> = {
	pppppp: 0.06,
	ppppp: 0.08,
	pppp: 0.11,
	ppp: 0.16,
	pp: 0.26,
	p: 0.39,
	mp: 0.5,
	mf: 0.63,
	f: 0.75,
	ff: 0.87,
	fff: 0.95,
	ffff: 0.98,
	fffff: 0.99,
	ffffff: 1.0,
};

/** Sudden accent dynamics: attack spike plus optional sustained level afterward. */
const ACCENT_DYNAMICS: Readonly<
	Record<string, { attack: number; after: number | null }>
> = {
	sf: { attack: 0.9, after: null },
	sfz: { attack: 0.92, after: null },
	sffz: { attack: 0.98, after: null },
	fz: { attack: 0.92, after: null },
	rf: { attack: 0.88, after: null },
	rfz: { attack: 0.9, after: null },
	fp: { attack: 0.82, after: 0.39 },
	sfp: { attack: 0.86, after: 0.39 },
	sfpp: { attack: 0.86, after: 0.26 },
};

const PALM_MUTE_START = /\b(?:p\.?\s*m\.?|palm[\s-]?mute)\b/i;
const PALM_MUTE_END = /\b(?:open|nat\.?|ord\.?|norm\.?)\b/i;
const LET_RING_START = /\blet[\s-]?ring\b/i;
const PIZZ_START = /\bpizz\.?\b|\bpizzicato\b/i;
const ARCO_START = /\barco\b/i;

const POS_EPSILON = 1e-4;
const MUSICXML_FORTE_RATIO = 90 / 127;

interface DynamicEvent {
	readonly pos: number;
	readonly staff: string | null;
	readonly level: number;
	readonly accentOnly: boolean;
	readonly afterLevel: number | null;
}

interface WedgeSpan {
	readonly startPos: number;
	readonly stopPos: number;
	readonly staff: string | null;
	readonly type: 'crescendo' | 'diminuendo';
	readonly nienteStart: boolean;
	readonly nienteStop: boolean;
}

interface TextSpan {
	readonly startPos: number;
	readonly stopPos: number;
	readonly staff: string | null;
	readonly inclusiveStop: boolean;
}
