// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { createRouter } from "./function.create-router.js";
import type { Box } from "./type.box.js";
import type { Point } from "./type.point.js";

/** A path's corners: its points less those on a straight stretch. */
const cornersOf = (points: readonly Point[]): Point[] => points.filter((point, at) => {
    const before = points[at - 1], after = points[at + 1];
    return before === undefined || after === undefined || !((before.x === point.x && point.x === after.x) || (before.y === point.y && point.y === after.y));
});

/** Whether a stretch between two points passes through a box's inside. */
const crosses = (a: Point, b: Point, box: Box): boolean =>
    box.left < Math.max(a.x, b.x) && Math.min(a.x, b.x) < box.right && box.top < Math.max(a.y, b.y) && Math.min(a.y, b.y) < box.bottom;

const stretches = (points: readonly Point[]): [Point, Point][] => points.slice(1).map((point, at): [Point, Point] => [points[at] ?? point, point]);

/** Whether a point is inside a box. */
const inside = (point: Point, box: Box): boolean => box.left < point.x && point.x < box.right && box.top < point.y && point.y < box.bottom;

/** Whether a path leaves its start any way but back left, and arrives at its end going right. */
const facesRight = (points: readonly Point[]): boolean => {
    const corners = cornersOf(points);
    const [first, second] = corners, [last, end] = corners.slice(-2);
    return first !== undefined && second !== undefined && last !== undefined && end !== undefined
        && second.x >= first.x && last.y === end.y && end.x > last.x;
};

/** Routes one link from `from` to `to` among `boxes` and `walls`. */
const route = (from: Point, to: Point, boxes: readonly Box[] = [], walls: readonly Box[] = []): readonly Point[] => createRouter(boxes, walls, [from, to]).route(from, to);

describe("createRouter", () => {
    it("joins two ends facing each other straight", () => {
        expect(cornersOf(route({ x: 0, y: 50 }, { x: 200, y: 50 }))).toEqual([{ x: 0, y: 50 }, { x: 200, y: 50 }]);
    });

    it("goes around a box between its ends, at 90 degrees, keeping clear of it", () => {
        const box = { left: 80, right: 120, top: 0, bottom: 100 };
        const points = route({ x: 0, y: 50 }, { x: 200, y: 50 }, [box]);
        expect(points[0]).toEqual({ x: 0, y: 50 });
        expect(points.at(-1)).toEqual({ x: 200, y: 50 });
        for (const [a, b] of stretches(points)) {
            expect(a.x === b.x || a.y === b.y).toBe(true);
            expect(crosses(a, b, { left: box.left - 5, right: box.right + 5, top: box.top - 5, bottom: box.bottom + 5 })).toBe(false);
        }
    });

    it("never leaves back left and arrives going right, though its end is left of its start", () => {
        const boxes = [{ left: 40, right: 160, top: 80, bottom: 120 }];
        const points = route({ x: 200, y: 100 }, { x: 0, y: 100 }, boxes);
        expect(facesRight(points)).toBe(true);
        expect(points[0]).toEqual({ x: 200, y: 100 });
        expect(points.at(-1)).toEqual({ x: 0, y: 100 });
    });

    it("stays outside a wall between ends outside it, though through it is shorter", () => {
        const wall = { left: 100, right: 300, top: -200, bottom: 200 };
        const points = route({ x: 0, y: 0 }, { x: 400, y: 0 }, [], [wall]);
        expect(points.at(-1)).toEqual({ x: 400, y: 0 });
        expect(points.some(point => inside(point, wall))).toBe(false);
        for (const [a, b] of stretches(points)) expect(crosses(a, b, wall)).toBe(false);
    });

    it("stays inside a wall between ends inside it, around what's inside", () => {
        const wall = { left: 0, right: 300, top: 0, bottom: 200 }, box = { left: 100, right: 200, top: 20, bottom: 180 };
        const points = route({ x: 260, y: 100 }, { x: 40, y: 100 }, [box], [wall]);
        expect(facesRight(points)).toBe(true);
        expect(points.every(point => inside(point, wall))).toBe(true);
    });

    it("gives a path never leaving back left and arriving going right where none goes around what's in the way", () => {
        const walls = [{ left: 180, right: 260, top: 0, bottom: 100 }];
        const points = route({ x: 300, y: 0 }, { x: 220, y: 50 }, [], walls);
        expect(facesRight(points)).toBe(true);
        expect(points.at(-1)).toEqual({ x: 220, y: 50 });
    });

    it("takes the path of fewest bends, however much longer than one with more", () => {
        // Two barriers, each with a gap, one low and one high: through them takes six bends; around both, four.
        const boxes = [
            { left: 100, right: 140, top: -1000, bottom: 300 }, { left: 100, right: 140, top: 340, bottom: 1000 },
            { left: 300, right: 340, top: -1000, bottom: -340 }, { left: 300, right: 340, top: -300, bottom: 1000 },
        ];
        const corners = cornersOf(route({ x: 0, y: 0 }, { x: 600, y: 0 }, boxes));
        expect(corners).toHaveLength(6);
        expect(Math.max(...corners.map(point => Math.abs(point.y)))).toBeGreaterThan(1000);
    });

    it("of the paths with fewest bends, takes the shortest", () => {
        // Under or over a box across the way: the nearer side.
        const box = { left: 100, right: 140, top: -10, bottom: 300 };
        const corners = cornersOf(route({ x: 0, y: 0 }, { x: 400, y: 0 }, [box]));
        expect(corners).toEqual([{ x: 0, y: 0 }, { x: 94, y: 0 }, { x: 94, y: -16 }, { x: 146, y: -16 }, { x: 146, y: 0 }, { x: 400, y: 0 }]);
    });

    it("turns once from its start to the height of its end, with no jog though boxes make lines on the way", () => {
        const boxes = [{ left: 60, right: 80, top: 200, bottom: 240 }, { left: 260, right: 280, top: -100, bottom: -60 }];
        expect(cornersOf(route({ x: 0, y: 0 }, { x: 400, y: 120 }, boxes))).toEqual([{ x: 0, y: 0 }, { x: 0, y: 120 }, { x: 400, y: 120 }]);
        // Kept from turning at once, it turns as soon as it may.
        const corners = cornersOf(route({ x: 0, y: 0 }, { x: 400, y: 120 }, [{ left: -20, right: 20, top: 10, bottom: 60 }]));
        expect(corners).toEqual([{ x: 0, y: 0 }, { x: 26, y: 0 }, { x: 26, y: 120 }, { x: 400, y: 120 }]);
    });
});
