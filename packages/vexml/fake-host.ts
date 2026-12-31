import { Dispatcher, type Events } from 'core/events';
import type { Rect } from 'core/geometry';
import { FakeLayer } from './fake-layer';
import { FakeLoupe } from './fake-loupe';
import { FakeMarker } from './fake-marker';
import { FakeScroller } from './fake-scroller';
import type { ColoredGlyph, GlyphColorChannel } from './glyph-color-overrides';
import type { Host, HostEventMap } from './host';
import type { Layer, LayerKind } from './layer';
import type { LoupeOptions } from './loupe';
import type { VoiceFocus } from './voice-filter';

/* Fake fulfilling the Host seam (preferred over mocks); records the layers it made, the listeners
 * it was given and the relayouts/disposal it was told about. Client coords are score coords
 * (identity transform), so a test asserts on the point it passed in. Test-only, excluded from the
 * published package via package.json "files". */
export class FakeHost implements Host {
	private readonly dispatcher = new Dispatcher<HostEventMap>();
	/* Live listeners per event type, so a test can assert a subscription was released: a
	 * Dispatcher doesn't report its own. */
	readonly listeners = new Map<keyof HostEventMap, number>();
	readonly events: Events<HostEventMap> = {
		on: (type, listener, opts) => {
			this.count(type, 1);
			const unlisten = this.dispatcher.events.on(type, listener, opts);
			return () => {
				this.count(type, -1);
				unlisten();
			};
		},
		all: (listener, opts) => this.dispatcher.events.all(listener, opts),
	};
	readonly dom = Object.assign(new EventTarget(), { style: { cursor: '' } });
	readonly scrollTarget = new EventTarget();
	readonly created: FakeLayer[] = [];
	readonly markers: FakeMarker[] = [];
	readonly loupes: FakeLoupe[] = [];
	readonly scroller = new FakeScroller();
	scroll = { left: 0, top: 0 };
	relayoutLayersCalls = 0;
	flushCalls = 0;
	maxHeight: number | null = null;
	voiceFocus: VoiceFocus | null = null;
	voiceFocusCalls: Array<VoiceFocus | null> = [];
	glyphColors = new Map<GlyphColorChannel, readonly ColoredGlyph[]>();
	glyphColorCalls: Array<{
		channel: GlyphColorChannel;
		entries: readonly ColoredGlyph[];
	}> = [];
	pixelRatio = 1;
	readonly paintedRegions: Array<{
		ctx: CanvasRenderingContext2D;
		region: Rect;
		scale: number;
	}> = [];
	disposed = false;

	private count(type: keyof HostEventMap, delta: number): void {
		this.listeners.set(type, (this.listeners.get(type) ?? 0) + delta);
	}

	toScoreSpace(clientX: number, clientY: number): { x: number; y: number } {
		return { x: clientX, y: clientY };
	}

	/* Test hook: fire a host resize the way a real ResizeObserver would. */
	resize(size: { width: number; height: number }): void {
		this.dispatcher.dispatch('resize', size);
	}

	/* Test hook: fire a host scroll the way the real window listener would. */
	scrolled(): void {
		this.dispatcher.dispatch('scroll');
	}

	createLayer(kind: LayerKind, zIndex?: number): Layer {
		const layer = new FakeLayer({ kind, zIndex });
		this.created.push(layer);
		return layer;
	}

	createMarker(zIndex?: number): FakeMarker {
		const marker = new FakeMarker(zIndex);
		this.markers.push(marker);
		return marker;
	}

	createLoupe(options: Required<LoupeOptions>): FakeLoupe {
		const loupe = new FakeLoupe(options);
		this.loupes.push(loupe);
		return loupe;
	}

	clientRectOf(rect: Rect): DOMRect {
		return { x: rect.x, y: rect.y, width: rect.w, height: rect.h } as DOMRect;
	}

	/* Test hook: whether a pointer anywhere lands on something covering the score. */
	obscured = false;

	obscures(_clientX: number, _clientY: number): boolean {
		return this.obscured;
	}

	viewportRect(): DOMRect {
		return { x: 0, y: 0, width: 0, height: 0 } as DOMRect;
	}

	relayoutLayers(): void {
		this.relayoutLayersCalls++;
	}

	flush(): void {
		this.flushCalls++;
	}

	setMaxHeight(px: number | null): void {
		this.maxHeight = px;
	}

	setVoiceFocus(focus: VoiceFocus | null): void {
		this.voiceFocus = focus;
		this.voiceFocusCalls.push(focus);
	}

	getVoiceFocus(): VoiceFocus | null {
		return this.voiceFocus;
	}

	setGlyphColors(
		channel: GlyphColorChannel,
		entries: readonly ColoredGlyph[],
	): void {
		this.glyphColors.set(channel, entries);
		this.glyphColorCalls.push({ channel, entries });
	}

	paintEngraving(
		ctx: CanvasRenderingContext2D,
		region: Rect,
		scale: number,
	): void {
		if (this.disposed) {
			throw new Error('vexml: the score was disposed');
		}
		this.paintedRegions.push({ ctx, region, scale });
	}

	dispose(): void {
		this.disposed = true;
	}
}
