// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { moveRun } from "./function.move-run.js";

describe("moveRun", () => {
    it("moves a run sideways, its joining runs lengthening and shortening, short of their far ends", () => {
        const points = [{ x: 0, y: 10 }, { x: 50, y: 10 }, { x: 50, y: 90 }, { x: 100, y: 90 }];
        expect(moveRun(points, { vertical: true, start: 1, end: 2 }, 60)).toBe(60);
        expect(points).toEqual([{ x: 0, y: 10 }, { x: 60, y: 10 }, { x: 60, y: 90 }, { x: 100, y: 90 }]);
        expect(moveRun(points, { vertical: true, start: 1, end: 2 }, 200)).toBe(99);
    });

    it("drags the points of a joining run it passes over", () => {
        const points = [{ x: 0, y: 10 }, { x: 45, y: 10 }, { x: 50, y: 10 }, { x: 50, y: 90 }, { x: 100, y: 90 }];
        moveRun(points, { vertical: true, start: 2, end: 3 }, 40);
        expect(points.map(point => point.x)).toEqual([0, 40, 40, 40, 100]);
    });
});
