// © 2026 Adobe. MIT License. See /LICENSE for details.
import { portSpacing as spacing } from "./constant.port-spacing.js";
import type { BoundaryPort } from "./type.boundary-port.js";
import type { Box } from "./type.box.js";
import type { LayoutBox } from "./type.layout-box.js";
import type { LayoutEnd } from "./type.layout-end.js";
import type { LayoutLink } from "./type.layout-link.js";
import type { Point } from "./type.point.js";
import type { Segment } from "./type.segment.js";


/**
 * Each link's way through `boxes`, the boxes holding its ends, and the ports on their borders. A link leaves its
 * source's output, on the right, and enters its target's input, on the left. A link between two ends in one box stays
 * inside it: one segment, `within` it. A link leaving a box runs inside it to an output port on its right border, level
 * with its source, one per source; one entering a box, from an input port on its left border, level with its target,
 * one per target; between them it runs outside every box. An end bundled in its box, hidden in it or its box folded,
 * joins the box's one port on that side, level with its heading, without a segment inside; a link with an end bundled
 * in the box holding both its ends isn't drawn, its chain null. Ports on one side of a box are `spacing` apart at
 * least. A port stays level with its end where nothing is between them and no port above has that height, and a
 * bundled one moved down past the port above where too close to it. Each other port takes one of its end's lanes still
 * free, the nearest above or below it: where both are, the one on which `route`, a segment's path, takes its links to
 * their other ends' boxes with fewest bends, then shortest, the port losing most by the other choosing first; where
 * none is, the free height nearest its end's first lane, inside the box.
 */
export const segmentsOf = <Style>(
    boxes: ReadonlyMap<string, LayoutBox>, route: (from: Point, to: Point) => readonly Point[], links: readonly LayoutLink<Style>[],
): {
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
            end: end.point, lanes: end.bundled ? [] : end.lanes, level: end.bundled || end.lanes[0] === end.point.y,
            style: end.bundled ? null : end.style, links: [],
        };
        ports.set(key, port);
        port.links.push(link);
        return port;
    };
    /** Where a link reaches an end's box, on a side, or the end itself outside any. */
    const borderOf = (end: LayoutEnd<Style>, side: "left" | "right"): Point => {
        const box = end.box === null ? undefined : boxes.get(end.box);
        if (box === undefined) return end.point;
        return { x: side === "left" ? box.rect.left : box.rect.right, y: end.bundled ? box.heading : end.point.y };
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
        const placed: number[] = [];
        const waiting: Building<Style>[] = [];
        for (const port of side) {
            const above = placed.at(-1);
            if (port.level && (above === undefined || port.y >= above + spacing)) placed.push(port.y);
            else if (port.level && port.lanes.length === 0) placed.push(port.y = (above ?? port.y) + spacing);
            else waiting.push(port);
        }
        const free = (height: number): boolean => placed.every(other => Math.abs(height - other) >= spacing);
        const costs = new Map<Building<Style>, Map<number, Cost>>();
        const costOf = (port: Building<Style>, lane: number): Cost => {
            const known = costs.get(port) ?? new Map<number, Cost>();
            costs.set(port, known);
            const found = known.get(lane);
            if (found !== undefined) return found;
            const right = port.side === "right", at = { x: port.x, y: lane };
            const paths = [right ? route(port.end, at) : route(at, port.end), ...port.links.flatMap(index => {
                const link = links[index];
                if (link === undefined) return [];
                const far = borderOf(right ? link.to : link.from, right ? "left" : "right");
                return [right ? route(at, far) : route(far, at)];
            })];
            const cost = paths.reduce((sum, path) => ({ bends: sum.bends + bendsOf(path), length: sum.length + lengthOf(path) }), { bends: 0, length: 0 });
            known.set(lane, cost);
            return cost;
        };
        /** A port's free lanes, nearest above and below its end, cheapest first. */
        const choicesOf = (port: Building<Style>): { readonly lane: number; readonly cost: Cost }[] => {
            const lanes = port.lanes.filter(free);
            const nearest = [lanes.find(lane => lane < port.end.y), lanes.find(lane => lane > port.end.y)].flatMap(lane => lane ?? []);
            if (nearest.length < 2) return nearest.map(lane => ({ lane, cost: none }));
            return nearest.map(lane => ({ lane, cost: costOf(port, lane) })).sort((a, b) => compare(a.cost, b.cost));
        };
        // Each turn, the port losing most by not choosing first, one with a single lane above all, takes its cheapest.
        while (waiting.length > 0) {
            const options = waiting.map(port => ({ port, choices: choicesOf(port) }));
            const losing = options.reduce((most, option) => {
                const loss = lossOf(option.choices), mostLoss = lossOf(most.choices);
                return mostLoss !== null && (loss === null || compare(loss, mostLoss) > 0) ? option : most;
            });
            waiting.splice(waiting.indexOf(losing.port), 1);
            losing.port.y = losing.choices[0]?.lane ?? freeNearest(losing.port.lanes[0] ?? losing.port.y, placed, boxes.get(losing.port.box)?.rect);
            placed.push(losing.port.y);
        }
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
    return { ports: [...ports.values()].map(({ end: _end, lanes: _lanes, level: _level, ...port }) => port), chains };
};

/** The height nearest `y` at least `spacing` from each of `placed`, and from the top and bottom of `border` where given. */
const freeNearest = (y: number, placed: readonly number[], border?: Box): number => {
    let found = Infinity;
    const inside = (height: number): boolean => border === undefined || (border.top + spacing <= height && height <= border.bottom - spacing);
    for (const candidate of [y, ...placed.flatMap(other => [other - spacing, other + spacing])]) {
        if (Math.abs(candidate - y) < Math.abs(found - y) && inside(candidate) && placed.every(other => Math.abs(candidate - other) >= spacing)) found = candidate;
    }
    return found === Infinity ? y : found;
};

/** How many bends a path makes, and how long it is. */
type Cost = { readonly bends: number; readonly length: number };

/** No cost: a lane without another to weigh it against. */
const none: Cost = { bends: 0, length: 0 };

/** Orders costs by bends, then length. */
const compare = (a: Cost, b: Cost): number => a.bends - b.bends || a.length - b.length;

/** What a port loses taking its second choice rather than its first; null, more than any, with one choice only. */
const lossOf = (choices: readonly { readonly cost: Cost }[]): Cost | null => {
    const [first, second] = choices;
    if (first === undefined) return none;
    return second === undefined ? null : { bends: second.cost.bends - first.cost.bends, length: second.cost.length - first.cost.length };
};

const bendsOf = (points: readonly Point[]): number => {
    let bends = 0;
    for (let at = 2; at < points.length; at++) {
        const a = points[at - 2], b = points[at - 1], c = points[at];
        if (a !== undefined && b !== undefined && c !== undefined && (a.x === b.x) !== (b.x === c.x) && !(a.x === b.x && a.y === b.y) && !(b.x === c.x && b.y === c.y)) bends++;
    }
    return bends;
};

const lengthOf = (points: readonly Point[]): number => points.reduce((sum, point, at) => {
    const before = points[at - 1];
    return before === undefined ? sum : sum + Math.abs(point.x - before.x) + Math.abs(point.y - before.y);
}, 0);

/** A port as it's placed, its end, its end's lanes, and whether it stays level with its end. */
type Building<Style> = {
    readonly box: string; readonly side: "left" | "right"; readonly x: number; y: number; readonly end: Point; readonly lanes: readonly number[]; readonly level: boolean;
    readonly style: Style | null; readonly links: number[];
};
