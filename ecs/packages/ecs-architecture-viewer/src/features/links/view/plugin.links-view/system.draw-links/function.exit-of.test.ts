// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { wallClearance } from "./constant.wall-clearance.js";
import { exitOf } from "./function.exit-of.js";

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
        const wall = { left: 20, right: 120, top: 40, bottom: 100 };
        expect(exitOf([], [wall], { x: 120, y: 50 }, "right")).toBe(120 + wallClearance);
        expect(exitOf([], [wall], { x: 20, y: 50 }, "left")).toBe(20 - wallClearance);
        expect(exitOf([], [wall], { x: 60, y: 50 }, "right")).toBe(66);
    });
});
