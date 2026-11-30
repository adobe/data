// © 2026 Adobe. MIT License. See /LICENSE for details.
import { crossingsBetween } from "./function.crossings-between.js";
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
            const second = shapes[b];
            if (b === a || (inChosen.has(b) && b < a) || nets[b] === net || second === undefined) continue;
            count += crossingsBetween(first, second);
        }
    }
    return count;
};
