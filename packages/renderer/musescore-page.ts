import { registerPage } from './page-registry';
import { SvgInkMasks } from './svg-ink-masks';

const STRIPPED_ELEMENTS = new Set(['script', 'foreignobject']);

function sanitizeSvg(svgMarkup: string): SVGSVGElement {
	const parsed = new DOMParser().parseFromString(svgMarkup, 'image/svg+xml');
	const root = parsed.documentElement;
	if (
		root?.localName.toLowerCase() !== 'svg' ||
		parsed.querySelector('parsererror')
	) {
		throw new Error('MuseScore exported no SVG');
	}
	const elements = [root, ...Array.from(root.querySelectorAll('*'))];
	for (const el of elements) {
		if (STRIPPED_ELEMENTS.has(el.localName.toLowerCase())) {
			el.remove();
			continue;
		}
		for (const attr of Array.from(el.attributes)) {
			const name = attr.name.toLowerCase();
			if (name.startsWith('on')) {
				el.removeAttribute(attr.name);
				continue;
			}
			if (
				(name === 'href' || name === 'xlink:href') &&
				!attr.value.trim().startsWith('#')
			) {
				el.removeAttribute(attr.name);
			}
		}
	}
	return document.importNode(root, true) as unknown as SVGSVGElement;
}

/** Keeps MuseScore's SVG and its independent masks on one common capture grid. */
class MusescorePage {
	async mount(input: {
		svg: string;
		boxes: Array<{ x: number; y: number; w: number; h: number }>;
	}) {
		const container = document.getElementById('screenshot');
		if (!container) {
			throw new Error('MuseScore capture container missing');
		}
		const svg = sanitizeSvg(input.svg);
		container.replaceChildren(svg);
		await document.fonts.ready;
		const scale = 130 / 96;
		// MuseScore's cropped export can leave staves and clefs outside its viewBox.
		// Expand the viewport itself: overflow alone still clips SVG image masks.
		const bounds = svg.getBBox();
		// getBBox excludes strokes; leave the capture's margin around the geometry.
		const margin = 10 / scale;
		const originX = bounds.x - margin;
		const originY = bounds.y - margin;
		const width = bounds.width + 2 * margin;
		const height = bounds.height + 2 * margin;
		svg.setAttribute('viewBox', `${originX} ${originY} ${width} ${height}`);
		svg.setAttribute('width', String(width * scale));
		svg.setAttribute('height', String(height * scale));
		const masks = await new SvgInkMasks(container).capture();
		const nonblank = masks.filter((mask) => mask.runs.length > 0);
		const left = Math.min(...nonblank.map((mask) => mask.x));
		const top = Math.min(...nonblank.map((mask) => mask.y));
		const right = Math.max(...nonblank.map((mask) => mask.x + mask.width));
		const bottom = Math.max(...nonblank.map((mask) => mask.y + mask.height));
		let dx = 0;
		let dy = 0;
		if (nonblank.length) {
			dx = 10 - left;
			dy = 10 - top;
			container.style.width = `${right - left + 20}px`;
			container.style.height = `${bottom - top + 20}px`;
			svg.style.position = 'relative';
			svg.style.left = `${dx}px`;
			svg.style.top = `${dy}px`;
			for (const mask of masks) {
				mask.x += dx;
				mask.y += dy;
			}
		}
		const measures = input.boxes.map((box) => ({
			x: (box.x - originX) * scale + dx,
			y: (box.y - originY) * scale + dy,
			w: box.w * scale,
			h: box.h * scale,
		}));
		return { masks, measures };
	}
}
registerPage(new MusescorePage());
