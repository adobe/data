// © 2026 Adobe. MIT License. See /LICENSE for details.
import { margin } from "./constant.margin.js";
import { wallClearance } from "./constant.wall-clearance.js";
import type { Box } from "./type.box.js";
import type { Point } from "./type.point.js";

/**
 * How far a link runs straight out of `point` on a `side` of what it joins before it may turn: `margin` past it, past
 * each of `boxes` holding it, so it turns on the line just outside them, and `wallClearance` past the border of a wall
 * it lies on that side of, as a module's port does, so it turns between the borders of the folders around it.
 */
export const exitOf = (boxes: readonly Box[], walls: readonly Box[], point: Point, side: "left" | "right"): number => {
    let x = side === "right" ? point.x + margin : point.x - margin;
    for (const box of boxes) {
        if (box.left > point.x || point.x > box.right || box.top >= point.y || point.y >= box.bottom) continue;
        x = side === "right" ? Math.max(x, box.right + margin) : Math.min(x, box.left - margin);
    }
    for (const wall of walls) {
        if (wall.top > point.y || point.y > wall.bottom) continue;
        if (side === "right" && Math.abs(point.x - wall.right) <= 1) x = Math.max(x, wall.right + wallClearance);
        if (side === "left" && Math.abs(point.x - wall.left) <= 1) x = Math.min(x, wall.left - wallClearance);
    }
    return x;
};
