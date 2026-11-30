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

    it("keeps tracks `pitch` off a pinned run beside them, and widens the gap for it as one more", () => {
        const moving = runsOf(zOf({ x: 90, y: 10 }, 130, { x: 170, y: 150 }), true, 0, "write a");
        // Another link's run through a port on the same line.
        const pinned = { vertical: true, link: 1, start: 0, end: 1, at: 130, low: 10, high: 150, net: "read b", pinned: true, ends: [] };
        const { positions, corridors } = trackRuns([...moving, pinned], columns, 5);
        expect(Math.abs((positions[0] ?? 0) - 130)).toBeGreaterThanOrEqual(5);
        expect(positions[1]).toBe(130);
        expect(corridors[0]?.widening).toBe(5 + 2 * margin - 60);
    });

    it("fits tracks between a pinned run off their spacing, and widens the gap by the tracks it can't fit", () => {
        const placed = (count: number): ReturnType<typeof trackRuns> => {
            const links = Array.from({ length: count }, (_, index) => zOf({ x: 90, y: 10 + index }, 130, { x: 170, y: 150 + index }));
            const runs = links.flatMap((points, index) => runsOf(points, true, index, `read ${index}`));
            const pinned = { vertical: true, link: count, start: 0, end: 1, at: 130.5, low: 10, high: 150, net: "read pinned", pinned: true, ends: [] };
            return trackRuns([...runs, pinned], columns, 5);
        };
        const fitting = placed(8);
        const tracks = fitting.positions.slice(0, 8);
        expect(tracks).toHaveLength(8);
        for (const track of tracks) expect(Math.abs(track - 130.5)).toBeGreaterThanOrEqual(5);
        expect(new Set(tracks).size).toBe(8);
        expect(fitting.corridors[0]?.widening).toBeLessThanOrEqual(0);
        expect(placed(9).corridors[0]?.widening).toBeGreaterThan(0);
    });
});
