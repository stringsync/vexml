import type { KeySignature } from 'vexflow/core';
import { type KeyPitch, StaffKeySignature } from './staff-scaled-signatures.js';
export declare class CancellingKeySignature extends StaffKeySignature {
    private readonly keyClef;
    private readonly naturalsAfter;
    private naturalsBefore;
    constructor(keySpec: string, cancelKeySpec: string | undefined, keyClef: string, naturalsAfter: boolean);
    protected pitchOf(acc: {
        type: string;
        line: number;
    }): KeyPitch;
    protected convertAccLines(_clef: string, type?: string, accList?: Array<{
        type: string;
        line: number;
    }>): void;
    protected convertToCancelAccList(spec: string): ReturnType<KeySignature['convertToCancelAccList']>;
    protected convertToAlterAccList(alterKeySpec: string[]): void;
}
