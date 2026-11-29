import { BarNote } from 'vexflow/core';
export declare class DocumentBarNote extends BarNote {
    private barColor;
    setColor(color: string | null): this;
    draw(): void;
}
