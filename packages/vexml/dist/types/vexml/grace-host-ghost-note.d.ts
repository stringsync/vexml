import { GhostNote, type ModifierContext } from 'vexflow/core';
export declare class GraceHostGhostNote extends GhostNote {
    addToModifierContext(mc: ModifierContext): this;
    preFormat(): this;
    draw(): void;
}
