import type { PaintVoice } from './paint-op';

/** Default ink strength for dimmed non-active voices, chosen for clear contrast against active
 * notation while keeping inactive stems, beams, and markings legible. */
export const DEFAULT_VOICE_DIM_OPACITY = 0.28;

/** Which musical voice stays at full ink while other voices in scope dim at paint time. */
export interface VoiceFocus {
	/** Limit dimming to this part; when omitted, non-matching voices dim in every part. */
	readonly partId?: string;
	/** Limit dimming to this 1-based staff; when omitted, applies to all staves in scope. */
	readonly staff?: number;
	/** The voice id that stays at full ink. */
	readonly voiceId: string;
	/** Dimmed ink strength in (0, 1]; defaults to {@link DEFAULT_VOICE_DIM_OPACITY}. */
	readonly opacity?: number;
}

/** Evaluates paint-time voice dimming for recorded ops and blends dimmed ink colors against the
 * score's paper color so overlapping dimmed strokes (stems, beams, noteheads) never double-darken. */
export class VoiceFilter {
	static readonly NONE = new VoiceFilter(null);

	readonly opacity: number;
	private readonly blended = new Map<string, string | null>();

	constructor(readonly focus: VoiceFocus | null) {
		const raw = focus?.opacity ?? DEFAULT_VOICE_DIM_OPACITY;
		this.opacity = Number.isFinite(raw)
			? Math.min(1, Math.max(0.05, raw))
			: DEFAULT_VOICE_DIM_OPACITY;
	}

	get active(): boolean {
		return this.focus !== null;
	}

	/** Whether an op tagged with `voice` should paint dimmed. Untagged structural ops never dim,
	 * and ops outside a specified part or staff stay at full ink. */
	isDimmed(voice: PaintVoice | undefined): boolean {
		const focus = this.focus;
		if (!focus || !voice) {
			return false;
		}
		if (focus.partId !== undefined && voice.partId !== focus.partId) {
			return false;
		}
		if (focus.staff !== undefined && voice.staff !== focus.staff) {
			return false;
		}
		return voice.voiceId !== focus.voiceId;
	}

	/** Whether an op belongs to the focused voice (drawn last so active ink sits cleanly on top). */
	isFocused(voice: PaintVoice | undefined): boolean {
		const focus = this.focus;
		if (!focus || !voice) {
			return false;
		}
		if (focus.partId !== undefined && voice.partId !== focus.partId) {
			return false;
		}
		if (focus.staff !== undefined && voice.staff !== focus.staff) {
			return false;
		}
		return voice.voiceId === focus.voiceId;
	}

	equals(other: VoiceFilter): boolean {
		const a = this.focus;
		const b = other.focus;
		if (a === b) {
			return true;
		}
		if (!a || !b) {
			return false;
		}
		return (
			a.partId === b.partId &&
			a.staff === b.staff &&
			a.voiceId === b.voiceId &&
			this.opacity === other.opacity
		);
	}

	/** Blend an opaque CSS color toward `paper` by {@link opacity}. Returns null when either color
	 * is translucent or not a plain RGB/hex color so the replayer can fall back to globalAlpha. */
	dimColor(color: string, paper: string | null): string | null {
		if (!paper) {
			return null;
		}
		const key = `${color}|${paper}`;
		if (this.blended.has(key)) {
			return this.blended.get(key) ?? null;
		}
		const fg = parseOpaqueRgb(color);
		const bg = parseOpaqueRgb(paper);
		if (!fg || !bg) {
			this.blended.set(key, null);
			return null;
		}
		const t = this.opacity;
		const r = Math.round(fg[0] * t + bg[0] * (1 - t));
		const g = Math.round(fg[1] * t + bg[1] * (1 - t));
		const b = Math.round(fg[2] * t + bg[2] * (1 - t));
		const result = `rgb(${r}, ${g}, ${b})`;
		this.blended.set(key, result);
		return result;
	}
}

function parseOpaqueRgb(color: string): [number, number, number] | null {
	const trimmed = color.trim().toLowerCase();
	if (trimmed === 'black') {
		return [0, 0, 0];
	}
	if (trimmed === 'white') {
		return [255, 255, 255];
	}
	if (trimmed.startsWith('#')) {
		const hex = trimmed.slice(1);
		if (hex.length === 3 && /^[0-9a-f]{3}$/.test(hex)) {
			return [
				Number.parseInt((hex[0] ?? '0') + (hex[0] ?? '0'), 16),
				Number.parseInt((hex[1] ?? '0') + (hex[1] ?? '0'), 16),
				Number.parseInt((hex[2] ?? '0') + (hex[2] ?? '0'), 16),
			];
		}
		if (hex.length === 6 && /^[0-9a-f]{6}$/.test(hex)) {
			return [
				Number.parseInt(hex.slice(0, 2), 16),
				Number.parseInt(hex.slice(2, 4), 16),
				Number.parseInt(hex.slice(4, 6), 16),
			];
		}
		return null;
	}
	const match =
		/^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?))?\s*\)$/.exec(
			trimmed,
		);
	if (!match) {
		return null;
	}
	if (match[4] !== undefined && Number(match[4]) < 1) {
		return null;
	}
	return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Intern a `{ partId, staff, voiceId }` tag for a document note, or null when detached. */
export function internPaintVoice(
	cache: Map<string, PaintVoice>,
	lead: { part?: { id: string }; staff: string; voice: string } | undefined,
): PaintVoice | null {
	const partId = lead?.part?.id;
	if (!lead || !partId) {
		return null;
	}
	const staff = Number(lead.staff) || 1;
	const voiceId = lead.voice;
	const key = `${partId}:${staff}:${voiceId}`;
	let tag = cache.get(key);
	if (!tag) {
		tag = { partId, staff, voiceId };
		cache.set(key, tag);
	}
	return tag;
}

/** Record a note's interned paint voice into `noteVoices` when both are present. */
export function recordPaintVoice<K>(
	noteVoices: Map<K, PaintVoice> | undefined,
	cache: Map<string, PaintVoice>,
	note: K,
	lead: { part?: { id: string }; staff: string; voice: string } | undefined,
): void {
	if (!noteVoices) {
		return;
	}
	const tag = internPaintVoice(cache, lead);
	if (tag) {
		noteVoices.set(note, tag);
	}
}
