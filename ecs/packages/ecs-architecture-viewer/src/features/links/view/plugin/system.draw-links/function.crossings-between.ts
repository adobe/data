// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Shape } from "./type.shape.js";
import type { Stretch } from "./type.stretch.js";

/** How many times two links, by their shapes, `shapeOf`, cross: a run down of one crossing a run across of the other strictly inside both. */
export const crossingsBetween = (first: Shape, second: Shape): number => {
    if (second.left > first.right || first.left > second.right || second.top > first.bottom || first.top > second.bottom) return 0;
    return runCrossings(first.across, second.down) + runCrossings(second.across, first.down);
};

/** How many runs across cross runs down strictly inside both. */
const runCrossings = (across: readonly Stretch[], down: readonly Stretch[]): number => {
    let count = 0;
    for (const h of across) for (const v of down) if (h.low + inset < v.at && v.at < h.high - inset && v.low + inset < h.at && h.at < v.high - inset) count++;
    return count;
};

/** How far inside a run's ends a crossing must be: a link's own corner, or a point it shares, isn't one. */
const inset = 0.5;
