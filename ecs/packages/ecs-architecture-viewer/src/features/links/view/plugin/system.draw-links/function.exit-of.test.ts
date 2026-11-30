// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { wallClearance } from "./constant.wall-clearance.js";
import { exitOf } from "./function.exit-of.js";
import { wallOf } from "./function.wall-of.js";

describe("exitOf", () => {
    it("runs a link out past the boxes holding its end, to the line just outside them", () => {
        const box = { left: 20, right: 120, top: 40, bottom: 100 };
        expect(exitOf([box], [], { x: 110, y: 50 }, "right")).toBe(126);
        expect(exitOf([box], [], { x: 30, y: 50 }, "left")).toBe(14);
    });

    it("runs a link out of an end in no box a margin", () => {
        expect(exitOf([{ left: 200, right: 260, top: 40, bottom: 100 }], [], { x: 110, y: 50 }, "right")).toBe(116);
    });

    it("runs a link out of a port on a wall's border its clearance, between the borders of the folders around it", () => {
        const wall = wallOf({ left: 20, right: 120, top: 40, bottom: 100 }, { left: 40, right: 100, top: 60, bottom: 90 }, 50);
        expect(exitOf([], [wall], { x: 120, y: 70 }, "right")).toBe(120 + wallClearance);
        expect(exitOf([], [wall], { x: 20, y: 70 }, "left")).toBe(20 - wallClearance);
        // Into it, to the midline inside.
        expect(exitOf([], [wall], { x: 120, y: 70 }, "left")).toBe(110);
        expect(exitOf([], [wall], { x: 20, y: 70 }, "right")).toBe(30);
    });

    it("runs a link out of an end inside a wall to the midline of the gutter on that side, unless something's between", () => {
        const wall = wallOf({ left: 0, right: 400, top: 0, bottom: 300 }, { left: 40, right: 360, top: 50, bottom: 260 }, 10);
        const row = { left: 60, right: 200, top: 60, bottom: 120 };
        expect(exitOf([row], [wall], { x: 190, y: 90 }, "right")).toBe(380);
        expect(exitOf([row], [wall], { x: 70, y: 90 }, "left")).toBe(20);
        const between = { left: 250, right: 300, top: 70, bottom: 110 };
        expect(exitOf([row, between], [wall], { x: 190, y: 90 }, "right")).toBe(206);
    });
});
