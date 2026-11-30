// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { runsOf } from "./function.runs-of.js";
import type { Point } from "./type.point.js";

/** A link from `from` right to `x`, down or up to `to`'s height, and right to `to`. */
const zOf = (from: Point, x: number, to: Point): Point[] => [from, { x, y: from.y }, { x, y: to.y }, to];

describe("runsOf", () => {
    it("gives a link's runs down but its first and last, each with where the runs joining it go on", () => {
        const runs = runsOf(zOf({ x: 0, y: 10 }, 50, { x: 100, y: 90 }), true, 3, "net");
        expect(runs).toEqual([{
            vertical: true, link: 3, start: 1, end: 2, at: 50, low: 10, high: 90, net: "net",
            ends: [{ at: 10, far: 0, toward: -1 }, { at: 90, far: 100, toward: 1 }],
        }]);
    });

    it("gives no run through a port, and none across but its inner ones", () => {
        expect(runsOf(zOf({ x: 0, y: 10 }, 50, { x: 100, y: 90 }), true, 0, "", new Set(["50,10"]))).toEqual([]);
        expect(runsOf(zOf({ x: 0, y: 10 }, 50, { x: 100, y: 90 }), false, 0, "")).toEqual([]);
    });
});
