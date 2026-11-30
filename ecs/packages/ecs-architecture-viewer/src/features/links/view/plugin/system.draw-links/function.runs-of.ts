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
    const runs: Run[] = [], count = points.length;
    let start = 0;
    while (start < count) {
        const first = points[start];
        if (first === undefined) break;
        const at = across(first);
        let end = start, low = along(first), high = low;
        for (let next = points[end + 1]; next !== undefined && Math.abs(across(next) - at) < tolerance; next = points[end + 1]) {
            end++;
            const position = along(next);
            if (position < low) low = position;
            if (position > high) high = position;
        }
        if (high > low) {
            const before = start > 0, after = end + 1 < count;
            let pinned = !before || !after;
            for (let index = start; !pinned && index <= end && fixed.size > 0; index++) {
                const point = points[index];
                if (point !== undefined && fixed.has(`${point.x},${point.y}`)) pinned = true;
            }
            /** The run joining it at `from`, going on by `step`: where it joins, and where it goes on to. */
            const joinOf = (from: number, step: -1 | 1): Run["ends"][number] => {
                let index = from;
                const level = along(points[from] ?? first);
                for (let next = points[index + step]; next !== undefined && Math.abs(along(next) - level) < tolerance; next = points[index + step]) index += step;
                const far = across(points[index] ?? first);
                return { at: level, far, toward: far > at ? 1 : -1 };
            };
            const ends = [...before ? [joinOf(start, -1)] : [], ...after ? [joinOf(end, 1)] : []];
            runs.push({ vertical, link, start, end, at, low, high, net, pinned, ends });
        }
        start = end + 1;
    }
    return runs;
};

/** How near two lines are taken as one. */
const tolerance = 0.01;
