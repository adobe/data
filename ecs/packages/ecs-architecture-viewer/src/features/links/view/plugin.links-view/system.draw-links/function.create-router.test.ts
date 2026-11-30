// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { margin } from "./constant.margin.js";
import { borderClearance } from "./constant.border-clearance.js";
import { wallClearance } from "./constant.wall-clearance.js";
import { clearancesOf } from "./function.clearances-of.js";
import { createRouter } from "./function.create-router.js";
import { wallOf } from "./function.wall-of.js";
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

/**
 * Routes one link from `from` to `to` among `boxes`, `walls` and `borders`, as it's drawn: to where it may last turn,
 * `margin` short of `to`, and on right into it.
 */
const route = (from: Point, to: Point, boxes: readonly Box[] = [], walls: readonly Box[] = [], borders: readonly Box[] = []): readonly Point[] => {
    const last = { x: to.x - margin, y: to.y };
    const walled = walls.map(wall => wallOf(wall, null, wall.top));
    return [...createRouter(boxes, walled, clearancesOf(boxes, walled, borders, []), [from, last]).route(from, last), to];
};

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

    it("keeps a link between two ends in a wall inside it, though a wall stacked below leaves a gap to come round through", () => {
        // A layer and one under it, 28 apart, as stacked layers are; a box in the upper one between the ends.
        const upper = { left: 400, right: 1000, top: 60, bottom: 440 }, lower = { left: 400, right: 1000, top: 468, bottom: 880 };
        const box = { left: 430, right: 900, top: 150, bottom: 380 };
        const points = route({ x: 906, y: 260 }, { x: 424, y: 160 }, [box], [upper, lower]);
        expect(facesRight(points)).toBe(true);
        expect(points.every(point => upper.left < point.x && point.x < upper.right && upper.top < point.y && point.y < upper.bottom)).toBe(true);
    });

    it("runs outside a wall no nearer than its clearance but across to or from its side, and off a dashed border", () => {
        const wall = { left: 100, right: 300, top: 100, bottom: 300 }, border = { left: 60, right: 340, top: 60, bottom: 400 };
        // From a port on its right side round to the left of the wall.
        const points = route({ x: 300 + wallClearance, y: 200 }, { x: 100 - wallClearance, y: 150 }, [], [wall], [border]);
        expect(facesRight(points)).toBe(true);
        for (const [a, b] of stretches(points)) {
            if (a.x !== b.x) continue;
            const overlaps = Math.min(a.y, b.y) < wall.bottom + wallClearance && Math.max(a.y, b.y) > wall.top - wallClearance;
            if (overlaps) expect(a.x <= wall.left - wallClearance || a.x >= wall.right + wallClearance).toBe(true);
            for (const x of [border.left, border.right]) expect(Math.abs(a.x - x)).toBeGreaterThanOrEqual(borderClearance);
        }
        for (const [a, b] of stretches(points)) {
            if (a.y !== b.y || Math.min(a.x, b.x) >= wall.right || Math.max(a.x, b.x) <= wall.left) continue;
            expect(a.y <= wall.top - wallClearance || a.y >= wall.bottom + wallClearance).toBe(true);
        }
    });

    it("runs inside a wall along its sides only halfway across the gutters between it and what it holds", () => {
        // A module, its content inset 40 on each side and 30 below its heading: midlines at 20 in from its border.
        const border = { left: 0, right: 400, top: 0, bottom: 300 }, content = { left: 40, right: 360, top: 50, bottom: 260 };
        const wall = wallOf(border, content, 10);
        expect(wall.midlines).toEqual({ left: 20, right: 380, top: 30, bottom: 280 });
        // Two boxes in the content, a link from the right of the lower one round to the left of the upper.
        const boxes = [{ left: 60, right: 340, top: 60, bottom: 120 }, { left: 60, right: 340, top: 180, bottom: 240 }];
        const points = [...createRouter(boxes, [wall], clearancesOf(boxes, [wall], [], []), [{ x: 380, y: 210 }, { x: 20, y: 90 }]).route({ x: 380, y: 210 }, { x: 20, y: 90 }), { x: 60, y: 90 }];
        expect(facesRight(points)).toBe(true);
        for (const [a, b] of stretches(points)) {
            if (a.x === b.x && (a.x < content.left || a.x > content.right)) expect([20, 380]).toContain(a.x);
            if (a.y === b.y && (a.y < content.top || a.y > content.bottom)) expect([30, 280]).toContain(a.y);
        }
        expect(points.every(point => border.left < point.x && point.x < border.right && border.top < point.y && point.y < border.bottom)).toBe(true);
    });
});
