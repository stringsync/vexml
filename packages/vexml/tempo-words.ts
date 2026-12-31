/** What a tempo word asks for: a gradual change reaching `ratio` times the tempo it leaves, a
 * return to the tempo in force before one, or a return to the opening tempo. */
export type TempoWord =
	| { type: 'glide'; ratio: number }
	| { type: 'a-tempo' }
	| { type: 'tempo-primo' };

const SLOWER_RATIO = 0.75;
const FASTER_RATIO = 4 / 3;
// "poco" halves the change a bare word makes, and "molto" doubles it, both on a log scale.
const POCO_POWER = 0.5;
const MOLTO_POWER = 2;

const A_TEMPO = /\ba\s+tempo\b/i;
const TEMPO_PRIMO = /\btempo\s+(?:i|1|1mo|primo)\b/i;
const NEGATED = /\b(?:no|non|senza|without)\s+(?:rit|rall|accel|string)/i;
const SLOWER =
	/\b(?:rit|ritard|ritardando|rall|rallentando|allarg|allargando)\b/i;
const FASTER = /\b(?:accel|accelerando|stringendo)\b/i;
// "poco a poco" says how the change unfolds, not how small it is.
const POCO = /(?<!\bpoco\s+a\s+)\bpoco\b(?!\s+a\s+poco\b)/i;
const MOLTO = /\b(?:molto|assai)\b/i;

/** Reads the playback meaning of a direction's words, or null when they ask nothing of the
 * tempo. A rate is never read here: `<metronome>` and `<sound tempo>` state those. */
export function readTempoWord(text: string): TempoWord | null {
	if (A_TEMPO.test(text)) {
		return { type: 'a-tempo' };
	}
	if (TEMPO_PRIMO.test(text)) {
		return { type: 'tempo-primo' };
	}
	if (NEGATED.test(text)) {
		return null;
	}
	const base = baseRatio(text);
	return base === null
		? null
		: { type: 'glide', ratio: base ** strengthOf(text) };
}

function baseRatio(text: string): number | null {
	if (SLOWER.test(text)) {
		return SLOWER_RATIO;
	}
	return FASTER.test(text) ? FASTER_RATIO : null;
}

function strengthOf(text: string): number {
	if (MOLTO.test(text)) {
		return MOLTO_POWER;
	}
	return POCO.test(text) ? POCO_POWER : 1;
}
