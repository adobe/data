// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Point } from "./type.point.js";
import type { Run } from "./type.run.js";

/**
 * The runs down (`vertical`) or across of link `link`, through `points`: each maximal straight run, pinned where it
 * may not move, the first and the last, which leave and enter its ends, and any through one of `fixed`, its ports.
 * Points measured from different boxes may differ in the last bits: within `tolerance` they're on one line.
 */
export const runsOf = (points: readonly Point[], vertical: boolean, link: number, net: string, fixed: ReadonlySet<string> = new Set()): Run[] => {
    const along = (point: Point): number => vertical ? point.y : point.x, across = (point: Point): number => vertical ? point.x : point.y;
    const runs: Run[] = [];
    let start = 0;
    while (start < points.length) {
        let end = start;
        const first = points[start];
        if (first === undefined) break;
        while (end + 1 < points.length && Math.abs(across(points[end + 1] ?? first) - across(first)) < tolerance) end++;
        const before = points[start - 1], after = points[end + 1];
        const stretch = points.slice(start, end + 1), along0 = stretch.map(along);
        const low = Math.min(...along0), high = Math.max(...along0);
        if (high > low) {
            const pinned = before === undefined || after === undefined || stretch.some(point => fixed.has(`${point.x},${point.y}`));
            const farOf = (from: number, step: -1 | 1): number => {
                let at = from;
                const level = along(points[from] ?? first);
                while (points[at + step] !== undefined && Math.abs(along(points[at + step] ?? first) - level) < tolerance) at += step;
                return across(points[at] ?? first);
            };
            const at = across(first);
            const joined = [...before === undefined ? [] : [{ index: start, far: farOf(start, -1) }], ...after === undefined ? [] : [{ index: end, far: farOf(end, 1) }]];
            const ends = joined.map(({ index, far }) => ({ at: along(points[index] ?? first), far, toward: far > at ? 1 as const : -1 as const }));
            runs.push({ vertical, link, start, end, at, low, high, net, pinned, ends });
        }
        start = end + 1;
    }
    return runs;
};

/** How near two lines are taken as one. */
const tolerance = 0.01;
