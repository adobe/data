// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { segmentsOf } from "./function.segments-of.js";
import type { LayoutBox } from "./type.layout-box.js";
import type { LayoutEnd } from "./type.layout-end.js";
import type { Point } from "./type.point.js";

/** Two boxes side by side: `a`, its heading at 10, and `b`, its heading at 210. */
const boxes = new Map<string, LayoutBox>([
    ["a", { rect: { left: 0, right: 100, top: 0, bottom: 100 }, heading: 10 }],
    ["b", { rect: { left: 200, right: 300, top: 200, bottom: 300 }, heading: 210 }],
]);

/** A link's way straight from one point to another, as if nothing were in the way. */
const route = (from: Point, to: Point): readonly Point[] => [from, to];

/** A link's way from one point to another turning once, down or up, then across. */
const turning = (from: Point, to: Point): readonly Point[] => [from, { x: from.x, y: to.y }, to];

const end = (box: string | null, x: number, y: number, bundled = false, lanes = [y]): LayoutEnd<string> => ({ point: { x, y }, box, bundled, lanes, style: `${box}@${y}` });

describe("segmentsOf", () => {
    it("takes a link leaving a box out through an output port and in through the other's input port, level with each end", () => {
        const { ports, chains } = segmentsOf(boxes, route, [{ from: end("a", 80, 40), to: end("b", 220, 250) }]);
        expect(ports).toEqual([
            { box: "a", side: "right", x: 100, y: 40, style: "a@40", links: [0] },
            { box: "b", side: "left", x: 200, y: 250, style: "b@250", links: [0] },
        ]);
        expect(chains[0]).toEqual([
            { from: { x: 80, y: 40 }, to: { x: 100, y: 40 }, within: "a" },
            { from: { x: 100, y: 40 }, to: { x: 200, y: 250 }, within: null },
            { from: { x: 200, y: 250 }, to: { x: 220, y: 250 }, within: "b" },
        ]);
    });

    it("keeps a port with no lane free inside its box, below the ports above it", () => {
        // Three ends near a's top, each with only the lane at 15 to take: the last ones find a free height below it, not above the border.
        const { ports } = segmentsOf(boxes, route, [15, 16, 17].map(y => ({ from: end("a", 80, y + 40, false, [15]), to: end("b", 220, 250 + y) })));
        const heights = ports.filter(port => port.box === "a").map(port => port.y);
        expect(heights.every(y => y >= 10 && y <= 90), JSON.stringify(heights)).toBe(true);
    });

    it("keeps a link between two ends in one box inside it, without ports", () => {
        const { ports, chains } = segmentsOf(boxes, route, [{ from: end("a", 80, 40), to: end("a", 20, 60) }]);
        expect(ports).toEqual([]);
        expect(chains[0]).toEqual([{ from: { x: 80, y: 40 }, to: { x: 20, y: 60 }, within: "a" }]);
    });

    it("gives each end one port, shared by its links", () => {
        const { ports } = segmentsOf(boxes, route, [{ from: end("a", 80, 40), to: end("b", 220, 250) }, { from: end("a", 80, 40), to: end("b", 220, 270) }]);
        expect(ports.map(port => [port.side, port.y, port.links])).toEqual([["right", 40, [0, 1]], ["left", 250, [0]], ["left", 270, [1]]]);
    });

    it("bundles the ends of a folded box or hidden in it at its one port on each side, level with its heading", () => {
        const { ports, chains } = segmentsOf(boxes, route, [
            { from: end("a", 50, 10, true), to: end("b", 220, 250) },
            { from: end("a", 50, 10, true), to: end("b", 220, 280) },
            { from: end("b", 280, 250), to: end("a", 50, 10, true) },
        ]);
        expect(ports.filter(port => port.box === "a")).toEqual([
            { box: "a", side: "right", x: 100, y: 10, style: null, links: [0, 1] },
            { box: "a", side: "left", x: 0, y: 10, style: null, links: [2] },
        ]);
        // No segment runs inside the box an end is bundled in.
        expect(chains[0]?.[0]).toEqual({ from: { x: 100, y: 10 }, to: { x: 200, y: 250 }, within: null });
        expect(chains[2]?.at(-1)).toEqual({ from: { x: 300, y: 250 }, to: { x: 0, y: 10 }, within: null });
    });

    it("doesn't draw a link with an end bundled in the box holding both its ends", () => {
        expect(segmentsOf(boxes, route, [{ from: end("a", 50, 10, true), to: end("a", 20, 60) }]).chains).toEqual([null]);
    });

    it("runs a link from or to an end in no box straight outside", () => {
        const { ports, chains } = segmentsOf(boxes, route, [{ from: end(null, 500, 40), to: end("b", 220, 250) }]);
        expect(ports.map(port => port.box)).toEqual(["b"]);
        expect(chains[0]?.[0]).toEqual({ from: { x: 500, y: 40 }, to: { x: 200, y: 250 }, within: null });
    });

    it("moves a port whose height is taken, with no lane free, to the free height nearest, its spacing from the rest", () => {
        const { ports } = segmentsOf(boxes, route, [
            { from: end("a", 80, 14), to: end("b", 220, 250) },
            { from: end("a", 50, 10, true), to: end("b", 220, 260) },
            { from: end("a", 80, 16), to: end("b", 220, 290) },
        ]);
        expect(ports.filter(port => port.box === "a").map(port => port.y)).toEqual([20, 10, 30]);
    });

    it("takes a port of an end with something in its way to the lane on the way to its links' other ends", () => {
        // An end at 40, its way to the border blocked: lanes just above, at 30, and below, at 50.
        const blocked = (x: number, y: number): LayoutEnd<string> => ({ ...end("a", x, y), lanes: [30, 50] });
        const down = segmentsOf(boxes, turning, [{ from: blocked(80, 40), to: end("b", 220, 250) }]);
        expect(down.ports.find(port => port.box === "a")?.y).toBe(50);
        const up = segmentsOf(boxes, turning, [{ from: blocked(80, 40), to: end(null, 500, -100) }]);
        expect(up.ports.find(port => port.box === "a")?.y).toBe(30);
        expect(up.chains[0]?.[0]).toEqual({ from: { x: 80, y: 40 }, to: { x: 100, y: 30 }, within: "a" });
    });

    it("gives a lane both want to the port losing more without it", () => {
        // Both ends' lanes: one above, at 30; the first's other below, at 50, the second's far below, at 90.
        const first = { ...end("a", 80, 40), lanes: [30, 50] }, second = { ...end("a", 60, 45), lanes: [30, 90] };
        const { ports } = segmentsOf(boxes, turning, [{ from: first, to: end(null, 500, -100) }, { from: second, to: end(null, 500, -100) }]);
        expect(ports.map(port => port.y)).toEqual([50, 30]);
    });
});
