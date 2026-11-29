// © 2026 Adobe. MIT License. See /LICENSE for details.
import { margin } from "./constant.margin.js";
import type { Box } from "./type.box.js";
import type { Point } from "./type.point.js";

/**
 * How far a link runs straight out of `point` on a `side` of what it joins before it may turn: `margin` past it, and
 * past each of `boxes` holding it, so it turns on the line just outside them.
 */
export const exitOf = (boxes: readonly Box[], point: Point, side: "left" | "right"): number => {
    let x = side === "right" ? point.x + margin : point.x - margin;
    for (const box of boxes) {
        if (box.left > point.x || point.x > box.right || box.top >= point.y || point.y >= box.bottom) continue;
        x = side === "right" ? Math.max(x, box.right + margin) : Math.min(x, box.left - margin);
    }
    return x;
};
