import {
	type AlignmentTickContexts,
	BarNote,
	ClefNote,
	Formatter,
	Fraction,
	ModifierContext,
	type Stave,
	type Tickable,
	TickContext,
	type Voice,
} from 'vexflow/core';
import { MidKeyNote } from './mid-key-note';
import { MidTimeNote } from './mid-time-note';

/*
 * Formatter subclass that keeps mid-measure inline tickables (BarNote, ClefNote,
 * MidKeyNote, MidTimeNote) from shifting subsequent notes' ticks (Behind Bars p. 176).
 * VexFlow's Formatter advances its tick cursor by their intrinsic 'b' duration (64 ticks)
 * even though they set ignoreTicks = true, so an inline divider or signature in one voice
 * or part steals the tick context of the simultaneous note or rest in another voice/part
 * and pushes every later note in its own voice out of alignment.
 *
 * Here, each inline tickable gets its own tick context just before the beat it precedes
 * without advancing the voice's tick cursor, so simultaneous notes and rests across parts
 * (and across voices on the same staff) keep sharing the same tick context while each
 * mid-measure divider or signature still reserves horizontal room to the left of its beat.
 */
export class AlignedFormatter extends Formatter {
	override createModifierContexts(voices: Voice[]): void {
		if (!hasInlineTickable(voices)) {
			super.createModifierContexts(voices);
			return;
		}
		const resolutionMultiplier = Formatter.getResolutionMultiplier(voices);
		const tickToContextMap = new Map<
			Stave | undefined,
			Record<number, ModifierContext>
		>();
		const contexts: ModifierContext[] = [];
		for (const voice of voices) {
			const ticksUsed = new Fraction(0, resolutionMultiplier);
			for (const tickable of voice.getTickables()) {
				if (isInlineTickable(tickable)) {
					continue;
				}
				const integerTicks = ticksUsed.numerator;
				const stave = tickable.getStave();
				let staveMap = tickToContextMap.get(stave);
				if (!staveMap) {
					staveMap = {};
					tickToContextMap.set(stave, staveMap);
				}
				let modifierContext = staveMap[integerTicks];
				if (!modifierContext) {
					modifierContext = new ModifierContext();
					contexts.push(modifierContext);
					staveMap[integerTicks] = modifierContext;
				}
				tickable.addToModifierContext(modifierContext);
				ticksUsed.add(tickable.getTicks());
			}
		}
		this.modifierContexts.push({
			map: tickToContextMap,
			array: contexts,
			resolutionMultiplier,
		});
	}

	override createTickContexts(voices: Voice[]): AlignmentTickContexts {
		if (!hasInlineTickable(voices)) {
			return super.createTickContexts(voices);
		}
		const tickToContextMap: Record<number, TickContext> = {};
		const tickList: number[] = [];
		const tickContexts: TickContext[] = [];
		const resolutionMultiplier = Formatter.getResolutionMultiplier(voices);
		voices.forEach((voice, voiceIndex) => {
			const ticksUsed = new Fraction(0, resolutionMultiplier);
			let inlineSlot = 0;
			for (const tickable of voice.getTickables()) {
				const integerTicks = ticksUsed.numerator;
				if (isInlineTickable(tickable)) {
					// Place the inline barline/signature strictly before the beat it precedes
					// (without advancing ticksUsed) so simultaneous notes at integerTicks stay
					// in the same context.
					const inlineTick = integerTicks - 0.5 + inlineSlot * 0.01;
					inlineSlot++;
					let inlineContext = tickToContextMap[inlineTick];
					if (!inlineContext) {
						inlineContext = new TickContext({ tickID: inlineTick });
						tickContexts.push(inlineContext);
						tickToContextMap[inlineTick] = inlineContext;
						tickList.push(inlineTick);
					}
					inlineContext.addTickable(tickable, voiceIndex);
					continue;
				}
				inlineSlot = 0;
				let tickContext = tickToContextMap[integerTicks];
				if (!tickContext) {
					tickContext = new TickContext({ tickID: integerTicks });
					tickContexts.push(tickContext);
					tickToContextMap[integerTicks] = tickContext;
					tickList.push(integerTicks);
				}
				tickContext.addTickable(tickable, voiceIndex);
				ticksUsed.add(tickable.getTicks());
			}
		});
		const sortedList = tickList.sort((a, b) => a - b);
		const sortedContexts = sortedList
			.map((tick) => tickToContextMap[tick])
			.filter((ctx): ctx is TickContext => ctx !== undefined);
		const contexts: AlignmentTickContexts = {
			map: tickToContextMap,
			array: tickContexts,
			list: sortedList,
			resolutionMultiplier,
		};
		TickContext.linkTimeline(sortedContexts);
		for (const context of tickContexts) {
			context.tContexts = tickContexts;
		}
		this.tickContexts = contexts;
		return contexts;
	}
}

function isInlineTickable(tickable: Tickable): boolean {
	return (
		tickable instanceof BarNote ||
		tickable instanceof ClefNote ||
		tickable instanceof MidKeyNote ||
		tickable instanceof MidTimeNote
	);
}

function hasInlineTickable(voices: readonly Voice[]): boolean {
	return voices.some((voice) =>
		voice.getTickables().some((tickable) => isInlineTickable(tickable)),
	);
}
