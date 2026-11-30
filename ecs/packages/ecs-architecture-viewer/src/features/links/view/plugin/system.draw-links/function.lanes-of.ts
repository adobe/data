// © 2026 Adobe. MIT License. See /LICENSE for details.
import { margin } from "./constant.margin.js";
import { portSpacing } from "./constant.port-spacing.js";
import { exitOf } from "./function.exit-of.js";
import type { Box } from "./type.box.js";
import type { Clearances } from "./type.clearances.js";
import type { Point } from "./type.point.js";

/**
 * The heights at which a link from `point`, on a `side` of what it joins inside `border`, reaches that side of the
 * border with no more than a turn up or down out of it, around `boxes`, nearest first: its own height where nothing is
 * between them, else the lines just above and below what is, and a few more past them, a port's spacing apart, or the
 * `midlines` of gaps `clearances` keep links on; none that `clearances` keep runs across off.
 */
export const lanesOf = (boxes: readonly Box[], point: Point, side: "left" | "right", border: Box, clearances: Clearances = none): number[] => {
    const exit = exitOf(boxes, [], point, side);
    const from = Math.min(exit, side === "right" ? border.right : border.left), to = Math.max(exit, side === "right" ? border.right : border.left);
    const across = boxes.filter(box => box.left - margin < to && from < box.right + margin);
    const heights = new Set([point.y, ...across.flatMap(box => [...steps.flatMap(step => [box.top - margin - step, box.bottom + margin + step]),
        ...clearances.midlines.filter(midline => box.top - 2 * margin <= midline && midline <= box.bottom + 2 * margin)])]);
    // The zones across and the boxes beside the exit in the way of any height, found once.
    const zones = clearances.horizontal.filter(zone => !(zone.left >= to || from >= zone.right));
    const beside = boxes.filter(box => !(box.left - margin >= exit || exit >= box.right + margin));
    return [...heights].filter(height => {
        if (height <= border.top || height >= border.bottom) return false;
        const low = Math.min(height, point.y), high = Math.max(height, point.y);
        return across.every(box => box.top - margin >= height || height >= box.bottom + margin)
            && zones.every(zone => zone.top >= height || height >= zone.bottom)
            && beside.every(box => box.top - margin >= high || low >= box.bottom + margin);
    }).sort((a, b) => Math.abs(a - point.y) - Math.abs(b - point.y) || a - b);
};

const none: Clearances = { xs: [], ys: [], midlines: [], horizontal: [], vertical: [] };

/** How far past the line just outside a box lanes lie. */
const steps = [0, 1, 2].map(step => step * portSpacing);
