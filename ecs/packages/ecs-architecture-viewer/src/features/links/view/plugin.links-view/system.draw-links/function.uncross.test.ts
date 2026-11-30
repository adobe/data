// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { crossingsOf } from "./function.crossings-of.js";
import { runsOf } from "./function.runs-of.js";
import { uncross } from "./function.uncross.js";

describe("uncross", () => {
    it("trades two tracks of a corridor where that crosses fewer", () => {
        // Two links down a corridor at 50 and 55, the one on the right coming from the left and going back left across the other.
        const points = [
            [{ x: 0, y: 10 }, { x: 50, y: 10 }, { x: 50, y: 80 }, { x: 100, y: 80 }],
            [{ x: 0, y: 30 }, { x: 55, y: 30 }, { x: 55, y: 60 }, { x: 0, y: 60 }],
        ];
        const nets = ["a", "b"], links = () => points.map((own, index) => ({ points: own, net: nets[index] ?? "" }));
        expect(crossingsOf(links())).toBe(2);
        const runs = points.flatMap((own, index) => runsOf(own, true, index, nets[index] ?? ""));
        uncross(points, nets, [{ runs, corridors: [{ corridor: { vertical: true, runs: [0, 1], low: 40, high: 70, before: null, after: null, preferred: 52.5 }, count: 2, widening: 0, tracks: [[0], [1]], places: [50, 55] }] }]);
        expect(crossingsOf(links())).toBe(0);
        expect(points[0]?.[1]?.x).toBe(55);
    });
});
