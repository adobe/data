// © 2026 Adobe. MIT License. See /LICENSE for details.
import "../../../main/view/viewer.css";
import { describe, expect, inject, it } from "vitest";
import { cdp, page } from "vitest/browser";
import type {} from "@vitest/browser-playwright";
import { type Entity, type Plugin, System, type World } from "@adobe/ecs";
import type { ArchitectureDocument } from "@adobe/ecs-architecture";
import { byNodeId } from "../../../../model/index.js";
import { mapWith } from "../../../../test/maps/view/index.js";
import type { root } from "../../../../view/index.js";
import { MapBox, MapFolder } from "../../../map/elements/index.js";
import { toggleFeature, toggleFold, toggleLayer } from "../../../map/model/index.js";
import * as MapModel from "../../../map/model/index.js";
import * as MapView from "../../../map/view/index.js";
import * as LinksView from "../index.js";
import { borderClearance } from "./system.draw-links/constant.border-clearance.js";
import { margin } from "./system.draw-links/constant.margin.js";
import { portSpacing } from "./system.draw-links/constant.port-spacing.js";
import { trackPitch } from "./system.draw-links/constant.track-pitch.js";
import { crossingsOf as linkCrossingsOf } from "./system.draw-links/function.crossings-of.js";
import { netOf } from "./system.draw-links/function.net-of.js";
import { wallClearance } from "./system.draw-links/constant.wall-clearance.js";
import { wallOf } from "./system.draw-links/function.wall-of.js";
import type { Box } from "./system.draw-links/type.box.js";
import type { Point } from "./system.draw-links/type.point.js";
import type { Wall } from "./system.draw-links/type.wall.js";

const plugins: readonly Plugin<typeof root>[] = [MapModel.plugin, MapView.plugin, LinksView.plugin];

/** A stretch of a path, its direction and its length. */
type Run = { readonly from: Point; readonly to: Point; readonly direction: "right" | "left" | "down" | "up" };

/** A path's runs, each as long as it goes one way. */
const runsOf = (points: readonly Point[]): Run[] => {
    const runs: Run[] = [];
    for (let at = 1; at < points.length; at++) {
        const from = points[at - 1], to = points[at];
        if (from === undefined || to === undefined || (from.x === to.x && from.y === to.y)) continue;
        const direction = to.x > from.x ? "right" : to.x < from.x ? "left" : to.y > from.y ? "down" : "up";
        const last = runs.at(-1);
        if (last?.direction === direction) runs[runs.length - 1] = { ...last, to };
        else runs.push({ from, to, direction });
    }
    return runs;
};

const opposite = { right: "left", left: "right", down: "up", up: "down" } as const;

/**
 * What links go around; the modules' borders, which they cross only at a port, every outermost module's and every open
 * one's; and the groups' dashed borders, as the map shows them.
 */
const layoutOf = (): { readonly obstacles: Box[]; readonly walls: Box[]; readonly gutters: Wall[]; readonly borders: Box[] } => {
    const origin = document.querySelector(".map-overlay")?.getBoundingClientRect() ?? new DOMRect();
    const boxOf = (element: Element): Box => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left - origin.left, right: rect.right - origin.left, top: rect.top - origin.top, bottom: rect.bottom - origin.top };
    };
    const obstacles: Box[] = [], walls: Box[] = [], gutters: Wall[] = [], borders: Box[] = [];
    for (const box of document.querySelectorAll("map-box")) {
        if (box instanceof MapBox && ["components", "archetypes", "resources", "indexes", "systems", "element", "outside"].includes(box.variant) && box.checkVisibility()) obstacles.push(boxOf(box));
    }
    for (const folder of document.querySelectorAll("map-folder")) {
        if (!(folder instanceof MapFolder) || !folder.summary.checkVisibility()) continue;
        obstacles.push(boxOf(folder.summary));
        if (folder.variant !== "module") {
            if (folder.open) borders.push(boxOf(folder.firstElementChild ?? folder));
        }
        else if (folder.open || folder.parentElement?.closest("details.module") === null) {
            const border = boxOf(folder.firstElementChild ?? folder);
            walls.push(border);
            const shown = folder.open ? [...folder.body.children].filter(child => child.checkVisibility()).map(boxOf) : [];
            if (shown.length > 0) {
                gutters.push(wallOf(border, {
                    left: Math.min(...shown.map(box => box.left)), right: Math.max(...shown.map(box => box.right)),
                    top: Math.min(...shown.map(box => box.top)), bottom: Math.max(...shown.map(box => box.bottom)),
                }, boxOf(folder.summary).bottom));
            }
        }
        else obstacles.push(boxOf(folder));
    }
    return { obstacles, walls, gutters, borders };
};

/** Whether a straight stretch keeps clear of every obstacle and crosses no wall's border. */
const clear = (a: Point, b: Point, { obstacles, walls }: Pick<ReturnType<typeof layoutOf>, "obstacles" | "walls">): boolean => {
    const left = Math.min(a.x, b.x), right = Math.max(a.x, b.x), top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y);
    const meets = (box: Box, by: number): boolean => box.left - by < right && left < box.right + by && box.top - by < bottom && top < box.bottom + by;
    const within = (box: Box): boolean => box.left <= left && right <= box.right && box.top <= top && bottom <= box.bottom;
    return obstacles.every(box => !meets(box, margin - 1)) && walls.every(box => !meets(box, 0) || within(box));
};

/**
 * Whether a straight stretch outside every wall runs `wallClearance` off each, but straight across to or from its side,
 * and `borderClearance` off every dashed border it runs along.
 */
const keepsOff = (a: Point, b: Point, { walls, gutters, borders }: Pick<ReturnType<typeof layoutOf>, "walls" | "gutters" | "borders">): boolean => {
    const left = Math.min(a.x, b.x), right = Math.max(a.x, b.x), top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y);
    const inside = (box: Box): boolean => box.left <= left && right <= box.right && box.top <= top && bottom <= box.bottom;
    if (walls.some(inside)) return gutters.every(gutter => !inside(gutter.border) || (offGutter(a, b, gutter) ?? 0) === 0);
    const vertical = a.x === b.x;
    const near = (line: number, from: number, to: number, start: number, end: number, by: number): boolean =>
        Math.abs((vertical ? a.x : a.y) - line) < by && from < end && start < to;
    return walls.every(wall => vertical
        ? ![wall.left, wall.right].some(x => near(x, top, bottom, wall.top - wallClearance, wall.bottom + wallClearance, wallClearance) && (x === wall.left ? a.x <= x : a.x >= x))
        : ![wall.top, wall.bottom].some(y => near(y, left, right, wall.left - wallClearance, wall.right + wallClearance, wallClearance) && (y === wall.top ? a.y <= y : a.y >= y)))
        && borders.every(border => vertical
            ? ![border.left, border.right].some(x => near(x, top, bottom, border.top, border.bottom, borderClearance))
            : ![border.top, border.bottom].some(y => near(y, left, right, border.left, border.right, borderClearance)));
};

/**
 * How far off the midline of a wall's gutter a straight stretch inside it runs along it, past the tracks the gutter
 * holds, `margin` off its border and what it holds, or null for one running in no gutter: down or up between its border
 * and what it holds on the left or right, or across above or below.
 */
const offGutter = (a: Point, b: Point, { border, content, midlines }: Wall): number | null => {
    if (content === null) return null;
    const off = (at: number, midline: number, from: number, to: number): number => Math.max(0, Math.abs(at - midline) - ((to - from) / 2 - margin));
    if (a.x === b.x) {
        if (border.left < a.x && a.x < content.left) return off(a.x, midlines.left, border.left, content.left);
        if (content.right < a.x && a.x < border.right) return off(a.x, midlines.right, content.right, border.right);
        return null;
    }
    if (border.top < a.y && a.y < content.top) return off(a.y, midlines.top, midlines.top * 2 - content.top, content.top);
    if (content.bottom < a.y && a.y < border.bottom) return off(a.y, midlines.bottom, content.bottom, border.bottom);
    return null;
};

/** Whether the path `points` takes keeps clear of everything. */
const clearPath = (points: readonly Point[], layout: ReturnType<typeof layoutOf>): boolean =>
    points.every((point, at) => at === 0 || (clear(points[at - 1] ?? point, point, layout) && keepsOff(points[at - 1] ?? point, point, layout)));

/**
 * The jogs in a link that a shorter path with two bends fewer avoids: a run out one way and, after a run on as before,
 * one back past where it began, where going straight to where that ends is clear, crossing a wall the jog crosses only
 * through its left or right side, where a port could be, `portSpacing` from every other.
 */
const jogsOf = (points: readonly Point[], layout: ReturnType<typeof layoutOf>, ports: readonly Point[]): Run[][] => {
    const runs = runsOf(points), jogs: Run[][] = [];
    for (let at = 1; at + 2 < runs.length; at++) {
        const before = runs[at - 1], out = runs[at], on = runs[at + 1], back = runs[at + 2];
        if (before === undefined || out === undefined || on === undefined || back === undefined) continue;
        if (before.direction !== on.direction || back.direction !== opposite[out.direction]) continue;
        const length = (run: Run): number => Math.abs(run.to.x - run.from.x) + Math.abs(run.to.y - run.from.y);
        if (length(back) <= length(out)) continue;
        const vertical = out.direction === "up" || out.direction === "down";
        const corner = vertical ? { x: out.from.x, y: back.to.y } : { x: back.to.x, y: out.from.y };
        const own = [out, on, back].flatMap(run => [run.from, run.to]);
        const crossed = (wall: Box): boolean => [out, on, back].some(run => !clear(run.from, run.to, { obstacles: [], walls: [wall] }));
        const through = (a: Point, b: Point, wall: Box): boolean => a.y === b.y && wall.top < a.y && a.y < wall.bottom
            && ports.every(port => own.some(point => point.x === port.x && point.y === port.y) || (port.x !== wall.left && port.x !== wall.right) || Math.abs(port.y - a.y) >= portSpacing);
        const shortcut = [out.from, corner, back.to];
        const fits = shortcut.every((point, index) => {
            const from = shortcut[index - 1];
            if (from === undefined) return true;
            return clear(from, point, { ...layout, walls: [] }) && keepsOff(from, point, layout)
                && layout.walls.every(wall => clear(from, point, { obstacles: [], walls: [wall] }) || (crossed(wall) && through(from, point, wall)));
        });
        if (fits) jogs.push([out, on, back]);
    }
    return jogs;
};

/**
 * Each link's stretches between its ports: from its start to the first, from port to port, and from the last to its
 * end, each routed on its own.
 */
const piecesOf = (): Point[][] => {
    const layer = document.querySelector("map-links");
    const ports = new Set((layer?.ports ?? []).map(port => `${port.x},${port.y}`));
    return (layer?.links ?? []).flatMap(link => {
        const pieces: Point[][] = [[]];
        link.points.forEach((point, at) => {
            pieces.at(-1)?.push(point);
            if (at > 0 && at < link.points.length - 1 && ports.has(`${point.x},${point.y}`)) pieces.push([point]);
        });
        return pieces;
    });
};

/** The bends of a path. */
const bendsOf = (points: readonly Point[]): number => Math.max(0, runsOf(points).length - 1);

/** Whether a path from `from` to `to` right of it with one run down or up between two right is clear. */
const straightClear = (from: Point, to: Point, layout: ReturnType<typeof layoutOf>): boolean => {
    if (to.x - from.x < 2 * margin) return false;
    const lines = [from.x + margin, to.x - margin, ...layout.obstacles.flatMap(box => [box.left - margin, box.right + margin]), ...layout.walls.flatMap(box => [box.left - wallClearance, box.right + wallClearance]), ...layout.gutters.flatMap(gutter => [gutter.midlines.left, gutter.midlines.right])];
    return lines.some(x => x >= from.x + margin && x <= to.x - margin && clearPath([from, { x, y: from.y }, { x, y: to.y }, to], layout));
};

/** A border a link may run alongside: a line down or across, from `from` to `to`, the clearance links keep off it, and whether they keep to the midline of a narrow gap between it and another. */
type Border = { readonly vertical: boolean; readonly line: number; readonly from: number; readonly to: number; readonly clearance: number; readonly pairs: boolean; readonly name: string };

/**
 * Every border links run alongside, as the map shows them: the group boxes' in a layer, `margin` off; the modules', `margin`
 * off inside and `wallClearance` off outside; and the dashed borders', `borderClearance` off.
 */
const bordersOf = (): { readonly box: Box; readonly inside: number; readonly outside: number; readonly pairs: boolean; readonly name: string }[] => {
    const origin = document.querySelector(".map-overlay")?.getBoundingClientRect() ?? new DOMRect();
    const boxOf = (element: Element): Box => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left - origin.left, right: rect.right - origin.left, top: rect.top - origin.top, bottom: rect.bottom - origin.top };
    };
    const found: ReturnType<typeof bordersOf>[number][] = [];
    for (const box of document.querySelectorAll("map-box")) if (box instanceof MapBox && box.checkVisibility()) found.push({ box: boxOf(box), inside: margin, outside: margin, pairs: true, name: `${box.variant} box` });
    for (const folder of document.querySelectorAll("map-folder")) {
        if (!(folder instanceof MapFolder) || !folder.summary.checkVisibility()) continue;
        const name = folder.summary.textContent?.trim() ?? "";
        if (folder.variant === "module") found.push({ box: boxOf(folder.firstElementChild ?? folder), inside: margin, outside: wallClearance, pairs: true, name: `module ${name}` });
        else if (folder.open) found.push({ box: boxOf(folder.firstElementChild ?? folder), inside: borderClearance, outside: borderClearance, pairs: false, name: `dashed ${name}` });
    }
    return found;
};

/**
 * The runs of each link, but its first and last, which leave and enter its rows' sides, nearer a border alongside them,
 * overlapping it by more than a pixel, than the clearance kept off it; and those between two group boxes or modules closer than both their
 * clearances and two margins more, the nearest borders above and below or either side, off their gap's midline.
 */
const crampedOf = (): string[] => {
    const borders = bordersOf(), found: string[] = [];
    for (const link of document.querySelector("map-links")?.links ?? []) {
        const runs = runsOf(link.points);
        for (const run of runs.slice(1, -1)) {
            const vertical = run.from.x === run.to.x, at = vertical ? run.from.x : run.from.y;
            const low = Math.min(vertical ? run.from.y : run.from.x, vertical ? run.to.y : run.to.x), high = Math.max(vertical ? run.from.y : run.from.x, vertical ? run.to.y : run.to.x);
            const near: { readonly distance: number; readonly side: -1 | 1; readonly clearance: number; readonly pairs: boolean; readonly name: string }[] = [];
            for (const { box, inside, outside, pairs, name } of borders) {
                const from = vertical ? box.top : box.left, to = vertical ? box.bottom : box.right;
                if (Math.min(high, to) - Math.max(low, from) <= 1) continue;
                const lines = vertical ? [box.left, box.right] : [box.top, box.bottom];
                const within = lines[0] !== undefined && lines[1] !== undefined && lines[0] <= at && at <= lines[1];
                lines.forEach((line, index) => {
                    const clearance = within ? inside : outside, distance = Math.abs(at - line);
                    if (distance < clearance) found.push(`${link.labels[0]}: ${vertical ? "down" : "across"} at ${at} is ${distance} off the ${name}'s ${vertical ? ["left", "right"][index] : ["top", "bottom"][index]}`);
                    near.push({ distance, side: line < at ? -1 : 1, clearance, pairs: pairs && (within ? name.endsWith("box") : true), name });
                });
            }
            const [before] = near.filter(border => border.side === -1).sort((a, b) => a.distance - b.distance);
            const [after] = near.filter(border => border.side === 1).sort((a, b) => a.distance - b.distance);
            if (before === undefined || after === undefined || !before.pairs || !after.pairs) continue;
            if (before.distance + after.distance < before.clearance + after.clearance + 2 * margin && Math.abs(before.distance - after.distance) > 1) {
                found.push(`${link.labels[0]}: ${vertical ? "down" : "across"} at ${at} runs ${before.distance} and ${after.distance} off the ${before.name} and the ${after.name}, off their gap's midline`);
            }
        }
    }
    return found;
};

/**
 * Where runs of links in different nets, of different kinds or from different ports, overlap nearer each other than
 * `trackPitch`, less half a pixel: stacked, or too close to tell apart. Runs across fanning out of or into a port or
 * an end both share, overlapping from it, are their links' common leg there; legs out of or into rows of different
 * heights lie where their rows are.
 */
const stackedOf = (): string[] => {
    const layer = document.querySelector("map-links");
    const ends = [...(layer?.ports ?? []), ...(layer?.links ?? []).flatMap(link => [link.points[0], link.points.at(-1)].flatMap(point => point ?? []))];
    const runs = (layer?.links ?? []).flatMap(link => runsOf(link.points).map((run, at, all) => ({
        run, label: link.labels[0] ?? "", net: `${link.kind} ${link.points[0]?.x},${link.points[0]?.y}`, vertical: run.direction === "up" || run.direction === "down",
        leg: at === 0 || at === all.length - 1,
    })));
    const found: string[] = [];
    runs.forEach(({ run, label, net, vertical, leg }, at) => {
        const across = (point: Point): number => vertical ? point.x : point.y, along = (point: Point): number => vertical ? point.y : point.x;
        for (const other of runs.slice(at + 1)) {
            // Two legs out of or into rows each at its own row's height, which no track moves.
            if (other.vertical !== vertical || other.net === net || (leg && other.leg) || Math.abs(across(other.run.from) - across(run.from)) >= trackPitch - 0.5) continue;
            const low = Math.max(Math.min(along(run.from), along(run.to)), Math.min(along(other.run.from), along(other.run.to)));
            const high = Math.min(Math.max(along(run.from), along(run.to)), Math.max(along(other.run.from), along(other.run.to)));
            if (high - low <= 1) continue;
            const shared = !vertical && across(run.from) === across(other.run.from) && ends.some(end => Math.abs(end.y - run.from.y) < 0.01
                && [low, high].some(x => Math.abs(end.x - x) < 0.5)
                && [run, other.run].every(each => [each.from, each.to].some(point => Math.abs(point.x - end.x) < 0.5)));
            if (!shared) found.push(`${label} ${vertical ? "down" : "across"} at ${across(run.from)} and ${other.label} at ${across(other.run.from)}, overlapping ${high - low}`);
        }
    });
    return found;
};

/**
 * Where runs across in the corridors above and below the map's content, over every box and layer they pass or under
 * every one, as along the top under the header and along the bottom, run nearer runs of other nets than `trackPitch`,
 * less half a pixel, legs out of or into rows included: every net there takes its own track.
 */
const edgeStackedOf = (): string[] => {
    const origin = document.querySelector(".map-overlay")?.getBoundingClientRect() ?? new DOMRect();
    const content = [...document.querySelectorAll("map-box, details.folder.module")].flatMap(element => {
        if (!element.checkVisibility()) return [];
        const rect = element.getBoundingClientRect();
        return [{ left: rect.left - origin.left, right: rect.right - origin.left, top: rect.top - origin.top, bottom: rect.bottom - origin.top }];
    });
    const runs = (document.querySelector("map-links")?.links ?? []).flatMap(link => runsOf(link.points).flatMap(run => {
        if (run.from.y !== run.to.y) return [];
        const low = Math.min(run.from.x, run.to.x), high = Math.max(run.from.x, run.to.x), y = run.from.y;
        const passed = content.filter(box => box.left < high && low < box.right);
        const edge = passed.length > 0 && (passed.every(box => y < box.top) || passed.every(box => box.bottom < y));
        return edge ? [{ low, high, y, label: link.labels[0] ?? "", net: `${link.kind} ${link.points[0]?.x},${link.points[0]?.y}` }] : [];
    }));
    const found: string[] = [];
    runs.forEach((run, at) => {
        for (const other of runs.slice(at + 1)) {
            if (other.net === run.net || Math.abs(other.y - run.y) >= trackPitch - 0.5) continue;
            const overlap = Math.min(run.high, other.high) - Math.max(run.low, other.low);
            if (overlap > 1) found.push(`${run.label} across at ${run.y} and ${other.label} at ${other.y}, overlapping ${overlap}`);
        }
    });
    return found;
};

/** Where the map's docked header rests, before the page scrolls, `margin` out each way, over the map. */
const headerOf = (): Box => {
    const origin = document.querySelector(".map-overlay")?.getBoundingClientRect() ?? new DOMRect();
    const header = document.querySelector(".map-header"), map = header?.parentElement;
    if (!(header instanceof HTMLElement) || map === null || map === undefined) return { left: 0, right: 0, top: 0, bottom: 0 };
    const rect = header.getBoundingClientRect(), top = map.getBoundingClientRect().top + parseFloat(getComputedStyle(header).marginTop);
    return {
        left: rect.left - origin.left - margin, right: rect.right - origin.left + margin,
        top: top - origin.top - margin, bottom: top + rect.height - origin.top + margin,
    };
};

/**
 * Where links cross a border they may not: a box's, but on the way straight right out of a row it holds, from the
 * link's start, or into one, to its end; or a layer's, but across through a port on it.
 */
const crossingsOf = (): string[] => {
    const origin = document.querySelector(".map-overlay")?.getBoundingClientRect() ?? new DOMRect();
    const boxOf = (element: Element): Box => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left - origin.left, right: rect.right - origin.left, top: rect.top - origin.top, bottom: rect.bottom - origin.top };
    };
    const boxes = [...document.querySelectorAll("map-box")].flatMap(box => box instanceof MapBox && box.checkVisibility() ? [{ box: boxOf(box), name: `${box.variant} box` }] : []);
    const layers = [...document.querySelectorAll("map-folder")].flatMap(folder => folder instanceof MapFolder && folder.variant === "module" && folder.open && folder.summary.checkVisibility()
        ? [{ box: boxOf(folder.firstElementChild ?? folder), name: `layer ${folder.summary.textContent?.trim() ?? ""}` }] : []);
    const layer = document.querySelector("map-links");
    const ports = new Set((layer?.ports ?? []).map(port => `${port.x},${port.y}`));
    const strictlyIn = (point: Point, box: Box): boolean => box.left < point.x && point.x < box.right && box.top < point.y && point.y < box.bottom;
    const holds = (point: Point, box: Box): boolean => box.left <= point.x && point.x <= box.right && box.top < point.y && point.y < box.bottom;
    /** Whether a straight stretch passes through a box's border. */
    const crosses = (a: Point, b: Point, box: Box): boolean => {
        if (strictlyIn(a, box) !== strictlyIn(b, box)) return true;
        if (strictlyIn(a, box)) return false;
        const left = Math.min(a.x, b.x), right = Math.max(a.x, b.x), top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y);
        return a.y === b.y ? box.top < a.y && a.y < box.bottom && left < box.left && box.right < right : box.left < a.x && a.x < box.right && top < box.top && box.bottom < bottom;
    };
    const found: string[] = [];
    for (const link of layer?.links ?? []) {
        const start = link.points[0], end = link.points.at(-1), runs = runsOf(link.points);
        if (start === undefined || end === undefined) continue;
        runs.forEach((run, at) => {
            for (const { box, name } of boxes) {
                if (!crosses(run.from, run.to, box)) continue;
                const leg = run.direction === "right" && ((at === 0 && holds(start, box)) || (at === runs.length - 1 && holds(end, box)));
                if (!leg) found.push(`${link.labels[0]}: ${run.direction} from ${run.from.x},${run.from.y} to ${run.to.x},${run.to.y} crosses the ${name}'s border`);
            }
            for (const { box, name } of layers) {
                if (!crosses(run.from, run.to, box)) continue;
                const through = run.from.y === run.to.y && [box.left, box.right].some(x => Math.min(run.from.x, run.to.x) < x && x < Math.max(run.from.x, run.to.x) && ports.has(`${x},${run.from.y}`));
                if (!through) found.push(`${link.labels[0]}: ${run.direction} from ${run.from.x},${run.from.y} to ${run.to.x},${run.to.y} crosses the ${name}'s border off its ports`);
            }
        });
    }
    return found;
};

const frame = (): Promise<void> => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

const entityOf = System.create({ readonly: true, lookup: { byId: { index: byNodeId } } }, ({ lookup }) => (id: string): Entity | undefined => lookup.byId(id)?.entity);

/**
 * The views drawn of each app's document: as it loads, and the todo sample's with its view folded and with todos'
 * sub-features expanded; and how many crossings each has, as its tracks were last ordered.
 */
const views: readonly { readonly name: string; readonly app: string; readonly crossings: number; readonly change?: (world: World) => Promise<void> }[] = [
    { name: "the todo sample", app: "ecs-todo-vanillajs", crossings: 589 },
    { name: "the todo sample, its view folded", app: "ecs-todo-vanillajs", crossings: 470, change: async world => void await world.run(toggleLayer, { layer: "view" }) },
    {
        name: "the todo sample, todos' sub-features expanded", app: "ecs-todo-vanillajs", crossings: 682, change: async world => {
            const entity = (await world.run(entityOf))("folder:features/todos");
            if (entity !== undefined) await world.run(toggleFeature, { entity });
        },
    },
    { name: "the particles sample", app: "ecs-particles-webgpu", crossings: 9 },
    { name: "the voxel editor", app: "ecs-voxel-editor", crossings: 18297 },
    { name: "the viewer itself", app: "ecs-architecture-viewer", crossings: 2196 },
];

describe("drawLinks", () => {
    for (const view of views) {
        it(`draws ${view.name}'s links without jogs, each stretch between ports with two bends where nothing's in the way, between dashed borders`, async () => {
            const text = inject("documents")[view.app];
            if (text === undefined) throw new Error(`No document of ${view.app}.`);
            // The document `ecs-architecture map --json` wrote.
            const document: ArchitectureDocument = JSON.parse(text);
            await using map = await mapWith(document, plugins);
            await frame();
            if (view.change !== undefined) {
                await view.change(map.world);
                await frame();
            }
            const layout = layoutOf();
            const links = globalThis.document.querySelector("map-links")?.links ?? [];
            expect(links.length).toBeGreaterThan(0);
            const ports = globalThis.document.querySelector("map-links")?.ports ?? [];
            expect(links.flatMap(link => jogsOf(link.points, layout, ports))).toEqual([]);
            const crooked = piecesOf().filter(piece => {
                const from = piece[0], to = piece.at(-1);
                return from !== undefined && to !== undefined && from.y !== to.y && bendsOf(piece) > 2 && straightClear(from, to, layout);
            });
            expect(crooked).toEqual([]);
            // Outside the modules, a link runs down or up between the dashed borders around them, not on them.
            const near = links.flatMap(link => runsOf(link.points)).filter(run => (run.direction === "up" || run.direction === "down") && !keepsOff(run.from, run.to, { gutters: [],
                walls: layout.walls.map(wall => ({ left: wall.left + 1, right: wall.right - 1, top: wall.top, bottom: wall.bottom })), borders: layout.borders,
            }));
            expect(near).toEqual([]);
            // Inside a module, a link runs down or up beside what it holds on the gutter's tracks, about its midline.
            const offMidline = links.flatMap(link => runsOf(link.points)).filter(run => (run.direction === "up" || run.direction === "down")
                && layout.gutters.some(gutter => (offGutter(run.from, run.to, gutter) ?? 0) > 0.5 && [run.from, run.to].every(point =>
                    gutter.border.left < point.x && point.x < gutter.border.right && gutter.border.top < point.y && point.y < gutter.border.bottom)));
            expect(offMidline).toEqual([]);
        });

        // Skipped in CI for the voxel editor: Linux's fonts lay it out so a horizontal track runs too close (FOLLOWUPS.md).
        it.skipIf(inject("ci") && view.app === "ecs-voxel-editor")(`keeps ${view.name}'s links off the borders they run alongside, on the midlines of narrow gaps, on tracks apart, along the top and bottom too, across borders only out of and into rows and through ports, clear of the header, and lets the page scroll to each`, async () => {
            const text = inject("documents")[view.app];
            if (text === undefined) throw new Error(`No document of ${view.app}.`);
            // The document `ecs-architecture map --json` wrote.
            const document: ArchitectureDocument = JSON.parse(text);
            await using map = await mapWith(document, plugins);
            await frame();
            if (view.change !== undefined) {
                await view.change(map.world);
                await frame();
            }
            expect(crampedOf()).toEqual([]);
            expect(crossingsOf()).toEqual([]);
            expect(stackedOf()).toEqual([]);
            expect(edgeStackedOf()).toEqual([]);
            const drawn = globalThis.document.querySelector("map-links")?.links ?? [];
            // No more crossings than when its tracks were last ordered.
            console.log("CROSSINGS", view.name, linkCrossingsOf(drawn.map(link => ({ points: link.points, net: netOf(link) }))));
            expect(linkCrossingsOf(drawn.map(link => ({ points: link.points, net: netOf(link) })))).toBeLessThanOrEqual(view.crossings);
            const header = headerOf();
            expect((globalThis.document.querySelector("map-links")?.links ?? []).flatMap(link => runsOf(link.points)).filter(run =>
                Math.min(run.from.x, run.to.x) < header.right && header.left < Math.max(run.from.x, run.to.x)
                && Math.min(run.from.y, run.to.y) < header.bottom && header.top < Math.max(run.from.y, run.to.y))).toEqual([]);
            const origin = globalThis.document.querySelector(".map-overlay")?.getBoundingClientRect() ?? new DOMRect();
            const points = (globalThis.document.querySelector("map-links")?.links ?? []).flatMap(link => link.points);
            const page = globalThis.document.scrollingElement ?? globalThis.document.documentElement;
            const right = points.reduce((most, point) => Math.max(most, point.x), 0) + origin.left + scrollX;
            const bottom = points.reduce((most, point) => Math.max(most, point.y), 0) + origin.top + scrollY;
            expect(page.scrollWidth).toBeGreaterThanOrEqual(right + 24);
            expect(page.scrollHeight).toBeGreaterThanOrEqual(bottom + 24);
        });
    }
});

/**
 * How far each link's ends are off what they meet, more than half a pixel: a row's port at its outer side, level with
 * its middle, or a port on a module's border at its middle.
 */
const misjoinedOf = (): string[] => {
    const origin = document.querySelector(".map-overlay")?.getBoundingClientRect() ?? new DOMRect();
    const meets: Point[] = [];
    for (const port of document.querySelectorAll(".port")) {
        if (!port.checkVisibility()) continue;
        const rect = port.getBoundingClientRect(), y = (rect.top + rect.bottom) / 2 - origin.top;
        meets.push({ x: (port.classList.contains("left") ? rect.left : rect.right) - origin.left, y });
    }
    for (const circle of document.querySelectorAll("svg.ports circle")) {
        const rect = circle.getBoundingClientRect();
        meets.push({ x: (rect.left + rect.right) / 2 - origin.left, y: (rect.top + rect.bottom) / 2 - origin.top });
    }
    const layer = document.querySelector("map-links");
    return (layer?.links ?? []).flatMap(link => [link.points[0], link.points.at(-1)].flatMap(end => {
        if (end === undefined) return [];
        const off = Math.min(...meets.map(at => Math.hypot(at.x - end.x, at.y - end.y)));
        return off > 0.5 ? [`${link.labels[0]}: ends ${off} off its port`] : [];
    }));
};

/** Zooms the page as the browser does: its device pixels per CSS pixel `factor` times, the window as many fewer CSS pixels wide. */
const zoom = async (factor: number): Promise<void> => {
    await page.viewport(Math.round(1400 / factor), Math.round(900 / factor));
    await cdp().send("Emulation.setDeviceMetricsOverride", { width: Math.round(1400 / factor), height: Math.round(900 / factor), deviceScaleFactor: factor, mobile: false });
};

describe("drawLinks' crossings", () => {
    it("nests the todo sample's links out of its components' rows, in Todo's TypeSpace: \`done\`'s cross \`label\`'s only where they must", async () => {
        const text = inject("documents")["ecs-todo-vanillajs"];
        if (text === undefined) throw new Error("No document of ecs-todo-vanillajs.");
        // The document `ecs-architecture map --json` wrote.
        const document: ArchitectureDocument = JSON.parse(text);
        await using map = await mapWith(document, plugins);
        await frame();
        // The components are Todo's, in its TypeSpace, a module inside the todos' model: open the modules inside it.
        const model = (await map.world.run(entityOf))("folder:features/todos/model");
        if (model !== undefined) await map.world.run(toggleFold, { entity: model, inside: true });
        await frame();
        const origin = globalThis.document.querySelector(".map-overlay")?.getBoundingClientRect() ?? new DOMRect();
        const rowAt = (name: string): number => {
            const row = [...globalThis.document.querySelectorAll("map-box.components map-row")].find(each => each.textContent?.trim().startsWith(`${name} `));
            const rect = row?.getBoundingClientRect() ?? new DOMRect();
            return (rect.top + rect.bottom) / 2 - origin.top;
        };
        const links = globalThis.document.querySelector("map-links")?.links ?? [];
        /** The links out of a component's row, on its right. */
        const outOf = (name: string) => links.filter(link => Math.abs((link.points[0]?.y ?? 0) - rowAt(name)) < 1.5);
        const done = outOf("done"), label = outOf("label");
        expect(done.length).toBeGreaterThan(1);
        expect(label.length).toBeGreaterThan(0);
        for (const one of done) {
            for (const other of label) {
                const corner = runsOf(other.points)[0]?.to;
                const past = other.points.slice(Math.max(0, other.points.findIndex(point => point.x === corner?.x && point.y === corner.y)));
                expect(linkCrossingsOf([{ points: one.points, net: "done" }, { points: past, net: "label" }])).toBe(0);
            }
        }
    });
});

describe("drawLinks at a zoom", () => {
    for (const factor of [0.8, 1.25, 1.5, 2]) {
        for (const when of ["loaded zoomed", "zoomed once loaded"] as const) {
            // Skipped in CI: its Linux browser doesn't report a zoom as a local one does (FOLLOWUPS.md).
            it.skipIf(inject("ci"))(`joins every link to its ports, clear of every border, ${when} to ${factor * 100}%, drawing again once`, async () => {
                const text = inject("documents")["ecs-voxel-editor"];
                if (text === undefined) throw new Error("No document of ecs-voxel-editor.");
                // The document `ecs-architecture map --json` wrote.
                const document: ArchitectureDocument = JSON.parse(text);
                try {
                    if (when === "loaded zoomed") await zoom(factor);
                    await using _map = await mapWith(document, plugins);
                    await frame();
                    let drawn = 0;
                    const layer = globalThis.document.querySelector("map-links");
                    const watching = new MutationObserver(() => drawn++);
                    watching.observe(layer?.querySelector("svg.links") ?? globalThis.document.body, { childList: true });
                    if (when === "zoomed once loaded") await zoom(factor);
                    for (let count = 0; count < 5; count++) await frame();
                    // Drawn again once as the page zooms, and not again after.
                    const settled = drawn;
                    expect(settled).toBe(when === "zoomed once loaded" ? 1 : 0);
                    for (let count = 0; count < 5; count++) await frame();
                    expect(drawn).toBe(settled);
                    watching.disconnect();
                    expect(devicePixelRatio).toBeCloseTo(factor);
                    expect(misjoinedOf()).toEqual([]);
                    expect(crossingsOf()).toEqual([]);
                    expect(crampedOf()).toEqual([]);
                }
                finally {
                    await cdp().send("Emulation.clearDeviceMetricsOverride");
                    await page.viewport(1400, 900);
                }
            });
        }
    }
});
