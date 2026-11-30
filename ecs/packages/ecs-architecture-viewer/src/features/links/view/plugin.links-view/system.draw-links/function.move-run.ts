// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Point } from "./type.point.js";

/**
 * Moves a run of a link, through `points` from `start` to `end`, down (`vertical`) or across, sideways to `to`, in
 * place: short of the far ends of the runs joining it, a pixel at least, so they go on the way they did, and dragging
 * the points of theirs it passes over. Gives where it went.
 */
export const moveRun = (points: Point[], { vertical, start, end }: { readonly vertical: boolean; readonly start: number; readonly end: number }, to: number): number => {
    const along = (point: Point): number => vertical ? point.y : point.x, across = (point: Point): number => vertical ? point.x : point.y;
    const first = points[start], last = points[end];
    if (first === undefined || last === undefined) return to;
    const from = across(first);
    /** The far end of the run joining it at `index`, going on by `step`. */
    const farOf = (index: number, step: -1 | 1): number | null => {
        const level = along(points[index] ?? first);
        let at = index;
        while (points[at + step] !== undefined && Math.abs(along(points[at + step] ?? first) - level) < 0.01) at += step;
        return at === index ? null : across(points[at] ?? first);
    };
    let position = to;
    for (const far of [farOf(start, -1), farOf(end, 1)]) {
        if (far === null) continue;
        position = far > from ? Math.min(position, far - 1) : Math.max(position, far + 1);
    }
    if (position === from) return from;
    const low = Math.min(from, position), high = Math.max(from, position);
    const move = (at: number): void => {
        const point = points[at];
        if (point !== undefined) points[at] = vertical ? { x: position, y: point.y } : { x: point.x, y: position };
    };
    for (let at = start; at <= end; at++) move(at);
    const passed = (at: number, level: number): boolean => {
        const point = points[at];
        return point !== undefined && Math.abs(along(point) - level) < 0.01 && low <= across(point) && across(point) <= high;
    };
    for (let at = start - 1; passed(at, along(first)); at--) move(at);
    for (let at = end + 1; passed(at, along(last)); at++) move(at);
    return position;
};
