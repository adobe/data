// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { BoundaryPort } from "./type.boundary-port.js";
import type { LayoutBox } from "./type.layout-box.js";
import type { LayoutEnd } from "./type.layout-end.js";
import type { LayoutLink } from "./type.layout-link.js";
import type { Point } from "./type.point.js";
import type { Segment } from "./type.segment.js";

/** How far apart ports on one side of a box are drawn, at least. */
const spacing = 10;

/**
 * Each link's way through `boxes`, the boxes holding its ends, and the ports on their borders. A link leaves its
 * source's output, on the right, and enters its target's input, on the left. A link between two ends in one box stays
 * inside it: one segment, `within` it. A link leaving a box runs inside it to an output port on its right border, level
 * with its source, one per source; one entering a box, from an input port on its left border, level with its target,
 * one per target; between them it runs outside every box. An end bundled in its box, hidden in it or its box folded,
 * joins the box's one port on that side, level with its heading, without a segment inside; a link with an end bundled
 * in the box holding both its ends isn't drawn, its chain null. Ports on one side of a box are `spacing` apart at
 * least, each moved down past the one above.
 */
export const segmentsOf = <Style>(boxes: ReadonlyMap<string, LayoutBox>, links: readonly LayoutLink<Style>[]): {
    readonly ports: readonly BoundaryPort<Style>[];
    readonly chains: readonly (readonly Segment[] | null)[];
} => {
    const ports = new Map<string, Building<Style>>();
    const portOf = (link: number, end: LayoutEnd<Style>, side: "left" | "right"): Building<Style> | null => {
        const box = end.box === null ? undefined : boxes.get(end.box);
        if (end.box === null || box === undefined) return null;
        const key = `${end.box}:${side}:${end.bundled ? "bundled" : `${end.point.x},${end.point.y}`}`;
        const port = ports.get(key) ?? {
            box: end.box, side, x: side === "left" ? box.rect.left : box.rect.right, y: end.bundled ? box.heading : end.point.y,
            style: end.bundled ? null : end.style, links: [],
        };
        ports.set(key, port);
        port.links.push(link);
        return port;
    };
    const ways = links.map((link, index) => {
        if (link.from.box !== null && link.from.box === link.to.box && boxes.has(link.from.box)) {
            return link.from.bundled || link.to.bundled ? null : { out: null, into: null, inOne: true };
        }
        return { out: portOf(index, link.from, "right"), into: portOf(index, link.to, "left"), inOne: false };
    });
    const sides = new Map<string, Building<Style>[]>();
    for (const port of ports.values()) {
        const key = `${port.box}:${port.side}`;
        sides.set(key, [...sides.get(key) ?? [], port]);
    }
    for (const side of sides.values()) {
        side.sort((a, b) => a.y - b.y);
        side.forEach((port, at) => {
            const above = side[at - 1];
            if (above !== undefined) port.y = Math.max(port.y, above.y + spacing);
        });
    }
    const pointOf = (port: Building<Style> | null): Point | null => port === null ? null : { x: port.x, y: port.y };
    const chains = links.map((link, index): readonly Segment[] | null => {
        const way = ways[index];
        if (way === null || way === undefined) return null;
        if (way.inOne) return [{ from: link.from.point, to: link.to.point, within: link.from.box }];
        const out = pointOf(way.out), into = pointOf(way.into);
        const segments: Segment[] = [];
        if (out !== null && !link.from.bundled) segments.push({ from: link.from.point, to: out, within: link.from.box });
        segments.push({ from: out ?? link.from.point, to: into ?? link.to.point, within: null });
        if (into !== null && !link.to.bundled) segments.push({ from: into, to: link.to.point, within: link.to.box });
        return segments;
    });
    return { ports: [...ports.values()], chains };
};

/** A port as it's placed, its height moved down past the one above. */
type Building<Style> = { readonly box: string; readonly side: "left" | "right"; readonly x: number; y: number; readonly style: Style | null; readonly links: number[] };
