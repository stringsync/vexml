import {
	type AlignmentTickContexts,
	BarNote,
	ClefNote,
	Formatter,
	type FormatterOptions,
	Fraction,
	Metrics,
	ModifierContext,
	type RenderContext,
	type Stave,
	type Tickable,
	TickContext,
	type Voice,
} from 'vexflow/core';
import { HarmonyModifierContext } from './harmony-modifier-context';
import { MidKeyNote } from './mid-key-note';
import { MidTimeNote } from './mid-time-note';

export interface AlignedFormatterOptions extends FormatterOptions {
	/** Per-tickable minimum horizontal span (px) from the tickable's anchor x to the next
	 * tick context or barline, so crowded chord symbols sit on one row. */
	harmonySpans?: ReadonlyMap<Tickable, number>;
}

/*
 * Formatter subclass that keeps mid-measure inline tickables (BarNote, ClefNote,
 * MidKeyNote, MidTimeNote) from shifting subsequent notes' ticks (Behind Bars p. 176),
 * and reserves horizontal room on crowded chord-symbol beats.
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
	private readonly harmonySpans: ReadonlyMap<Tickable, number> | undefined;

	constructor(opts?: AlignedFormatterOptions) {
		super(opts);
		this.harmonySpans = opts?.harmonySpans;
	}

	override createModifierContexts(voices: Voice[]): void {
		const hasHarmonySpans =
			this.harmonySpans !== undefined && this.harmonySpans.size > 0;
		const inline = hasInlineTickable(voices);
		if (!inline && !hasHarmonySpans) {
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
				if (inline && isInlineTickable(tickable)) {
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
					modifierContext = hasHarmonySpans
						? new HarmonyModifierContext()
						: new ModifierContext();
					contexts.push(modifierContext);
					staveMap[integerTicks] = modifierContext;
				}
				tickable.addToModifierContext(modifierContext);
				const span = this.harmonySpans?.get(tickable);
				if (
					span !== undefined &&
					span > 0 &&
					modifierContext instanceof HarmonyModifierContext
				) {
					modifierContext.reserveRightSpan(tickable, span);
				}
				ticksUsed.add(tickable.getTicks());
			}
		}
		this.modifierContexts.push({
			map: tickToContextMap,
			array: contexts,
			resolutionMultiplier,
		});
	}

	override preFormat(
		justifyWidth = 0,
		renderingContext?: RenderContext,
		voices?: Voice[],
		stave?: Stave,
	): number {
		const cost = super.preFormat(justifyWidth, renderingContext, voices, stave);
		if (justifyWidth <= 0) {
			return cost;
		}
		const contexts = this.getTickContexts();
		const list = contexts?.list;
		if (!list || list.length <= 20) {
			return cost;
		}
		const first = contexts.map[list[0] as number];
		const last = contexts.map[list[list.length - 1] as number];
		if (!first || !last) {
			return cost;
		}
		const adjustedJustifyWidth =
			justifyWidth -
			last.getMetrics().notePx -
			last.getMetrics().totalRightPx -
			first.getMetrics().totalLeftPx;
		if (adjustedJustifyWidth <= 0) {
			return cost;
		}
		const configMinPadding = Metrics.get('Stave.endPaddingMin') as number;
		const configMaxPadding = Metrics.get('Stave.endPaddingMax') as number;
		const leftPadding = Metrics.get('Stave.padding') as number;
		let lastTickablePadding = 0;
		const lastTickable = last.getMaxTickable();
		if (lastTickable) {
			const voice = lastTickable.getVoice();
			if (voice.getTicksUsed().value() <= voice.getTotalTicks().value()) {
				lastTickablePadding =
					voice.softmax(last.getMaxTicks().value()) * adjustedJustifyWidth -
					(lastTickable.getWidth() + leftPadding);
			}
		}
		const paddingMax =
			configMaxPadding * 2 < lastTickablePadding
				? lastTickablePadding
				: configMaxPadding;
		const paddingMin = paddingMax - (configMaxPadding - configMinPadding);
		const maxX = adjustedJustifyWidth - paddingMin;
		const firstX = first.getX();
		const actualWidth = last.getX() - firstX;
		// VexFlow's calculateIdealDistances caps negative shifts with
		// `adjustedJustifyWidth * 0.05`, which turns negative when a bar holds more
		// than 20 tick contexts and makes preFormat oscillate and terminate far short
		// of maxX. Stretch the converged positions across the shortfall so dense bars
		// fill cleanly to the closing barline without disturbing normal bars.
		if (actualWidth <= 0 || actualWidth + paddingMax >= maxX - 1) {
			return cost;
		}
		const scale = maxX / actualWidth;
		const centerX = adjustedJustifyWidth / 2;
		for (let i = 1; i < list.length; i++) {
			const ctx = contexts.map[list[i] as number];
			if (!ctx) {
				continue;
			}
			ctx.setX(firstX + (ctx.getX() - firstX) * scale);
			for (const tickable of ctx.getCenterAlignedTickables()) {
				tickable.setCenterXShift(centerX - ctx.getX());
			}
		}
		return this.evaluate();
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
