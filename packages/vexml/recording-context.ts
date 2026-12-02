type Fill = { x: number; y: number; w: number; h: number; style: string };
type Clear = { x: number; y: number; w: number; h: number };
type RoundRect = {
	x: number;
	y: number;
	w: number;
	h: number;
	radius: number;
	style: string;
	alpha: number;
};
type ArcFill = {
	x: number;
	y: number;
	radius: number;
	style: string;
	alpha: number;
};

/* Fake fulfilling the 2D context a Layer hands out (preferred over mocks). bun's runtime has no
 * canvas, so this stands in for one and logs what was painted: `ops` in call order for tests that
 * care about sequence, `fills`/`clears` with their rects for tests that care about geometry. Only
 * the members vexml's own drawing touches are implemented, so it is cast to
 * CanvasRenderingContext2D at the seam. Test-only, excluded from the published package via
 * package.json "files". */
export class RecordingContext {
	fillStyle: string | CanvasGradient | CanvasPattern = '#000000';
	strokeStyle = '#000000';
	lineWidth = 1;
	lineCap: CanvasLineCap = 'butt';
	lineJoin: CanvasLineJoin = 'miter';
	globalAlpha = 1;
	font = '';
	textAlign = 'left';
	textBaseline = 'alphabetic';
	readonly canvas = { width: 800, height: 600 } as HTMLCanvasElement;

	/* In call order: 'clear', 'fill:<shape>:<style>', 'stroke:<shape>:<style>', or 'text:<text>:<style>:<font>'. */
	readonly ops: string[] = [];
	readonly fills: Fill[] = [];
	readonly clears: Clear[] = [];
	readonly textPositions: { x: number; y: number }[] = [];
	readonly arcs: { x: number; y: number }[] = [];
	readonly arcFills: ArcFill[] = [];
	readonly roundRects: RoundRect[] = [];

	private shape = '';
	private pendingArc: { x: number; y: number; radius: number } | null = null;
	private pendingRoundRect: {
		x: number;
		y: number;
		w: number;
		h: number;
		radius: number;
	} | null = null;

	/* The context a seam expecting the real DOM type takes. */
	get ctx(): CanvasRenderingContext2D {
		return this as unknown as CanvasRenderingContext2D;
	}

	save(): void {}
	restore(): void {}
	setTransform(): void {}
	setLineDash(): void {}
	rect(): void {}
	clip(): void {}
	beginPath(): void {
		this.shape = '';
		this.pendingArc = null;
		this.pendingRoundRect = null;
	}
	moveTo(): void {}
	lineTo(): void {
		this.shape = 'line';
	}
	arcTo(): void {}
	closePath(): void {}

	clearRect(x: number, y: number, w: number, h: number): void {
		this.ops.push('clear');
		this.clears.push({ x, y, w, h });
	}

	fillRect(x: number, y: number, w: number, h: number): void {
		this.fills.push({ x, y, w, h, style: String(this.fillStyle) });
	}

	ellipse(): void {
		this.shape = 'ellipse';
	}

	arc(x: number, y: number, radius = 0): void {
		this.arcs.push({ x, y });
		this.pendingArc = { x, y, radius };
		this.shape = 'arc';
	}

	roundRect(x = 0, y = 0, w = 0, h = 0, radii: number | number[] = 0): void {
		const radius = Array.isArray(radii) ? (radii[0] ?? 0) : radii;
		this.pendingRoundRect = { x, y, w, h, radius };
		this.shape = 'roundRect';
	}

	bezierCurveTo(): void {
		this.shape = 'bezier';
	}

	stroke(): void {
		this.ops.push(`stroke:${this.shape}:${String(this.strokeStyle)}`);
	}

	fill(): void {
		this.ops.push(`fill:${this.shape}:${String(this.fillStyle)}`);
		if (this.shape === 'roundRect' && this.pendingRoundRect) {
			this.roundRects.push({
				...this.pendingRoundRect,
				style: String(this.fillStyle),
				alpha: this.globalAlpha,
			});
		}
		if (this.shape === 'arc' && this.pendingArc) {
			this.arcFills.push({
				...this.pendingArc,
				style: String(this.fillStyle),
				alpha: this.globalAlpha,
			});
		}
	}

	strokeText(text: string): void {
		this.ops.push(
			`strokeText:${text}:${String(this.strokeStyle)}:${this.font}`,
		);
	}

	fillText(text: string, x: number, y: number): void {
		this.textPositions.push({ x, y });
		this.ops.push(`text:${text}:${String(this.fillStyle)}:${this.font}`);
	}
}
