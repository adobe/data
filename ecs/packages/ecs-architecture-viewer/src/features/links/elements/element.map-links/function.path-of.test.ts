// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { pathOf } from "./function.path-of.js";

describe("pathOf", () => {
    it("draws a straight path as one line, dropping points on it", () => {
        expect(pathOf([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }])).toBe("M0 0 L10 0");
    });

    it("rounds each corner, less where a stretch is shorter than twice its radius", () => {
        expect(pathOf([{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }])).toBe("M0 0 L16 0 Q20 0 20 4 L20 20");
        expect(pathOf([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 20 }])).toBe("M0 0 L2 0 Q4 0 4 2 L4 20");
    });

    it("draws nothing for no points", () => {
        expect(pathOf([])).toBe("");
    });

    it("keeps a corner whose point is repeated", () => {
        expect(pathOf([{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }])).toBe("M0 0 L16 0 Q20 0 20 4 L20 20");
    });
});
