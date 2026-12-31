/*
 * Theoretical keys: a <fifths> past ±7 (8 to 14 flats or sharps), which MusicXML allows but
 * names no tonic for. vexml draws one as the seven-accidental key with doubles taking over the
 * first steps of the order: -8 is B𝄫 E♭ A♭ D♭ G♭ C♭ F♭, +11 is F𝄪 C𝄪 G𝄪 D𝄪 A♯ E♯ B♯.
 *
 * The key travels as vexflow's own 'flats_N' / 'sharps_N' spec, so it compares and passes
 * through the specs a key change already carries. vexflow draws those with the doubles last
 * and cancels them out of order, so CancellingKeySignature reads it back with theoreticalKey
 * and draws the seven-accidental key with its first steps altered instead.
 */

/* The most a key can carry: seven doubles. */
const MAX_FIFTHS = 14;

/* vexflow's spec for any integer <fifths>: major key name for -7..+7, or 'flats_N'/'sharps_N' for ±8..±14. */
export function fifthsKeySpec(
	fifths: number | null | undefined,
): string | null {
	if (fifths === null || fifths === undefined || !Number.isInteger(fifths)) {
		return null;
	}
	return FIFTHS_KEYS[fifths + 7] ?? theoreticalKeySpec(fifths);
}

/* vexflow's spec for a theoretical <fifths>, or null for a traditional one (or past ±14). */
export function theoreticalKeySpec(fifths: number | null): string | null {
	if (fifths === null || !Number.isInteger(fifths)) {
		return null;
	}
	const count = Math.abs(fifths);
	if (count <= 7 || count > MAX_FIFTHS) {
		return null;
	}
	return `${fifths < 0 ? 'flats' : 'sharps'}_${count}`;
}

/* A key spec split into the seven-accidental key it draws over and the doubles that take over
 * its first steps; a traditional spec passes through with no doubles. */
export function theoreticalKey(spec: string): {
	base: string;
	doubles: string[];
} {
	const match = /^(flats|sharps)_(\d+)$/.exec(spec);
	const count = Number(match?.[2]);
	if (!match || count <= 7) {
		return { base: spec, doubles: [] };
	}
	const flats = match[1] === 'flats';
	return {
		base: flats ? 'Cb' : 'C#',
		doubles: Array<string>(Math.min(count, MAX_FIFTHS) - 7).fill(
			flats ? 'bb' : '##',
		),
	};
}

/* How many double flats a <fifths> draws: 1 for -8 up to 7 for -14, 0 otherwise. */
export function doubleFlatCount(fifths: number | null): number {
	return theoreticalKeySpec(fifths) && fifths !== null && fifths < 0
		? theoreticalKey(`flats_${-fifths}`).doubles.length
		: 0;
}

const FIFTHS_KEYS = [
	'Cb',
	'Gb',
	'Db',
	'Ab',
	'Eb',
	'Bb',
	'F',
	'C',
	'G',
	'D',
	'A',
	'E',
	'B',
	'F#',
	'C#',
];
