// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type Entity, Query, System } from "@adobe/ecs";
import { byNodeId, node } from "../../../../model/index.js";
import { MapBox, MapFolder, MapRow } from "../../../map/elements/index.js";
import { indexedBy, shownPlaces } from "../../../map/model/index.js";
import { layout, places, surface } from "../../../map/view/index.js";
import { linkLayer } from "./resource.link-layer.js";
import { clearancesOf } from "./system.draw-links/function.clearances-of.js";
import { createRouter } from "./system.draw-links/function.create-router.js";
import { exitOf } from "./system.draw-links/function.exit-of.js";
import { lanesOf } from "./system.draw-links/function.lanes-of.js";
import { shownOf } from "./system.draw-links/function.shown-of.js";
import type { Box } from "./system.draw-links/type.box.js";
import { segmentsOf } from "./system.draw-links/function.segments-of.js";
import type { LayoutBox } from "./system.draw-links/type.layout-box.js";
import type { LayoutEnd } from "./system.draw-links/type.layout-end.js";
import type { Point } from "./system.draw-links/type.point.js";
import type { Router } from "./system.draw-links/type.router.js";
import type { Wall } from "./system.draw-links/type.wall.js";
import { wallOf } from "./system.draw-links/function.wall-of.js";
import { trackPitch } from "./system.draw-links/constant.track-pitch.js";
import { facesOf } from "./system.draw-links/function.faces-of.js";
import { netOf } from "./system.draw-links/function.net-of.js";
import { runsOf } from "./system.draw-links/function.runs-of.js";
import { trackRuns } from "./system.draw-links/function.track-runs.js";
import type { Corridor } from "./system.draw-links/type.corridor.js";
import type { Face } from "./system.draw-links/type.face.js";

/**
 * Draws the links between the map's places, at 90 degrees around its boxes, as it's drawn and as its layout changes:
 * from the read port of what each system reads to its own, and from its write port to the write port of what it
 * writes, adds, removes and deletes; from the read port of what each index is keyed by and matches to its own, and from
 * its own to each system looking it up, or watching it, running as its entries change; and from each element's event of a listener's name to the listener, and from the listener
 * to each system it runs. Each leaves its source's right side and enters its target's left. A link crossing the border
 * of a layer holding an end passes through a port on it, `segmentsOf` placing them; walled in by the layers, it's
 * routed inside them and between them. An end folded away joins the heading of the folder hiding it, or its layer's
 * one port; an end hidden in a collapsed sub-feature joins the layer showing it, and a link within that layer isn't
 * drawn. Links sharing both ends are drawn as one, in each one's groups. A link from a system outside a component's
 * module that its `public` trait doesn't allow is a violation. Links sharing a corridor run on parallel tracks,
 * `trackLinks`, and gaps too narrow to hold them are widened, the links routed again on the wider layout.
 */
export const drawLinks: System = System.create({
    readonly: true,
    resources: { changed: [places, layout, linkLayer], is: [surface, linkLayer, places] },
    lookup: { byId: { index: byNodeId }, nodes: { query: Query.create({ with: [node] }) } },
}, ({ resources, lookup }) => {
    const map = resources[surface], layer = resources[linkLayer], placed = resources[places], shown = resources[shownPlaces];
    /** Routes every link on the map as it's now laid out. */
    const routeLinks = () => {
        const origin = map.overlay.getBoundingClientRect();
        const boxOf = (element: Element): Box => {
            const rect = element.getBoundingClientRect();
            return { left: rect.left - origin.left, right: rect.right - origin.left, top: rect.top - origin.top, bottom: rect.bottom - origin.top };
        };
        const rowOf = (entity: Entity | undefined): MapRow | null => {
            for (const element of entity === undefined ? [] : placed.get(entity) ?? []) if (element instanceof MapRow) return element;
            return null;
        };
        const entityOf = (id: string): Entity | undefined => lookup.byId(id)?.entity;
        /** Where a node's link ends: its row, or, where it's hidden in a collapsed sub-feature, the layer showing it. */
        const targetOf = (entity: Entity | undefined): Target | null => {
            if (entity === undefined) return null;
            const at = shown.get(entity), row = rowOf(entity);
            if (row !== null) return { element: row, place: entity, box: at?.box ?? entity, hidden: false };
            if (at === undefined || at.place === entity) return null;
            const folder = (placed.get(at.place) ?? []).find(element => element instanceof MapFolder);
            return folder instanceof MapFolder ? { element: folder, place: at.place, box: at.box, hidden: true } : null;
        };
        const obstacles: Box[] = [], walls = new Map<string, Wall>(), borders: Box[] = [], owners = new Map<Box | Wall, Element>();
        /** A box's outline, as `element` shows it. */
        const ownedBy = <Outline extends Box | Wall>(outline: Outline, element: Element): Outline => {
            owners.set(outline, element);
            return outline;
        };
        /** A module's wall: its border, what its body shows, and its heading's bottom. */
        const moduleWall = (folder: MapFolder): Wall => {
            const shown = folder.open ? [...folder.body.children].filter(visible).map(boxOf) : [];
            const content = shown.length === 0 ? null : {
                left: Math.min(...shown.map(box => box.left)), right: Math.max(...shown.map(box => box.right)),
                top: Math.min(...shown.map(box => box.top)), bottom: Math.max(...shown.map(box => box.bottom)),
            };
            return wallOf(boxOf(folder.firstElementChild ?? folder), content, boxOf(folder.summary).bottom);
        };
        // Every box, which a link crosses only on its way straight out of or into a row it holds.
        for (const box of map.content.querySelectorAll("map-box")) if (box instanceof MapBox && visible(box)) obstacles.push(ownedBy(boxOf(box), box));
        obstacles.push(ownedBy(restingOf(map.header, boxOf), map.header));
        for (const folder of map.content.querySelectorAll("map-folder")) {
            if (!(folder instanceof MapFolder) || !visible(folder.summary)) continue;
            obstacles.push(ownedBy(boxOf(folder.summary), folder.summary));
            if (folder.variant !== "module") {
                // A group's dashed border, which links cross but don't run along.
                if (folder.open) borders.push(ownedBy(boxOf(folder.firstElementChild ?? folder), folder));
                continue;
            }
            // An outermost module is walled, open or folded: links run inside it or around it, `wallClearance` out. A folded one
            // inside another is in the way.
            if (folder.parentElement?.closest("details.module") === null) walls.set(`outermost ${walls.size}`, ownedBy(moduleWall(folder), folder));
            else if (!folder.open) obstacles.push(ownedBy(boxOf(folder), folder));
        }
        const boxes = new Map<string, LayoutBox>(), folders = new Map<string, MapFolder | null>();
        /** The folder of a box links' ends lie in, where it shows; its border and heading in `boxes`. */
        const boxFolderOf = (box: Entity): MapFolder | null => {
            const key = String(box), known = folders.get(key);
            if (known !== undefined) return known;
            const found = (placed.get(box) ?? []).find(element => element instanceof MapFolder);
            const folder = found instanceof MapFolder && visible(found.summary) ? found : null;
            folders.set(key, folder);
            if (folder !== null) boxes.set(key, { rect: boxOf(folder.firstElementChild ?? folder), heading: middleOf(boxOf(folder.summary)) });
            return folder;
        };
        const sideOf = (element: Element, side: "left" | "right"): Point => {
            const box = boxOf(element);
            return { x: side === "left" ? box.left : box.right, y: middleOf(box) };
        };
        /**
         * Where a link joins a target on a side: its row's port, or what shows the row folded away; bundled in its box where
         * its box is folded or what it is folded away inside it, or it's hidden in a collapsed sub-feature, the box's layer.
         */
        const endOf = (target: Target, side: "left" | "right"): LayoutEnd<PortStyle> => {
            const folder = boxFolderOf(target.box), box = folder === null ? null : String(target.box);
            const { element } = target;
            if (element instanceof MapFolder) return { point: sideOf(shownOf(element.summary), side), box, bundled: box !== null, lanes: [], style: { variant: "module", closed: false } };
            const shownRow = shownOf(element);
            const point = sideOf(shownRow === element ? element.portAt(side) : shownRow, side);
            const style: PortStyle = { variant: element.parentElement instanceof MapBox ? element.parentElement.variant : "module", closed: element[side] === "closed" };
            return { point, box, bundled: folder !== null && (!folder.open || !folder.contains(shownRow)), lanes: [], style };
        };
        const folderOf = (id: string | undefined): string => {
            for (let at = id; at !== undefined; at = lookup.byId(at)?.[node].parent) if (at.startsWith("folder:")) return at;
            return "folder:.";
        };
        /** What a link's tip calls a node: a listener by its plugin and event, an element's property by its tag. */
        const nameOf = (entity: Entity): string => {
            const facts = lookup.nodes(entity)?.[node];
            if (facts === undefined) return "";
            const parent = facts.parent === undefined ? undefined : lookup.byId(facts.parent)?.[node];
            if (facts.kind === "listener") {
                let plugin = parent;
                while (plugin !== undefined && plugin.kind !== "plugin") plugin = plugin.parent === undefined ? undefined : lookup.byId(plugin.parent)?.[node];
                return `${plugin?.name ?? parent?.name ?? ""} ${facts.name} listener`.trim();
            }
            if (facts.kind === "property" && parent !== undefined) return `${parent.tag === undefined ? parent.name : `<${parent.tag}>`}.${facts.name}`;
            return facts.name;
        };
        const links = new Map<string, {
            from: LayoutEnd<PortStyle>; to: LayoutEnd<PortStyle>; kind: MapLinks["links"][number]["kind"]; violation: boolean; groups: Set<string>; labels: Set<string>;
        }>();
        const join = (from: Target, to: Target, kind: MapLinks["links"][number]["kind"], violation: boolean, groups: readonly Entity[], label: string): void => {
            // Stubs of what's outside a folder shown alone link only to what's inside it.
            if (isStub(from.element) && isStub(to.element)) return;
            // A link within the layer showing what's hidden in it is the layer's own.
            if (from.box === to.box && (from.hidden || to.hidden)) return;
            const key = `${from.place}>${to.place}:${kind}`;
            const found = links.get(key);
            if (found !== undefined) {
                found.violation ||= violation;
                for (const each of groups) found.groups.add(String(each));
                found.labels.add(label);
                return;
            }
            links.set(key, { from: endOf(from, "right"), to: endOf(to, "left"), kind, violation, groups: new Set(groups.map(String)), labels: new Set([label]) });
        };
        for (const [entity] of shown) {
            const facts = lookup.nodes(entity)?.[node];
            const own = targetOf(entity);
            if (facts === undefined || own === null) continue;
            if (facts.kind === "system") {
                const module = folderOf(facts.id);
                for (const kind of ["read", "write", "add", "remove", "delete"] as const) {
                    for (const id of facts[`${kind}s`] ?? []) {
                        const target = entityOf(id), end = targetOf(target);
                        const used = target === undefined ? undefined : lookup.nodes(target)?.[node];
                        if (end === null || target === undefined || used === undefined) continue;
                        const owner = folderOf(used.parent), access = used.exported === false ? false : used.public ?? true;
                        const outside = owner !== module && !module.startsWith(`${owner}/`);
                        const allowed = access === true || (kind === "read" ? access === "read" : access === "write");
                        const label = `${nameOf(entity)} ${verbs[kind]} ${nameOf(target)}`;
                        if (kind === "read") join(end, own, kind, outside && !allowed, [entity, target], label);
                        else join(own, end, kind, outside && !allowed, [entity, target], label);
                    }
                }
                for (const lookup of facts.lookups ?? []) {
                    const target = entityOf(lookup.index), end = targetOf(target);
                    if (end === null || target === undefined) continue;
                    const label = lookup.changed ? `${nameOf(entity)} watches ${nameOf(target)} — runs when its entries change` : `${nameOf(entity)} reads ${nameOf(target)}`;
                    join(end, own, lookup.changed ? "watch" : "lookup", false, [entity, target], label);
                }
            }
            if (facts.kind === "index") {
                for (const id of indexedBy(facts)) {
                    const target = entityOf(id), end = targetOf(target);
                    if (end !== null && target !== undefined) join(end, own, "index", false, [entity, target], `${nameOf(entity)} indexes ${nameOf(target)}`);
                }
            }
            if (facts.kind === "listener") {
                for (const id of facts.events ?? []) {
                    const target = entityOf(id), end = targetOf(target);
                    if (end !== null && target !== undefined) join(end, own, "event", false, [entity, target], `${nameOf(target)} fires → ${nameOf(entity)}`);
                }
                for (const call of facts.calls ?? []) {
                    const target = entityOf(call.system), end = targetOf(target);
                    if (end !== null && target !== undefined) join(own, end, "runs", false, [entity, target], `${nameOf(entity)} calls ${nameOf(target)}`);
                }
            }
        }
        for (const [key] of boxes) {
            const folder = folders.get(key);
            if (folder?.open === true && folder.variant === "module") walls.set(key, ownedBy(moduleWall(folder), folder));
        }
        const clearances = clearancesOf(obstacles, [...walls.values()], borders);
        /** An end with the heights at which a link from it on a side reaches its box's border. */
        const lanedOf = (end: LayoutEnd<PortStyle>, side: "left" | "right"): LayoutEnd<PortStyle> => {
            const border = end.box === null || end.bundled ? undefined : boxes.get(end.box)?.rect;
            return border === undefined ? end : { ...end, lanes: lanesOf(obstacles, end.point, side, border, clearances) };
        };
        const drawn = [...links.values()].map(link => ({ ...link, from: lanedOf(link.from, "right"), to: lanedOf(link.to, "left") }));
        const leave = (point: Point): Point => ({ x: exitOf(obstacles, [...walls.values()], point, "right", clearances), y: point.y });
        const enter = (point: Point): Point => ({ x: exitOf(obstacles, [...walls.values()], point, "left", clearances), y: point.y });
        // Ports are placed on the ways a router through every height they may take finds; links are routed through them,
        // by another router where a port lies off its lines.
        const placing = createRouter(obstacles, [...walls.values()], clearances, drawn.flatMap(link => [link.from, link.to].flatMap(end => {
            const rect = end.box === null ? undefined : boxes.get(end.box);
            const heights = [end.point.y, ...end.lanes, ...rect === undefined ? [] : [rect.heading]];
            const xs = [end.point, ...rect === undefined ? [] : [{ x: rect.rect.left, y: 0 }, { x: rect.rect.right, y: 0 }]].flatMap(point => [leave(point).x, enter(point).x]);
            return xs.flatMap(x => heights.map(y => ({ x, y })));
        })));
        const through = (router: Router) => (from: Point, to: Point): readonly Point[] => [from, ...router.route(leave(from), enter(to)), to];
        const { ports, chains } = segmentsOf(boxes, through(placing), drawn);
        let more: Router | null = null;
        const route = (from: Point, to: Point): readonly Point[] => {
            if (placing.covers(leave(from)) && placing.covers(enter(to))) return through(placing)(from, to);
            more ??= createRouter(obstacles, [...walls.values()], clearances, chains.flatMap(chain => (chain ?? []).flatMap(segment => [leave(segment.from), enter(segment.to)])));
            return through(more)(from, to);
        };
        const kept = new Map<number, number>();
        const routed = drawn.flatMap((link, index) => {
            const chain = chains[index];
            if (chain === null || chain === undefined) return [];
            kept.set(index, kept.size);
            const points = chain.flatMap(segment => route(segment.from, segment.to));
            return [{ points, kind: link.kind, violation: link.violation, groups: [...link.groups], labels: [...link.labels] }];
        });
        const outlines: Outline[] = [
            ...obstacles.map((box): Outline => ({ box, kind: "box", element: owners.get(box) ?? null })),
            ...[...walls.values()].map((wall): Outline => ({ box: wall.border, kind: "wall", element: owners.get(wall) ?? null })),
            ...borders.map((box): Outline => ({ box, kind: "border", element: owners.get(box) ?? null })),
        ];
        return { routed, ports, kept, outlines };
    };
    // From the layout as drawn, gaps too narrow for their tracks are widened, and the links routed again on the wider
    // layout, until they hold them.
    unwiden(map.content);
    let routing = routeLinks(), tracked = trackLinks(routing.routed, routing.ports, routing.outlines);
    for (let pass = 1; pass < passes && widen(tracked.corridors, routing.outlines); pass++) {
        routing = routeLinks();
        tracked = trackLinks(routing.routed, routing.ports, routing.outlines);
    }
    const { ports, kept } = routing, routed = tracked.links;
    // The area drawn on reaches past every link, so the page scrolls to each.
    let width = map.content.scrollWidth, height = map.content.scrollHeight;
    for (const link of routed) {
        for (const point of link.points) {
            width = Math.max(width, point.x + scrollPadding);
            height = Math.max(height, point.y + scrollPadding);
        }
    }
    layer.width = Math.ceil(width);
    layer.height = Math.ceil(height);
    layer.links = routed;
    layer.ports = ports.map(port => ({
        x: port.x, y: port.y, side: port.side, variant: port.style?.variant ?? "module", closed: port.style?.closed ?? false,
        links: port.links.flatMap(index => kept.get(index) ?? []),
    }));
});

/** How many times, at most, links are routed in a drawing: once, and again after each widening of the gaps they share. */
const passes = 4;

/** Which runs are put on tracks, `vertical` or not: those down first, then those across, between them as moved. */
const axes = [true, false];

/**
 * Puts the runs of `links` sharing a corridor on parallel tracks, `trackRuns`, `trackPitch` apart, between the faces
 * of `outlines`: runs through `ports` stay. Gives the links as moved, and each corridor with how much wider its gap
 * must be to hold its tracks.
 */
const trackLinks = <Link extends { readonly points: readonly Point[]; readonly kind: string }>(
    links: readonly Link[], ports: readonly Point[], outlines: readonly Outline[],
): { readonly links: Link[]; readonly corridors: readonly { readonly corridor: Corridor; readonly widening: number }[] } => {
    const faces = facesOf(outlines), fixed = new Set(ports.map(port => `${port.x},${port.y}`));
    let moved = [...links];
    const corridors: { readonly corridor: Corridor; readonly widening: number }[] = [];
    for (const vertical of axes) {
        const runs = moved.flatMap((link, index) => runsOf(link.points, vertical, index, netOf(link), fixed));
        const tracked = trackRuns(runs, faces, trackPitch);
        corridors.push(...tracked.corridors);
        const points = moved.map(link => [...link.points]);
        runs.forEach((run, index) => {
            const across = tracked.positions[index] ?? run.at, own = points[run.link];
            if (own === undefined || across === run.at) return;
            const low = Math.min(run.at, across), high = Math.max(run.at, across);
            const move = (at: number): void => {
                const point = own[at];
                if (point !== undefined) own[at] = vertical ? { x: across, y: point.y } : { x: point.x, y: across };
            };
            for (let at = run.start; at <= run.end; at++) move(at);
            // The joining runs' points it passes over go with it, so they go on only the way they did.
            const level = (at: number, from: number): boolean => {
                const point = own[at], start = own[from];
                if (point === undefined || start === undefined) return false;
                const along = vertical ? point.y === start.y : point.x === start.x, side = vertical ? point.x : point.y;
                return along && low <= side && side <= high;
            };
            for (let at = run.start - 1; level(at, run.start); at--) move(at);
            for (let at = run.end + 1; level(at, run.end); at++) move(at);
        });
        moved = moved.map((link, index) => ({ ...link, points: points[index] ?? link.points }));
    }
    return { links: moved, corridors };
};

/** The custom properties widening a gap: a folder's padding inside its left or right border, a folder's margin before or after it. */
const widenings = ["--widen-left", "--widen-right", "--widen-before", "--widen-after"] as const;

/**
 * Widens each gap down too narrow for its corridor's tracks by as much as they need, in whole pixels: inside a folder
 * whose border bounds it, else after or before the folder in its row of folders bounding it. Says whether any widened.
 */
const widen = (corridors: readonly { readonly corridor: Corridor; readonly widening: number }[], outlines: readonly Outline[]): boolean => {
    let widened = false;
    for (const { corridor: { vertical, before, after }, widening } of corridors) {
        if (!vertical || before === null || after === null || widening <= 0) continue;
        const target = wideningTargetOf(before, after, outlines);
        if (target === null) continue;
        const current = parseFloat(target.element.style.getPropertyValue(target.property)) || 0;
        target.element.style.setProperty(target.property, `${Math.ceil(current + widening - 0.01)}px`);
        widened = true;
    }
    return widened;
};

/** Takes back every widening of the gaps in `content`. */
const unwiden = (content: HTMLElement): void => {
    for (const element of content.querySelectorAll<HTMLElement>("[style*='--widen']")) for (const property of widenings) element.style.removeProperty(property);
};

/** What widens the gap between two faces, and how: the folder inside whose border it is, else the folder in a row before or after it. */
const wideningTargetOf = (before: Face, after: Face, outlines: readonly Outline[]): { readonly element: HTMLElement; readonly property: string } | null => {
    const first = outlines[before.owner]?.element ?? null, second = outlines[after.owner]?.element ?? null;
    const bordered = (element: Element | null): HTMLElement | null => element instanceof MapFolder && element.firstElementChild instanceof HTMLElement ? element.firstElementChild : null;
    const inside = before.inner ? bordered(first) : null;
    if (inside !== null) return { element: inside, property: "--widen-left" };
    const insideAfter = after.inner ? bordered(second) : null;
    if (insideAfter !== null) return { element: insideAfter, property: "--widen-right" };
    const inRow = (from: Element | null, other: Element | null): HTMLElement | null => {
        for (let at = from; at !== null; at = at.parentElement) {
            if (at instanceof HTMLElement && at.parentElement?.classList.contains("folders") === true && (other === null || !at.contains(other))) return at;
        }
        return null;
    };
    const afterFirst = inRow(first, second);
    if (afterFirst !== null) return { element: afterFirst, property: "--widen-after" };
    const beforeSecond = inRow(second, first);
    return beforeSecond === null ? null : { element: beforeSecond, property: "--widen-before" };
};

/** A box's outline links run alongside, what it is, and the element showing it. */
type Outline = { readonly box: Box; readonly kind: "box" | "wall" | "border"; readonly element: Element | null };

/** How far past the farthest link the area drawn on reaches. */
const scrollPadding = 24;

/** What a system does to what it uses, in a link's tip. */
const verbs = { read: "reads", write: "writes", add: "adds", remove: "removes", delete: "deletes" } as const;

/**
 * Where the map's docked header rests, before the page scrolls: links go around it, so none runs under it.
 */
const restingOf = (header: HTMLElement, boxOf: (element: Element) => Box): Box => {
    const box = boxOf(header), shift = header.getBoundingClientRect().top - (header.parentElement?.getBoundingClientRect().top ?? 0) - parseFloat(getComputedStyle(header).marginTop);
    return { ...box, top: box.top - shift, bottom: box.bottom - shift };
};

/** Whether a row is a stub of what's outside a folder shown alone. */
const isStub = (row: MapRow | MapFolder): boolean => row instanceof MapRow && row.parentElement instanceof MapBox && row.parentElement.variant === "outside";

/** Whether an element shows. */
const visible = (element: Element): boolean => element.checkVisibility();

/** The height of a box's middle. */
const middleOf = (box: Box): number => (box.top + box.bottom) / 2;

/** How a port is styled: as the box of the row it serves, or a module's, and faint where closed. */
type PortStyle = { readonly variant: MapLinks["ports"][number]["variant"]; readonly closed: boolean };

/** Where a link ends: the element it ends on, the node shown there, the layer holding it, and whether its node is hidden there. */
type Target = { readonly element: MapRow | MapFolder; readonly place: Entity; readonly box: Entity; readonly hidden: boolean };

type MapLinks = import("../../elements/index.js").MapLinks;
