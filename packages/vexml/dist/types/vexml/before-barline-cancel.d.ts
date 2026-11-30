import { CancellingKeySignature } from './cancelling-key-signature.js';
export declare class BeforeBarlineCancel extends CancellingKeySignature {
    static get CATEGORY(): string;
    constructor(cancelKeySpec: string, keyClef: string);
}
