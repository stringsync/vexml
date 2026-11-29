import { type Note } from 'vexflow/core';
import { StaveArticulation } from './stave-articulation.js';
export declare abstract class CanvasTechnical extends StaveArticulation {
    protected center(note: Note): {
        x: number;
        y: number;
    };
    inkBounds(): {
        x: number;
        y: number;
        w: number;
        h: number;
    };
}
