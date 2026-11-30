// © 2026 Adobe. MIT License. See /LICENSE for details.
import { borderClearance } from "./constant.border-clearance.js";
import { margin } from "./constant.margin.js";
import { wallClearance } from "./constant.wall-clearance.js";
import type { Box } from "./type.box.js";
import type { Clearances } from "./type.clearances.js";
import type { Wall } from "./type.wall.js";

/**
 * How far links running alongside each border keep off it: `margin` off `boxes`, which links go around, and off both
 * sides of `frames`, the boxes holding them, which links cross; `wallClearance` off the outside of `walls`; and
 * `borderClearance` off both sides of `borders`, the dashed borders of folders. Where two borders of boxes, frames or
 * walls face each other closer than both their clearances and two margins more, a link running between them runs on
 * the gap's midline, `margin` off each at least, or not at all where they're closer than two margins. A wall's inside
 * and a dashed border face nothing.
 */
export const clearancesOf = (boxes: readonly Box[], walls: readonly Wall[], borders: readonly Box[], frames: readonly Box[]): Clearances => {
    const faces: Face[] = [];
    /** A box's borders, facing out of it, into it, or both ways. */
    const add = (box: Box, sides: "out" | "in" | "both", clearance: number, pairs: boolean, reach = 0): void => {
        for (const vertical of [true, false]) {
            const from = (vertical ? box.top : box.left) - reach, to = (vertical ? box.bottom : box.right) + reach;
            const low = vertical ? box.left : box.top, high = vertical ? box.right : box.bottom;
            if (sides !== "in") faces.push({ vertical, line: low, from, to, facing: -1, clearance, pairs }, { vertical, line: high, from, to, facing: 1, clearance, pairs });
            if (sides !== "out") faces.push({ vertical, line: low, from, to, facing: 1, clearance, pairs }, { vertical, line: high, from, to, facing: -1, clearance, pairs });
        }
    };
    for (const box of boxes) add(box, "out", margin, true);
    for (const frame of frames) add(frame, "both", margin, true);
    for (const { border } of walls) {
        add(border, "out", wallClearance, true, wallClearance);
        add(border, "in", 0, false);
    }
    for (const border of borders) add(border, "both", borderClearance, false);
    const reach = new Map<Face, number>(), shut = new Set<Face>(), xs: number[] = [], ys: number[] = [], midlines: number[] = [], horizontal: Box[] = [], vertical: Box[] = [];
    /** Blocks runs along a face strictly between two lines. */
    const zone = (face: Face, from: number, to: number): void => {
        const low = Math.min(from, to), high = Math.max(from, to);
        if (face.vertical) vertical.push({ left: low, right: high, top: face.from, bottom: face.to });
        else horizontal.push({ left: face.from, right: face.to, top: low, bottom: high });
    };
    for (const vertical of [true, false]) {
        const sorted = faces.filter(face => face.vertical === vertical).sort((a, b) => a.line - b.line);
        const facingAt = new Map<Face, Face | undefined>(), indexOf = new Map(sorted.map((face, at) => [face, at]));
        /** The nearest face across from the one at `start`, facing it. */
        const facingOf = (start: number): Face | undefined => {
            const face = sorted[start];
            if (face === undefined) return undefined;
            if (facingAt.has(face)) return facingAt.get(face);
            let found: Face | undefined;
            for (let at = start + face.facing; at >= 0 && at < sorted.length; at += face.facing) {
                const other = sorted[at];
                if (other === undefined || other.line === face.line || other.facing === face.facing || other.to <= face.from || face.to <= other.from) continue;
                found = other;
                break;
            }
            facingAt.set(face, found);
            return found;
        };
        sorted.forEach((face, start) => {
            if (!face.pairs || face.facing !== 1) return;
            const other = facingOf(start);
            if (other === undefined || !other.pairs || facingOf(indexOf.get(other) ?? -1) !== face) return;
            const gap = other.line - face.line;
            if (gap >= face.clearance + other.clearance + 2 * margin) return;
            const midline = Math.round((face.line + other.line) / 2);
            reach.set(face, midline - face.line);
            reach.set(other, other.line - midline);
            if (gap < 2 * margin) {
                shut.add(face).add(other);
                return;
            }
            const overlap = { ...face, from: Math.max(face.from, other.from), to: Math.min(face.to, other.to) };
            zone(overlap, face.line - 1, midline);
            zone(overlap, midline, other.line + 1);
            (vertical ? xs : ys).push(midline);
            if (!vertical) midlines.push(midline);
        });
    }
    for (const face of faces) {
        const distance = Math.max(reach.get(face) ?? face.clearance, face.pairs ? margin : 0);
        if (distance === 0) continue;
        zone(face, face.line - face.facing, face.line + face.facing * distance);
        // A line where links may run beside it: none beside a dashed border, which links cross, or in a gap they can't run in.
        if (face.pairs && !shut.has(face)) (face.vertical ? xs : ys).push(face.line + face.facing * distance);
    }
    return { xs, ys, midlines, horizontal, vertical };
};

/**
 * A side of a border, a line down (`vertical`) or across from `from` to `to`, facing the way links keep `clearance`
 * off it, and whether it pairs with one facing it to set links on their gap's midline.
 */
type Face = {
    readonly vertical: boolean; readonly line: number; readonly from: number; readonly to: number; readonly facing: -1 | 1;
    readonly clearance: number; readonly pairs: boolean;
};
