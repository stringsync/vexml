import type { AsyncResource } from 'core/disposable';

/**
 * One open tab. The page's document lives in the browser process, not this one, so the
 * only bridge is by name and by value: scripts loaded at open() register functions on
 * globalThis, call() invokes one, and everything crossing either way must be
 * structured-cloneable (a string or a plain object, never a DOM node or a closure).
 */
export interface Tab extends AsyncResource {
	/** False once the underlying browser tab has crashed or closed. */
	readonly alive: boolean;
	/** Invoke `globalThis[name](arg)` inside the page and return its awaited result.
	 * Throws if no script registered `name`. */
	call<T = void>(name: string, arg?: unknown): Promise<T>;
	/** Screenshot the element `selector` matches, as a PNG. */
	screenshot(selector: string): Promise<Buffer>;
	/** Resize the tab's viewport. */
	resize(width: number, height: number): Promise<void>;
	/** Slow the tab's CPU by `rate` (DevTools' CPU throttling: 4 is "4x slowdown"); 1 restores
	 * full speed. */
	throttle(rate: number): Promise<void>;
	/** Closes the tab. */
	disposeAsync(): Promise<void>;
}
