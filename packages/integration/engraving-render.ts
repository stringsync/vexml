import type { Image } from '@vexml/renderer';
import { collectEngraving } from './engraving-collect';
import { writeGeometry } from './engraving-geometry';
import { Engraving } from './engraving-model';
import { testing } from './setup';

/** Renders one of the engraving fixtures and reads its geometry. */
export async function engrave(file: string, rule = file): Promise<Engraving> {
	const { base } = await renderFixture(file);
	return base.withRule(rule);
}

/** Renders one of the engraving fixtures for its screenshot. */
export async function draw(file: string): Promise<Image> {
	const { image } = await renderFixture(file);
	return image;
}

/** A length in stave-spaces, to the nearest quarter: the unit Behind Bars measures in. */
export function quarters(px: number, space: number): number {
	// `|| 0` turns a rounded -0 into 0, which `toMatchMeasurements` tells apart.
	return Math.round((px / space) * 4) / 4 || 0;
}

/** Throws unless the value is there; for the notes and inks a fixture is known to hold. */
export function must<T>(value: T | undefined | null, what: string): T {
	if (value === undefined || value === null) {
		throw new Error(`the fixture has no ${what}`);
	}
	return value;
}

interface CachedFixture {
	base: Engraving;
	image: Image;
}

const fixtures = new Map<string, Promise<CachedFixture>>();

function renderFixture(file: string): Promise<CachedFixture> {
	const existing = fixtures.get(file);
	if (existing) {
		return existing;
	}
	const pending = (async () => {
		const { result, image } = await testing.eval(
			`engraving/${file}.musicxml`,
			{},
			collectEngraving,
		);
		const base = new Engraving(result, { image });
		writeGeometry(file, base);
		return { base, image };
	})();
	pending.catch(() => {
		if (fixtures.get(file) === pending) {
			fixtures.delete(file);
		}
	});
	fixtures.set(file, pending);
	return pending;
}
