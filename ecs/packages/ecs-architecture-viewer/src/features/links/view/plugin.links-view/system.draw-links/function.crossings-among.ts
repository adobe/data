// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Stretch } from "./type.stretch.js";
import type { Shape } from "./type.shape.js";

/**
 * How many times the links `among` cross links of other nets, by their `shapes`, `shapeOf`, in their `nets`; a pair
 * among `among` counted once.
 */
export const crossingsAmong = (shapes: readonly Shape[], nets: readonly string[], among: readonly number[]): number => {
    const inChosen = new Set(among);
    let count = 0;
    for (const a of among) {
        const first = shapes[a], net = nets[a];
        if (first === undefined) continue;
        for (let b = 0; b < shapes.length; b++) {
            if (b === a || (inChosen.has(b) && b < a) || nets[b] === net) continue;
            const second = shapes[b];
            if (second === undefined || second.left > first.right || first.left > second.right || second.top > first.bottom || first.top > second.bottom) continue;
            count += crossingsBetween(first.across, second.down) + crossingsBetween(second.across, first.down);
        }
    }
    return count;
};

/** How many runs across cross runs down strictly inside both. */
const crossingsBetween = (across: readonly Stretch[], down: readonly Stretch[]): number => {
    let count = 0;
    for (const h of across) for (const v of down) if (h.low + inset < v.at && v.at < h.high - inset && v.low + inset < h.at && h.at < v.high - inset) count++;
    return count;
};

/** How far inside a run's ends a crossing must be: a link's own corner, or a point it shares, isn't one. */
const inset = 0.5;
