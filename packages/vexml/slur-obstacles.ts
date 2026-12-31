import { Articulation, Modifier, type StaveNote, Stem } from 'vexflow/core';
import { FingeringAnnotation } from './fingering-annotation';
import { StaveArticulation } from './stave-articulation';
import { VexmlStaveNote } from './vexml-stave-note';

/** How many px cheaper the other side must score before it replaces the rules' side. */
const PREFERRED_SIDE_BONUS = 8;

/* What stands in a slur's way: the drawn extents of the notes, marks and accidentals under it. */
export class SlurObstacles {
	/*
	 * Scores the slur bowing up and bowing down and returns the cheaper side. A side costs
	 * what the notes under the bow stand past the chord joining its two ends on that side
	 * (so a side another voice or a high note sits in costs more), plus half of each stem
	 * that points into the bow, which the bow has to leave through. The side the rules
	 * chose carries `PREFERRED_SIDE_BONUS` px off, so only a clear win moves it.
	 */
	cheaperSide(
		from: StaveNote,
		to: StaveNote,
		span: StaveNote[],
		preferUp: boolean,
	): boolean {
		const xL = from.getAbsoluteX();
		const width = to.getAbsoluteX() - xL;
		const costOf = (up: boolean) => {
			const dir = up ? -1 : 1;
			const headY = (n: StaveNote) => {
				const { yTop, yBottom } = n.getNoteHeadBounds();
				return up ? yTop : yBottom;
			};
			const yL = headY(from);
			const yR = headY(to);
			let cost = 0;
			for (const n of span) {
				if (n === from || n === to) {
					continue;
				}
				const s = width ? (n.getAbsoluteX() - xL) / width : 0.5;
				const extents = this.noteExtents(n);
				const y = up ? extents.top : extents.bottom;
				cost += Math.max(0, dir * (y - (yL + s * (yR - yL))));
			}
			for (const n of [from, to]) {
				if (n.hasStem() && (n.getStemDirection() === 1) === up) {
					const { topY, baseY } = n.getStemExtents();
					cost += Math.abs(topY - baseY) / 2;
				}
			}
			return cost - (up === preferUp ? PREFERRED_SIDE_BONUS : 0);
		};
		return costOf(true) <= costOf(false);
	}

	/*
	 * The highest (smallest y) and lowest (largest y) drawn point of a note,
	 * covering both its noteheads and, when present, its stem tip.
	 */
	noteExtents(note: StaveNote): { top: number; bottom: number } {
		const { yTop, yBottom } = note.getNoteHeadBounds();
		let top = yTop;
		let bottom = yBottom;
		if (note.hasStem()) {
			const { topY, baseY } = note.getStemExtents();
			top = Math.min(top, topY, baseY);
			bottom = Math.max(bottom, topY, baseY);
		}
		if (note instanceof VexmlStaveNote) {
			const opposite = note.getOppositeStemExtents();
			if (opposite) {
				top = Math.min(top, opposite.topY, opposite.baseY);
				bottom = Math.max(bottom, opposite.topY, opposite.baseY);
			}
		}
		return { top, bottom };
	}

	/*
	 * How far a note's articulations reach on one side, or null when it has none there. Read
	 * off the drawn marks: vexflow only settles where a mark sits (stacked over its
	 * neighbours, lifted off a beam) while drawing it, and both slur passes run after the
	 * notes have drawn.
	 */
	marksOnSide(
		note: StaveNote,
		above: boolean,
		includeOutsideSlur = true,
	): { top: number; bottom: number } | null {
		const side = above ? Modifier.Position.ABOVE : Modifier.Position.BELOW;
		let top = Infinity;
		let bottom = -Infinity;
		for (const mod of note.getModifiers()) {
			if (mod instanceof Articulation && mod.getPosition() === side) {
				if (mod instanceof StaveArticulation && mod.fermata) {
					continue;
				}
				if (
					!includeOutsideSlur &&
					mod instanceof StaveArticulation &&
					mod.sitsOutsideSlur(note)
				) {
					continue;
				}
				const box = mod.getBoundingBox();
				top = Math.min(top, box.getY());
				bottom = Math.max(bottom, box.getY() + box.getH());
			}
		}
		return top === Infinity ? null : { top, bottom };
	}

	/** Pinned vertical bounds and half-width of fingerings sitting under a slur on `above` side. */
	fingeringsOnSide(
		note: StaveNote,
		above: boolean,
	): { top: number; bottom: number; halfWidth: number } | null {
		let top = Infinity;
		let bottom = -Infinity;
		let halfWidth = 0;
		for (const mod of note.getModifiers()) {
			if (
				!(mod instanceof FingeringAnnotation) ||
				mod.below === above ||
				mod.clearedOverSlur
			) {
				continue;
			}
			const bounds = mod.inkVerticalBounds();
			if (!bounds) {
				continue;
			}
			top = Math.min(top, bounds.top);
			bottom = Math.max(bottom, bounds.bottom);
			halfWidth = Math.max(halfWidth, mod.getWidth() / 2, 4);
		}
		return top === Infinity ? null : { top, bottom, halfWidth };
	}

	/** Bounding boxes of any fermatas attached on the given side of `note`. */
	fermataBoxes(note: StaveNote, above: boolean) {
		const side = above ? Modifier.Position.ABOVE : Modifier.Position.BELOW;
		return note
			.getModifiers()
			.filter(
				(mod): mod is StaveArticulation =>
					mod instanceof StaveArticulation &&
					mod.fermata &&
					mod.getPosition() === side,
			)
			.map((mod) => mod.getBoundingBox());
	}

	/** Whether `note` carries a tenuto line on the given side (Behind Bars p. 122). */
	hasTenutoOnSide(note: StaveNote, above: boolean): boolean {
		const side = above ? Modifier.Position.ABOVE : Modifier.Position.BELOW;
		return note
			.getModifiers()
			.some(
				(mod) =>
					mod instanceof Articulation &&
					mod.getPosition() === side &&
					mod.type === 'a-',
			);
	}

	/** Horizontal span and top Y of an upward stem's drawn flag, or null when absent. */
	upwardFlagSpan(
		note: StaveNote,
	): { left: number; right: number; top: number } | null {
		if (!note.shouldDrawFlag() || note.getStemDirection() !== Stem.UP) {
			return null;
		}
		const { topY, baseY } = note.getStemExtents();
		const left = note.getStemX();
		const flag = (note as unknown as { flag?: { getWidth(): number } }).flag;
		const width = flag ? flag.getWidth() : 0;
		return {
			left,
			right: left + width,
			top: Math.min(topY, baseY),
		};
	}

	accidentalBoxes(note: StaveNote) {
		return note
			.getModifiers()
			.filter((mod) => mod.getCategory() === 'Accidental')
			.map((mod) => mod.getBoundingBox());
	}
}
