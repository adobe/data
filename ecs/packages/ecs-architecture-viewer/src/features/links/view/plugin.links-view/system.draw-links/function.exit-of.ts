// © 2026 Adobe. MIT License. See /LICENSE for details.
import { margin } from "./constant.margin.js";
import { wallClearance } from "./constant.wall-clearance.js";
import type { Box } from "./type.box.js";
import type { Clearances } from "./type.clearances.js";
import type { Point } from "./type.point.js";
import type { Wall } from "./type.wall.js";

/**
 * How far a link runs straight out of `point` on a `side` of what it joins before it may turn: `margin` past it, and
 * past each of `boxes` holding it, so it turns on the line just outside them. Out of a port on a wall's border, it runs
 * `wallClearance` past it outside, so it turns between the borders of the folders around it, or to the wall's midline
 * on that side inside. Inside a wall, with nothing between it and the wall's border on that side, it runs on to the
 * wall's midline there, halfway across the gutter between the wall and what it holds. Where `clearances` keep runs down
 * off that line, as between two walls closer than twice `wallClearance`, it turns on the nearest of their lines short of it.
 */
export const exitOf = (boxes: readonly Box[], walls: readonly Wall[], point: Point, side: "left" | "right", clearances?: Clearances): number => {
    const right = side === "right";
    let x = right ? point.x + margin : point.x - margin;
    for (const box of boxes) {
        if (box.left > point.x || point.x > box.right || box.top >= point.y || point.y >= box.bottom) continue;
        x = right ? Math.max(x, box.right + margin) : Math.min(x, box.left - margin);
    }
    let holding: Wall | null = null;
    for (const wall of walls) {
        const { border, midlines } = wall;
        if (border.top > point.y || point.y > border.bottom) continue;
        if (Math.abs(point.x - (right ? border.right : border.left)) <= 1) {
            const out = right ? Math.max(x, border.right + wallClearance) : Math.min(x, border.left - wallClearance);
            return clearances === undefined ? out : outside(clearances, point, out, right ? border.right + margin : border.left - margin);
        }
        if (Math.abs(point.x - (right ? border.left : border.right)) <= 1) return right ? midlines.left : midlines.right;
        if (border.left < point.x && point.x < border.right && (holding === null || area(border) < area(holding.border))) holding = wall;
    }
    if (holding === null) return x;
    const midline = right ? holding.midlines.right : holding.midlines.left;
    if (right ? midline <= x : midline >= x) return x;
    const from = Math.min(x, midline), to = Math.max(x, midline);
    const between = [...boxes, ...walls.filter(wall => wall !== holding).map(wall => wall.border)].some(box =>
        box.left - margin < to && from < box.right + margin && box.top - margin < point.y && point.y < box.bottom + margin);
    return between ? x : midline;
};

/**
 * Where a link out of a wall's port at `point` turns: at `out`, or where runs down there are kept off, at the nearest of
 * the lines `clearances` keep free back towards `least`, its nearest.
 */
const outside = ({ xs, vertical }: Clearances, point: Point, out: number, least: number): number => {
    const free = (x: number): boolean => vertical.every(zone => zone.left >= x || x >= zone.right || zone.top >= point.y || point.y >= zone.bottom);
    if (free(out)) return out;
    const low = Math.min(out, least), high = Math.max(out, least);
    const lines = xs.filter(x => low <= x && x <= high && free(x)).sort((a, b) => Math.abs(a - out) - Math.abs(b - out));
    return lines[0] ?? out;
};

const area = (box: Box): number => (box.right - box.left) * (box.bottom - box.top);
