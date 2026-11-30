// © 2026 Adobe. MIT License. See /LICENSE for details.
import { margin } from "./constant.margin.js";
import type { Face } from "./type.face.js";

/**
 * The free span across a run down (`vertical`) or across at `at`, from `low` to `high` along it, between `faces` either
 * side overlapping it: each face's clearance off it, but where the nearest either side both pair and face each other
 * closer than both their clearances and two margins more, `margin` off each, the run then preferring their gap's
 * midline. Gives the faces bounding it, null where none does, and whether it's such a `narrow` gap's.
 */
export const spanOf = (faces: readonly Face[], vertical: boolean, at: number, low: number, high: number): Span => {
    const near = faces.filter(face => face.vertical === vertical && Math.min(face.to, high) - Math.max(face.from, low) > 0);
    let nearestBefore: Face | null = null, nearestAfter: Face | null = null;
    for (const face of near) {
        if (face.facing === 1 && face.line < at && (nearestBefore === null || face.line > nearestBefore.line)) nearestBefore = face;
        if (face.facing === -1 && face.line > at && (nearestAfter === null || face.line < nearestAfter.line)) nearestAfter = face;
    }
    const narrow = nearestBefore !== null && nearestAfter !== null && nearestBefore.pairs && nearestAfter.pairs
        && nearestAfter.line - nearestBefore.line < nearestBefore.clearance + nearestAfter.clearance + 2 * margin;
    const clearanceOf = (face: Face): number => narrow && (face === nearestBefore || face === nearestAfter) ? margin : face.clearance;
    const span: { before: Face | null; after: Face | null; low: number; high: number; narrow: boolean } = { before: null, after: null, low: -Infinity, high: Infinity, narrow };
    for (const face of near) {
        if (face.facing === 1 && face.line < at && face.line + clearanceOf(face) > span.low) [span.low, span.before] = [face.line + clearanceOf(face), face];
        if (face.facing === -1 && face.line > at && face.line - clearanceOf(face) < span.high) [span.high, span.after] = [face.line - clearanceOf(face), face];
    }
    return span;
};

/** A free span across, the faces bounding it, and whether it's a narrow gap's. */
type Span = { readonly before: Face | null; readonly after: Face | null; readonly low: number; readonly high: number; readonly narrow: boolean };
