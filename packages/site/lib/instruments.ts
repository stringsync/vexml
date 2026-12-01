/* The piano the site plays through. */
export const GRAND_PIANO = 'acoustic_grand_piano';

/* What a first visit opens with. A marimba's short, dry notes make a rhythm easy to follow
 * against the moving cursor, which is what this site is for. */
export const OPENING_INSTRUMENT = 'marimba';

export interface InstrumentOption {
	readonly label: string;
	readonly value: string;
	/* General MIDI 0-indexed program number (0-127). */
	readonly program: number;
}

// Popular options for the instrument picker. Values stay stable for saved user preferences, while
// program numbers map each entry onto the General MIDI SoundFont bank. Order is the menu order.
export const INSTRUMENTS: ReadonlyArray<InstrumentOption> = [
	{ label: 'Grand Piano', value: GRAND_PIANO, program: 0 },
	{ label: 'Electric Piano', value: 'electric_piano_1', program: 4 },
	{ label: 'Harpsichord', value: 'harpsichord', program: 6 },
	{ label: 'Acoustic Guitar', value: 'acoustic_guitar_nylon', program: 24 },
	{ label: 'Vibraphone', value: 'vibraphone', program: 11 },
	{ label: 'Marimba', value: 'marimba', program: 12 },
	{ label: 'Church Organ', value: 'church_organ', program: 19 },
	{ label: 'Violin', value: 'violin', program: 40 },
	{ label: 'Cello', value: 'cello', program: 42 },
	{ label: 'Flute', value: 'flute', program: 73 },
	{ label: 'Trumpet', value: 'trumpet', program: 56 },
];

const OPENING_PROGRAM =
	INSTRUMENTS.find((item) => item.value === OPENING_INSTRUMENT)?.program ?? 12;

export function programForInstrument(name: string): number {
	return (
		INSTRUMENTS.find((item) => item.value === name)?.program ?? OPENING_PROGRAM
	);
}
