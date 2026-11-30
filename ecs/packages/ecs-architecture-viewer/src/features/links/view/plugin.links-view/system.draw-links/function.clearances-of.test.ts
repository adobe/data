// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { clearancesOf } from "./function.clearances-of.js";
import { wallOf } from "./function.wall-of.js";
import type { Clearances } from "./type.clearances.js";

/** Whether a run across at `y` from `left` to `right` is clear of every area runs across keep out of. */
const openAcross = ({ horizontal }: Clearances, y: number, left: number, right: number): boolean =>
    horizontal.every(zone => zone.left >= right || left >= zone.right || zone.top >= y || y >= zone.bottom);

describe("clearancesOf", () => {
    it("keeps runs between two boxes stacked close on their gap's midline", () => {
        const clearances = clearancesOf([{ left: 0, right: 100, top: 0, bottom: 40 }, { left: 0, right: 100, top: 60, bottom: 100 }], [], [], []);
        expect(clearances.midlines).toEqual([50]);
        expect([44, 46, 50, 54, 56].map(y => openAcross(clearances, y, 10, 90))).toEqual([false, false, true, false, false]);
    });

    it("keeps runs a margin off both sides of a frame, and on the line itself none", () => {
        const clearances = clearancesOf([], [], [], [{ left: 0, right: 100, top: 0, bottom: 100 }]);
        expect([-6, -5, 0, 5, 6].map(y => openAcross(clearances, y, 10, 90))).toEqual([true, false, false, false, true]);
    });

    it("keeps runs between two walls stacked closer than twice their clearance on the gap's midline", () => {
        const walls = [{ left: 0, right: 100, top: 0, bottom: 100 }, { left: 0, right: 100, top: 128, bottom: 200 }].map(border => wallOf(border, null, border.top));
        const clearances = clearancesOf([], walls, [], []);
        expect([100, 106, 114, 120, 128].map(y => openAcross(clearances, y, 10, 90))).toEqual([false, false, true, false, false]);
    });
});
