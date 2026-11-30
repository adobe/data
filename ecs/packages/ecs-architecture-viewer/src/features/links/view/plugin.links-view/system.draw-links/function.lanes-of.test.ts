// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { lanesOf } from "./function.lanes-of.js";

/** A layer from 0 to 400 across and 0 to 300 down, its row's box from 20 to 120, and a box from 200 to 260. */
const border = { left: 0, right: 400, top: 0, bottom: 300 };
const own = { left: 20, right: 120, top: 40, bottom: 100 }, between = { left: 200, right: 260, top: 60, bottom: 120 };

describe("lanesOf", () => {
    it("gives an end its own height where nothing is between it and the border", () => {
        expect(lanesOf([own, between], { x: 110, y: 50 }, "right", border)[0]).toBe(50);
        expect(lanesOf([own, between], { x: 30, y: 80 }, "left", border)[0]).toBe(80);
    });

    it("gives an end with a box in its way the lines just above and below it, and more past them, nearest first", () => {
        expect(lanesOf([own, between], { x: 110, y: 80 }, "right", border)).toEqual([54, 44, 34, 126, 136, 146]);
    });
});
