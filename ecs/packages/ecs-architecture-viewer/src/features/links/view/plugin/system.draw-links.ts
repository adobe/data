// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type Entity, System } from "@adobe/ecs";
import { byNodeId, node, pluginLabel } from "../../../../model/index.js";
import { MapBox, MapFolder, MapRow } from "../../../map/elements/index.js";
import { indexedBy, shownPlaces } from "../../../map/model/index.js";
import { layout, places, surface } from "../../../map/view/index.js";
import { linkLayer } from "./resource.link-layer.js";
import { clearancesOf } from "./system.draw-links/function.clearances-of.js";
import { createRouter } from "./system.draw-links/function.create-router.js";
import { exitOf } from "./system.draw-links/function.exit-of.js";
import { lanesOf } from "./system.draw-links/function.lanes-of.js";
import { shownOf } from "./system.draw-links/function.shown-of.js";
import type { BoundaryPort as BoundaryPortOf } from "./system.draw-links/type.boundary-port.js";
import type { Box } from "./system.draw-links/type.box.js";
import { segmentsOf } from "./system.draw-links/function.segments-of.js";
import type { LayoutBox } from "./system.draw-links/type.layout-box.js";
import type { LayoutEnd } from "./system.draw-links/type.layout-end.js";
import type { Point } from "./system.draw-links/type.point.js";
import type { Router } from "./system.draw-links/type.router.js";
import type { Wall } from "./system.draw-links/type.wall.js";
import { wallOf } from "./system.draw-links/function.wall-of.js";
import { trackLinks } from "./system.draw-links/function.track-links.js";
import { unwiden } from "./system.draw-links/function.unwiden.js";
import { widen } from "./system.draw-links/function.widen.js";
import type { Outline } from "./system.draw-links/type.outline.js";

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
    lookup: { byId: { index: byNodeId }, nodes: { with: [node] } },
}, ({ resources, lookup }) => {
    const map = resources[surface], layer = resources[linkLayer], placed = resources[places], shown = resources[shownPlaces];
    /** Routes every link on the map as it's now laid out. */
    const routeLinks = () => {
        const measuring = performance.now();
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
            // A folder inside a module, the modules it holds or one of them, is in the way where it's folded: links cross its
            // border only into or out of its heading, which shows what it hides.
            if ((folder.parentElement?.closest("details.module") ?? null) !== null) {
                if (!folder.open) obstacles.push(ownedBy(boxOf(folder.firstElementChild ?? folder), folder));
                continue;
            }
            if (folder.variant !== "module") {
                // A group's dashed border, which links cross but don't run along.
                if (folder.open) borders.push(ownedBy(boxOf(folder.firstElementChild ?? folder), folder));
                continue;
            }
            // An outermost module is walled, open or folded: links run inside it or around it, `wallClearance` out.
            walls.set(`outermost ${walls.size}`, ownedBy(moduleWall(folder), folder));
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
            // A row folded away under a folder's heading inside its box joins the folder's border, level with its heading.
            const folded = shownRow === element || shownRow instanceof MapRow ? null : shownRow.parentElement;
            const point = folded === null || folded === undefined ? sideOf(shownRow === element ? element.portAt(side) : shownRow, side)
                : { x: side === "left" ? boxOf(folded).left : boxOf(folded).right, y: middleOf(boxOf(shownRow)) };
            if (folded !== null && folded !== undefined) headed.add(`${side} ${point.x},${point.y}`);
            const style: PortStyle = { variant: element.parentElement instanceof MapBox ? element.parentElement.variant : "module", closed: element[side] === "closed" };
            return { point, box, bundled: folder !== null && (!folder.open || !folder.contains(shownRow)), lanes: [], style };
        };
        const folderOf = (id: string | undefined): string => {
            for (let at = id; at !== undefined; at = lookup.byId(at)?.[node].parent) if (at.startsWith("folder:")) return at;
            return "folder:.";
        };
        /** What a link's tip calls a node: a listener by its plugin's feature and layer and its event, an element's property by its tag. */
        const nameOf = (entity: Entity): string => {
            const facts = lookup.nodes(entity)?.[node];
            if (facts === undefined) return "";
            const parent = facts.parent === undefined ? undefined : lookup.byId(facts.parent)?.[node];
            if (facts.kind === "listener") {
                let plugin = parent;
                while (plugin !== undefined && plugin.kind !== "plugin") plugin = plugin.parent === undefined ? undefined : lookup.byId(plugin.parent)?.[node];
                return `${plugin === undefined ? parent?.name ?? "" : pluginLabel(plugin)} ${facts.name} listener`.trim();
            }
            if (facts.kind === "property" && parent !== undefined) return `${parent.tag === undefined ? parent.name : `<${parent.tag}>`}.${facts.name}`;
            return facts.name;
        };
        /** The points, by side, where links join a folder's heading a row is folded under. */
        const headed = new Set<string>();
        const links = new Map<string, {
            from: LayoutEnd<PortStyle>; to: LayoutEnd<PortStyle>; kind: MapLinks["links"][number]["kind"]; violation: boolean; groups: Set<string>; labels: Set<string>;
        }>();
        const join = (from: Target, to: Target, kind: MapLinks["links"][number]["kind"], violation: boolean, groups: readonly Entity[], label: string): void => {
            // Stubs of what's outside a folder shown alone link only to what's inside it.
            if (isStub(from.element) && isStub(to.element)) return;
            // A link within the layer showing what's hidden in it is the layer's own, and one between rows a fold hides
            // both of, such as a module folded inside its layer, the fold's own.
            if (from.box === to.box && (from.hidden || to.hidden)) return;
            if (foldedTogether(from.element, to.element)) return;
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
        const laying = mark("links: measure", measuring);
        const clearances = clearancesOf(obstacles, [...walls.values()], borders);
        /** An end with the heights at which a link from it on a side reaches its box's border. */
        const lanedOf = (end: LayoutEnd<PortStyle>, side: "left" | "right"): LayoutEnd<PortStyle> => {
            const border = end.box === null || end.bundled ? undefined : boxes.get(end.box)?.rect;
            return border === undefined ? end : { ...end, lanes: lanesOf(obstacles, end.point, side, border, clearances) };
        };
        const drawn = [...links.values()].map(link => ({ ...link, from: lanedOf(link.from, "right"), to: lanedOf(link.to, "left") }));
        // Where a link turns out of each point, found once however many links and heights ask.
        const walled = [...walls.values()], exits = new Map<string, number>();
        const exit = (point: Point, side: "left" | "right"): number => {
            const key = `${side} ${point.x},${point.y}`, known = exits.get(key);
            if (known !== undefined) return known;
            const x = exitOf(obstacles, walled, point, side, clearances);
            exits.set(key, x);
            return x;
        };
        const leave = (point: Point): Point => ({ x: exit(point, "right"), y: point.y });
        const enter = (point: Point): Point => ({ x: exit(point, "left"), y: point.y });
        // Ports are placed on the ways a router through every height they may take finds; links are routed through them,
        // by another router where a port lies off its lines.
        const gridding = mark("links: lanes", laying);
        const placing = createRouter(obstacles, [...walls.values()], clearances, drawn.flatMap(link => [link.from, link.to].flatMap(end => {
            const rect = end.box === null ? undefined : boxes.get(end.box);
            const heights = [end.point.y, ...end.lanes, ...rect === undefined ? [] : [rect.heading]];
            const xs = [end.point, ...rect === undefined ? [] : [{ x: rect.rect.left, y: 0 }, { x: rect.rect.right, y: 0 }]].flatMap(point => [leave(point).x, enter(point).x]);
            return xs.flatMap(x => heights.map(y => ({ x, y })));
        })));
        const through = (router: Router) => (from: Point, to: Point): readonly Point[] => [from, ...router.route(leave(from), enter(to)), to];
        const porting = mark("links: grid", gridding);
        const { ports, chains } = segmentsOf(boxes, through(placing), drawn);
        const routing = mark("links: ports", porting);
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
        mark("links: route", routing);
        const outlines: Outline[] = [
            ...obstacles.map((box): Outline => ({ box, kind: "box", element: owners.get(box) ?? null })),
            ...[...walls.values()].map((wall): Outline => ({ box: wall.border, kind: "wall", element: owners.get(wall) ?? null })),
            ...borders.map((box): Outline => ({ box, kind: "border", element: owners.get(box) ?? null })),
        ];
        // A heading a row is folded under has a port where its links join it, as a box's border has.
        const headings = new Map<string, BoundaryPort>();
        drawn.forEach((link, index) => {
            for (const [end, side] of [[link.from, "right"], [link.to, "left"]] as const) {
                const key = `${side} ${end.point.x},${end.point.y}`;
                if (end.bundled || !headed.has(key)) continue;
                const port = headings.get(key) ?? { box: "", side, x: end.point.x, y: end.point.y, style: { variant: "module", closed: false }, links: [] };
                headings.set(key, { ...port, links: [...port.links, index] });
            }
        });
        return { routed, ports, kept, outlines, headings: [...headings.values()] };
    };
    // From the layout as drawn, gaps too narrow for their tracks are widened, and the links routed again on the wider
    // layout, until they hold them.
    unwiden(map);
    const tracking = () => {
        const begun = performance.now(), found = trackLinks(routing.routed, routing.ports, routing.outlines, false);
        mark("links: tracks", begun);
        return found;
    };
    let routing = routeLinks(), tracked = tracking();
    for (let pass = 1; pass < passes; pass++) {
        const widening = performance.now(), widened = widen(tracked.corridors, routing.outlines);
        mark("links: widen", widening);
        if (!widened) break;
        routing = routeLinks();
        tracked = tracking();
    }
    // On the layout that holds every corridor's tracks, the tracks are rearranged to cross less.
    const untangling = performance.now();
    tracked = trackLinks(routing.routed, routing.ports, routing.outlines, true);
    mark("links: uncross", untangling);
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
    layer.ports = [...ports, ...routing.headings].map(port => ({
        x: port.x, y: port.y, side: port.side, variant: port.style?.variant ?? "module", closed: port.style?.closed ?? false,
        links: port.links.flatMap(index => kept.get(index) ?? []),
    }));
});

/**
 * Measures a phase of drawing the links from `start`, as the browser's performance timeline shows it, and gives when it
 * ended, the next phase's start.
 */
const mark = (name: string, start: number): number => {
    const end = performance.now();
    performance.measure(name, { start, end });
    return end;
};

/** How many times, at most, links are routed in a drawing: once, and again after each widening of the gaps they share. */
const passes = 4;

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

/** Whether both ends are rows a fold hides, shown by the same folded heading. */
const foldedTogether = (from: MapRow | MapFolder, to: MapRow | MapFolder): boolean => {
    if (!(from instanceof MapRow) || !(to instanceof MapRow)) return false;
    const shown = shownOf(from);
    return shown !== from && shown === shownOf(to);
};

/** Whether a row is a stub of what's outside a folder shown alone. */
const isStub = (row: MapRow | MapFolder): boolean => row instanceof MapRow && row.parentElement instanceof MapBox && row.parentElement.variant === "outside";

/** Whether an element shows. */
const visible = (element: Element): boolean => element.checkVisibility();

/** The height of a box's middle. */
const middleOf = (box: Box): number => (box.top + box.bottom) / 2;

/** A port on a box's border or a folded heading, as drawn. */
type BoundaryPort = BoundaryPortOf<PortStyle>;

/** How a port is styled: as the box of the row it serves, or a module's, and faint where closed. */
type PortStyle = { readonly variant: MapLinks["ports"][number]["variant"]; readonly closed: boolean };

/** Where a link ends: the element it ends on, the node shown there, the layer holding it, and whether its node is hidden there. */
type Target = { readonly element: MapRow | MapFolder; readonly place: Entity; readonly box: Entity; readonly hidden: boolean };

type MapLinks = import("../../elements/index.js").MapLinks;
