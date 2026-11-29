import { type ModifierContext } from 'vexflow/core';
/**
 * Behind Bars p. 313: when three voices share a stave and two have stems in
 * the same direction, displace the lower same-direction voice to the right,
 * overlapping noteheads vertically where pitches allow. Overriding that rule,
 * if only one of the two same-direction voices carries a flag or beam, move
 * that voice to the right clear of the other notehead so its stem and beam
 * do not collide.
 */
export declare function offsetThreeVoices(context: ModifierContext, members: ReturnType<ModifierContext['getMembers']>): boolean;
