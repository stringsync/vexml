import type { Note as MNote } from '@stringsync/mdom';

/* Scale factor for cue-sized noteheads and their modifiers, matching VexFlow's GraceNote scale. */
export const CUE_HEAD_SCALE = 2 / 3;

/* Scale factor for grace-cue accidentals when `<appearance><note-size type="grace-cue">` is unset. */
export const GRACE_CUE_HEAD_SCALE = 0.5;

/* Scale factor for `<type size="large">` and `<accidental size="large">` when unset in `<appearance>`. */
export const LARGE_HEAD_SCALE = 1.2;

/*
 * A `<cue/>` note is printed small, takes its place in the measure and makes no sound.
 * mdom keeps the element raw, so it is read off the note's children here.
 */
export function isCueNote(note: MNote): boolean {
	return note.child('cue') !== null;
}

/* Whether the note's `<type size="grace-cue">` asks for grace-cue sizing. */
export function isGraceCueSized(note: MNote): boolean {
	return note.child('type')?.getAttribute('size') === 'grace-cue';
}

/*
 * Whether a note is engraved at cue size: a `<cue/>` note, or a `<type size="cue">`
 * (`grace-cue` is a grace note's cue size; a grace is already drawn small). `size="large"`
 * is the opposite, see isLargeNote.
 */
export function isCueSized(note: MNote): boolean {
	const size = note.child('type')?.getAttribute('size');
	return isCueNote(note) || size === 'cue' || size === 'grace-cue';
}

/* Whether the note's `<type size="large">` asks for a larger than normal head. */
export function isLargeNote(note: MNote): boolean {
	return note.child('type')?.getAttribute('size') === 'large';
}
