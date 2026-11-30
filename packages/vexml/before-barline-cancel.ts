import { CancellingKeySignature } from './cancelling-key-signature';

/*
 * The naturals of a <cancel location="before-barline"> alone, hung at the end of the measure
 * before the key change. vexflow's Stave.format sorts END modifiers so a KeySignature lands
 * after the end barline, its order for a courtesy key; a single stave draws that barline
 * itself (a multi-stave system's connector draws it at the stave edge instead), so the
 * naturals went after it. A category of its own sorts against nothing, so it stays where it
 * was added, before the barline. vexflow keeps no metrics for KeySignature, so the glyphs
 * draw the same.
 */
export class BeforeBarlineCancel extends CancellingKeySignature {
	static override get CATEGORY(): string {
		return 'BeforeBarlineCancel';
	}

	constructor(cancelKeySpec: string, keyClef: string) {
		super('C', cancelKeySpec, keyClef, false);
	}
}
