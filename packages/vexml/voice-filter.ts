import type { PaintVoice } from './paint-op';

/** Default ink strength for dimmed non-active voices, chosen for clear contrast against active
 * notation while keeping inactive stems, beams, and markings legible. */
export const DEFAULT_VOICE_DIM_OPACITY = 0.28;

/** One focused (staff, voiceId) target within a multi-staff {@link VoiceFocus}. */
export interface VoiceFocusTarget {
	/** Limit dimming to this 1-based staff; when omitted, applies to all staves in scope. */
	readonly staff?: number;
	/** The voice id that stays at full ink on that staff. */
	readonly voiceId: string;
}

/** Which musical voice(s) stay at full ink while other voices in scope dim at paint time. */
export type VoiceFocus =
	| {
			/** Limit dimming to this part; when omitted, non-matching voices dim in every part. */
			readonly partId?: string;
			/** Limit dimming to this 1-based staff; when omitted, applies to all staves in scope. */
			readonly staff?: number;
			/** The voice id that stays at full ink. */
			readonly voiceId: string;
			/** Dimmed ink strength in (0, 1]; defaults to {@link DEFAULT_VOICE_DIM_OPACITY}. */
			readonly opacity?: number;
	  }
	| {
			/** Limit dimming to this part; when omitted, non-matching voices dim in every part. */
			readonly partId?: string;
			/** Focused (staff, voiceId) targets; ops on any listed staff dim unless their voiceId matches. */
			readonly voices: readonly VoiceFocusTarget[];
			/** Dimmed ink strength in (0, 1]; defaults to {@link DEFAULT_VOICE_DIM_OPACITY}. */
			readonly opacity?: number;
	  };

/** Evaluates paint-time voice dimming for recorded ops and blends dimmed ink colors against the
 * score's paper color so overlapping dimmed strokes (stems, beams, noteheads) never double-darken. */
export class VoiceFilter {
	static readonly NONE = new VoiceFilter(null);

	readonly opacity: number;
	private readonly targets: readonly VoiceFocusTarget[];
	private readonly signature: string;
	private readonly blended = new Map<string, string | null>();

	constructor(readonly focus: VoiceFocus | null) {
		const raw = focus?.opacity ?? DEFAULT_VOICE_DIM_OPACITY;
		this.opacity = Number.isFinite(raw)
			? Math.min(1, Math.max(0.05, raw))
			: DEFAULT_VOICE_DIM_OPACITY;
		if (!focus) {
			this.targets = [];
			this.signature = '';
			return;
		}
		this.targets =
			'voices' in focus
				? focus.voices.map((target) => ({
						staff: target.staff,
						voiceId: target.voiceId,
					}))
				: [{ staff: focus.staff, voiceId: focus.voiceId }];
		const keys = Array.from(
			new Set(
				this.targets.map(
					(target) => `${target.staff ?? '*'}\x1f${target.voiceId}`,
				),
			),
		).sort();
		this.signature = keys.join('\x1e');
	}

	get active(): boolean {
		return this.focus !== null && this.targets.length > 0;
	}

	/** Whether an op tagged with `voice` should paint dimmed. Untagged structural ops never dim,
	 * and ops outside a specified part or staff stay at full ink. */
	isDimmed(voice: PaintVoice | undefined): boolean {
		const focus = this.focus;
		if (!focus || !voice || this.targets.length === 0) {
			return false;
		}
		if (focus.partId !== undefined && voice.partId !== focus.partId) {
			return false;
		}
		let covered = false;
		for (const target of this.targets) {
			if (target.staff === undefined || target.staff === voice.staff) {
				if (target.voiceId === voice.voiceId) {
					return false;
				}
				covered = true;
			}
		}
		return covered;
	}

	/** Whether an op belongs to a focused voice (drawn last so active ink sits cleanly on top). */
	isFocused(voice: PaintVoice | undefined): boolean {
		const focus = this.focus;
		if (!focus || !voice || this.targets.length === 0) {
			return false;
		}
		if (focus.partId !== undefined && voice.partId !== focus.partId) {
			return false;
		}
		for (const target of this.targets) {
			if (
				(target.staff === undefined || target.staff === voice.staff) &&
				target.voiceId === voice.voiceId
			) {
				return true;
			}
		}
		return false;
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
			this.opacity === other.opacity &&
			this.signature === other.signature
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
