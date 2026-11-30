// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { margin } from "./constant.margin.js";
import { wallClearance } from "./constant.wall-clearance.js";
import { facesOf } from "./function.faces-of.js";
import { wideningOf } from "./function.widening-of.js";

describe("wideningOf", () => {
    it("widens a gap to hold its tracks, on a narrow gap's midline while that keeps it narrow, else each clearance off", () => {
        const [, before] = facesOf([{ box: { left: 0, right: 100, top: 0, bottom: 200 }, kind: "wall" }]);
        const [after] = facesOf([{ box: { left: 130, right: 230, top: 0, bottom: 200 }, kind: "wall" }]);
        const corridor = { vertical: true, runs: [], low: 106, high: 124, before: before ?? null, after: after ?? null, preferred: 115 };
        expect(corridor.before?.line).toBe(100);
        expect(corridor.after?.line).toBe(130);
        expect(wideningOf(corridor, 3, 5)).toBe(10 + 2 * margin - 30);
        expect(wideningOf(corridor, 6, 5)).toBe(25 + 2 * margin - 30);
        expect(wideningOf(corridor, 10, 5)).toBe(45 + 2 * wallClearance - 30);
        expect(wideningOf({ ...corridor, before: null }, 10, 5)).toBe(0);
    });
});
