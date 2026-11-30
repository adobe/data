// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Point } from "./type.point.js";
import type { Stretch } from "./type.stretch.js";
import type { Shape } from "./type.shape.js";

/** A link's runs across and down, and its bounds. */
export const shapeOf = (points: readonly Point[]): Shape => {
    const across: Stretch[] = [], down: Stretch[] = [];
    // Each straight run whole, from corner to corner, so a crossing at a point the router passed through counts.
    let last: { readonly list: Stretch[]; readonly index: number } | null = null;
    for (let at = 1; at < points.length; at++) {
        const a = points[at - 1], b = points[at];
        if (a === undefined || b === undefined || (a.x === b.x && a.y === b.y)) continue;
        const horizontal = a.y === b.y, list = horizontal ? across : down;
        const line = horizontal ? a.y : a.x, low = horizontal ? Math.min(a.x, b.x) : Math.min(a.y, b.y), high = horizontal ? Math.max(a.x, b.x) : Math.max(a.y, b.y);
        const previous = last?.list === list ? list[last.index] : undefined;
        if (previous !== undefined && previous.at === line && (previous.high === low || previous.low === high)) {
            list[last?.index ?? 0] = { at: line, low: Math.min(previous.low, low), high: Math.max(previous.high, high) };
            continue;
        }
        list.push({ at: line, low, high });
        last = { list, index: list.length - 1 };
    }
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    for (const { x, y } of points) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
    }
    return { across, down, left, right, top, bottom };
};
