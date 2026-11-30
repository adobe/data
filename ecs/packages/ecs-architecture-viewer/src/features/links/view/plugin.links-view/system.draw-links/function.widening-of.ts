// © 2026 Adobe. MIT License. See /LICENSE for details.
import { margin } from "./constant.margin.js";
import type { Corridor } from "./type.corridor.js";

/**
 * How much wider the gap between a corridor's bounding faces must be for `count` tracks `pitch` apart: the gap that
 * holds them, less the gap there is; zero or less where they fit, and zero where a side is open. A gap between faces
 * that pair holds them on its midline, `margin` off each, while that keeps it narrow; else each face's clearance off it.
 */
export const wideningOf = ({ before, after }: Corridor, count: number, pitch: number): number => {
    if (before === null || after === null) return 0;
    const width = Math.max(0, count - 1) * pitch;
    const gap = after.line - before.line, clear = before.clearance + after.clearance;
    const narrow = before.pairs && after.pairs && gap < clear + 2 * margin;
    const needed = narrow && width < clear ? width + 2 * margin : width + clear;
    return needed - gap;
};
