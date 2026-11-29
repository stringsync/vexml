import type { PaintVoice } from './paint-op.js';
/** Default ink strength for dimmed non-active voices, chosen for clear contrast against active
 * notation while keeping inactive stems, beams, and markings legible. */
export declare const DEFAULT_VOICE_DIM_OPACITY = 0.28;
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
export declare class VoiceFilter {
    readonly focus: VoiceFocus | null;
    static readonly NONE: VoiceFilter;
    readonly opacity: number;
    private readonly blended;
    constructor(focus: VoiceFocus | null);
    get active(): boolean;
    /** Whether an op tagged with `voice` should paint dimmed. Untagged structural ops never dim,
     * and ops outside a specified part or staff stay at full ink. */
    isDimmed(voice: PaintVoice | undefined): boolean;
    /** Whether an op belongs to the focused voice (drawn last so active ink sits cleanly on top). */
    isFocused(voice: PaintVoice | undefined): boolean;
    equals(other: VoiceFilter): boolean;
    /** Blend an opaque CSS color toward `paper` by {@link opacity}. Returns null when either color
     * is translucent or not a plain RGB/hex color so the replayer can fall back to globalAlpha. */
    dimColor(color: string, paper: string | null): string | null;
}
/** Intern a `{ partId, staff, voiceId }` tag for a document note, or null when detached. */
export declare function internPaintVoice(cache: Map<string, PaintVoice>, lead: {
    part?: {
        id: string;
    };
    staff: string;
    voice: string;
} | undefined): PaintVoice | null;
/** Record a note's interned paint voice into `noteVoices` when both are present. */
export declare function recordPaintVoice<K>(noteVoices: Map<K, PaintVoice> | undefined, cache: Map<string, PaintVoice>, note: K, lead: {
    part?: {
        id: string;
    };
    staff: string;
    voice: string;
} | undefined): void;
