import type { Bounded } from './decoration.js';
import type { DrawEvent } from './drawing.js';
import type { Element } from './element.js';
import type { Note } from './note.js';
export interface MouseTargetEvent {
    readonly target: Element | null;
    readonly point: {
        x: number;
        y: number;
    };
    readonly native: MouseEvent;
}
export interface PointerTargetEvent extends MouseTargetEvent {
    readonly native: PointerEvent;
}
export interface HoverEvent {
    readonly target: Element | null;
    readonly point: {
        x: number;
        y: number;
    } | null;
}
export interface ScoreScrollEvent {
    readonly left: number;
    readonly top: number;
    readonly native: Event;
}
export interface ScoreResizeEvent {
    readonly width: number;
    readonly height: number;
}
export interface ScoreRenderEvent {
    readonly stepId: number;
    readonly cached: boolean;
}
export type ScoreEventMap = {
    pointermove: PointerTargetEvent;
    pointerdown: PointerTargetEvent;
    pointerup: PointerTargetEvent;
    click: PointerTargetEvent;
    dblclick: MouseTargetEvent;
    contextmenu: MouseTargetEvent;
    hover: HoverEvent;
    scroll: ScoreScrollEvent;
    resize: ScoreResizeEvent;
    draw: DrawEvent;
    complete: undefined;
    render: ScoreRenderEvent;
};
export interface CursorChangeEvent {
    readonly timeMs: number;
    readonly timeBeats: number;
    readonly index: number;
    readonly position: Bounded;
    readonly active: readonly Note[];
    readonly highlighted: readonly Note[];
    readonly started: readonly Note[];
    readonly sustained: readonly Note[];
    readonly stopped: readonly Note[];
    readonly done: boolean;
}
export interface CursorVisibilityEvent {
    readonly fullyVisible: boolean;
}
export type CursorEventMap = {
    change: CursorChangeEvent;
    visibility: CursorVisibilityEvent;
    dispose: undefined;
};
