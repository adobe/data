// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { segmentsOf } from "./function.segments-of.js";
import type { LayoutBox } from "./type.layout-box.js";
import type { LayoutEnd } from "./type.layout-end.js";

/** Two boxes side by side: `a`, its heading at 10, and `b`, its heading at 210. */
const boxes = new Map<string, LayoutBox>([
    ["a", { rect: { left: 0, right: 100, top: 0, bottom: 100 }, heading: 10 }],
    ["b", { rect: { left: 200, right: 300, top: 200, bottom: 300 }, heading: 210 }],
]);

const end = (box: string | null, x: number, y: number, bundled = false): LayoutEnd<string> => ({ point: { x, y }, box, bundled, style: `${box}@${y}` });

describe("segmentsOf", () => {
    it("takes a link leaving a box out through an output port and in through the other's input port, level with each end", () => {
        const { ports, chains } = segmentsOf(boxes, [{ from: end("a", 80, 40), to: end("b", 220, 250) }]);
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

    it("keeps a link between two ends in one box inside it, without ports", () => {
        const { ports, chains } = segmentsOf(boxes, [{ from: end("a", 80, 40), to: end("a", 20, 60) }]);
        expect(ports).toEqual([]);
        expect(chains[0]).toEqual([{ from: { x: 80, y: 40 }, to: { x: 20, y: 60 }, within: "a" }]);
    });

    it("gives each end one port, shared by its links", () => {
        const { ports } = segmentsOf(boxes, [{ from: end("a", 80, 40), to: end("b", 220, 250) }, { from: end("a", 80, 40), to: end("b", 220, 270) }]);
        expect(ports.map(port => [port.side, port.y, port.links])).toEqual([["right", 40, [0, 1]], ["left", 250, [0]], ["left", 270, [1]]]);
    });

    it("bundles the ends of a folded box or hidden in it at its one port on each side, level with its heading", () => {
        const { ports, chains } = segmentsOf(boxes, [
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
        expect(segmentsOf(boxes, [{ from: end("a", 50, 10, true), to: end("a", 20, 60) }]).chains).toEqual([null]);
    });

    it("runs a link from or to an end in no box straight outside", () => {
        const { ports, chains } = segmentsOf(boxes, [{ from: end(null, 500, 40), to: end("b", 220, 250) }]);
        expect(ports.map(port => port.box)).toEqual(["b"]);
        expect(chains[0]?.[0]).toEqual({ from: { x: 500, y: 40 }, to: { x: 200, y: 250 }, within: null });
    });

    it("stacks ports on one side closer than their spacing, each below the one above", () => {
        const { ports } = segmentsOf(boxes, [
            { from: end("a", 80, 14), to: end("b", 220, 250) },
            { from: end("a", 50, 10, true), to: end("b", 220, 260) },
            { from: end("a", 80, 16), to: end("b", 220, 290) },
        ]);
        expect(ports.filter(port => port.box === "a").map(port => port.y)).toEqual([20, 10, 30]);
    });
});
