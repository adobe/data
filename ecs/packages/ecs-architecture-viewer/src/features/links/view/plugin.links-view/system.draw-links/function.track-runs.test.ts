// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { margin } from "./constant.margin.js";
import { facesOf } from "./function.faces-of.js";
import { runsOf } from "./function.runs-of.js";
import { trackRuns } from "./function.track-runs.js";
import type { Point } from "./type.point.js";

/** A link from `from` right to `x`, down or up to `to`'s height, and right to `to`. */
const zOf = (from: Point, x: number, to: Point): Point[] => [from, { x, y: from.y }, { x, y: to.y }, to];

/** Two boxes 60 apart across, from 0 to 200 down: a gap from 100 to 160. */
const columns = facesOf([{ box: { left: 0, right: 100, top: 0, bottom: 200 }, kind: "box" }, { box: { left: 160, right: 260, top: 0, bottom: 200 }, kind: "box" }]);

describe("trackRuns", () => {
    it("spreads runs stacked on one line onto tracks `pitch` apart, centered on it, and shares one per net", () => {
        const links = [
            { points: zOf({ x: 90, y: 10 }, 130, { x: 170, y: 150 }), net: "write a" },
            { points: zOf({ x: 90, y: 20 }, 130, { x: 170, y: 160 }), net: "write b" },
            { points: zOf({ x: 90, y: 20 }, 130, { x: 170, y: 120 }), net: "write b" },
            { points: zOf({ x: 90, y: 30 }, 130, { x: 170, y: 170 }), net: "delete b" },
        ];
        const runs = links.flatMap((link, index) => runsOf(link.points, true, index, link.net));
        const { positions, corridors } = trackRuns(runs, columns, 5);
        expect(corridors).toHaveLength(1);
        expect(corridors[0]?.count).toBe(3);
        expect(positions).toEqual([135, 130, 130, 125]);
    });

    it("keeps tracks inside their corridor's free span, and says how much wider its gap must be to hold them", () => {
        const links = Array.from({ length: 12 }, (_, index) => zOf({ x: 90, y: 10 + index }, 154, { x: 170, y: 150 + index }));
        const runs = links.flatMap((points, index) => runsOf(points, true, index, `read ${index}`));
        const { positions, corridors } = trackRuns(runs, columns, 5);
        expect(Math.max(...positions)).toBeLessThanOrEqual(154);
        expect(Math.min(...positions)).toBeGreaterThanOrEqual(106);
        const corridor = corridors[0];
        expect(corridor?.count).toBe(12);
        expect(corridor?.widening).toBe(55 + 2 * margin - 60);
    });
});
