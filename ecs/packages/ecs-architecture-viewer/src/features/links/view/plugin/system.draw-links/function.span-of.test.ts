// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { margin } from "./constant.margin.js";
import { wallClearance } from "./constant.wall-clearance.js";
import { facesOf } from "./function.faces-of.js";
import { spanOf } from "./function.span-of.js";

/** Two boxes 60 apart across, from 0 to 200 down: a gap from 100 to 160. */
const columns = facesOf([{ box: { left: 0, right: 100, top: 0, bottom: 200 }, kind: "box" }, { box: { left: 160, right: 260, top: 0, bottom: 200 }, kind: "box" }]);

describe("spanOf", () => {
    it("gives the free span between the nearest faces either side, after their clearances", () => {
        expect(spanOf(columns, true, 130, 20, 180)).toMatchObject({ low: 100 + margin, high: 160 - margin, narrow: false });
        const walls = facesOf([{ box: { left: 0, right: 100, top: 0, bottom: 200 }, kind: "wall" }, { box: { left: 200, right: 300, top: 0, bottom: 200 }, kind: "wall" }]);
        expect(spanOf(walls, true, 120, 20, 180)).toMatchObject({ low: 100 + wallClearance, high: 200 - wallClearance });
    });

    it("gives a narrow gap's span `margin` off each side, and a dashed border's its clearance inside", () => {
        const walls = facesOf([{ box: { left: 0, right: 100, top: 0, bottom: 200 }, kind: "wall" }, { box: { left: 130, right: 230, top: 0, bottom: 200 }, kind: "wall" }]);
        expect(spanOf(walls, true, 115, 20, 180)).toMatchObject({ low: 106, high: 124, narrow: true });
        const dashed = facesOf([{ box: { left: 0, right: 100, top: 0, bottom: 200 }, kind: "border" }]);
        expect(spanOf(dashed, true, 50, 20, 180)).toMatchObject({ low: 4, high: 96 });
    });
});
