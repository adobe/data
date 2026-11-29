// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { createRouter } from "./function.create-router.js";
import type { Box } from "./type.box.js";
import type { End } from "./type.end.js";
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

/** Routes one link from `from` to `to` among `boxes` and `modules`. */
const route = (from: End, to: End, boxes: readonly Box[] = [], modules: readonly Box[] = []): readonly Point[] => createRouter(boxes, modules, [from, to])(from, to);

describe("createRouter", () => {
    it("joins two ends facing each other straight", () => {
        expect(cornersOf(route({ x: 0, y: 50, side: 1 }, { x: 200, y: 50, side: -1 }))).toEqual([{ x: 0, y: 50 }, { x: 200, y: 50 }]);
    });

    it("goes around a box between its ends, at 90 degrees, keeping clear of it", () => {
        const box = { left: 80, right: 120, top: 0, bottom: 100 };
        const points = route({ x: 0, y: 50, side: 1 }, { x: 200, y: 50, side: -1 }, [box]);
        expect(points[0]).toEqual({ x: 0, y: 50 });
        expect(points.at(-1)).toEqual({ x: 200, y: 50 });
        for (const [a, b] of stretches(points)) {
            expect(a.x === b.x || a.y === b.y).toBe(true);
            expect(crosses(a, b, { left: box.left - 5, right: box.right + 5, top: box.top - 5, bottom: box.bottom + 5 })).toBe(false);
        }
    });

    it("arrives facing its end: rightward into one facing left", () => {
        // The end leaves the left of a box; another box, below, gives the grid a line left of it.
        const boxes = [{ left: 112, right: 180, top: 180, bottom: 220 }, { left: 0, right: 20, top: 300, bottom: 320 }];
        const points = cornersOf(route({ x: 0, y: 0, side: 1 }, { x: 100, y: 200, side: -1 }, boxes));
        const [last, end] = points.slice(-2);
        expect(end).toEqual({ x: 100, y: 200 });
        expect(last?.y).toBe(200);
        expect(last?.x).toBeLessThan(100);
    });

    it("enters a module sideways, never across its top or bottom", () => {
        const module = { left: 100, right: 400, top: 100, bottom: 400 };
        const points = route({ x: 0, y: 0, side: 1 }, { x: 250, y: 250, side: -1 }, [], [module]);
        expect(points.at(-1)).toEqual({ x: 250, y: 250 });
        for (const [a, b] of stretches(points)) {
            if (a.x !== b.x) continue;
            // A vertical stretch inside the module's columns stays wholly inside it or wholly outside.
            if (a.x <= module.left || a.x >= module.right) continue;
            const inside = (y: number): boolean => module.top < y && y < module.bottom;
            expect(inside(a.y)).toBe(inside(b.y));
        }
    });

    it("stays outside a module it needn't enter, though through it is shorter", () => {
        const module = { left: 100, right: 300, top: -200, bottom: 200 };
        const points = route({ x: 0, y: 0, side: 1 }, { x: 400, y: 0, side: -1 }, [], [module]);
        // Through it sideways costs its crossings and its width at four times its length; around it, its height.
        expect(points.some(point => module.left < point.x && point.x < module.right && module.top < point.y && point.y < module.bottom)).toBe(false);
    });

    it("gives one bend when its end is walled in", () => {
        const walls = [{ left: 180, right: 260, top: 0, bottom: 20 }, { left: 180, right: 260, top: 80, bottom: 100 }, { left: 180, right: 190, top: 0, bottom: 100 }, { left: 250, right: 260, top: 0, bottom: 100 }];
        expect(route({ x: 0, y: 0, side: 1 }, { x: 220, y: 50, side: -1 }, walls)).toEqual([{ x: 0, y: 0, side: 1 }, { x: 0, y: 50 }, { x: 220, y: 50, side: -1 }]);
    });
});
