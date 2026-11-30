// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { crossingsOf } from "./function.crossings-of.js";

describe("crossingsOf", () => {
    it("counts a run across crossing a run down of another net, inside both, once", () => {
        const across = { points: [{ x: 0, y: 50 }, { x: 50, y: 50 }, { x: 100, y: 50 }], net: "a" };
        const down = { points: [{ x: 50, y: 0 }, { x: 50, y: 100 }], net: "b" };
        expect(crossingsOf([across, down])).toBe(1);
        expect(crossingsOf([across, { ...down, net: "a" }])).toBe(0);
    });

    it("doesn't count links meeting at an end or a corner", () => {
        const one = { points: [{ x: 0, y: 50 }, { x: 50, y: 50 }, { x: 50, y: 100 }], net: "a" };
        const other = { points: [{ x: 50, y: 0 }, { x: 50, y: 50 }], net: "b" };
        expect(crossingsOf([one, other])).toBe(0);
    });
});
