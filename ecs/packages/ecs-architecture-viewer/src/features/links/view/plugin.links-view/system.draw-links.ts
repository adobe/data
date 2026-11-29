// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type Entity, Query, System } from "@adobe/ecs";
import { byNodeId, node } from "../../../../model/index.js";
import { MapBox, MapFolder, MapRow } from "../../../map/elements/index.js";
import { layout, places, surface } from "../../../map/view/index.js";
import { linkLayer } from "./resource.link-layer.js";
import { createRouter } from "./system.draw-links/function.create-router.js";
import { shownOf } from "./system.draw-links/function.shown-of.js";
import type { Box } from "./system.draw-links/type.box.js";
import type { End } from "./system.draw-links/type.end.js";

/** How far a link runs straight out of its port before it turns. */
const stub = 12;

/**
 * Draws the links between the map's places, at 90 degrees around its boxes, as it's drawn and as its layout changes:
 * from the read port of what each system reads to its own, and from its write port to the write port of what it
 * writes, adds and removes; and from each element's event of a listener's name to the listener, and from the listener
 * to each system it runs. An end folded away joins the heading of the folder hiding it. A link from a system outside a
 * component's module that its `public` trait doesn't allow is a violation.
 */
export const drawLinks: System = System.create({
    readonly: true,
    resources: { changed: [places, layout, linkLayer], is: [surface, linkLayer, places] },
    lookup: { byId: { index: byNodeId }, nodes: { query: Query.create({ with: [node] }) } },
}, ({ resources, lookup }) => {
    const map = resources[surface], layer = resources[linkLayer], placed = resources[places];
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
    const endOf = (row: MapRow, side: -1 | 1): End => {
        const shown = shownOf(row);
        const box = boxOf(shown === row ? row.portAt(side < 0 ? "left" : "right") : shown);
        return { x: Math.round(side < 0 ? box.left : box.right), y: Math.round((box.top + box.bottom) / 2), side };
    };
    const folderOf = (id: string | undefined): string => {
        for (let at = id; at !== undefined; at = lookup.byId(at)?.[node].parent) if (at.startsWith("folder:")) return at;
        return "folder:.";
    };
    const links: { from: End; to: End; kind: MapLinks["links"][number]["kind"]; violation: boolean; groups: readonly string[] }[] = [];
    const join = (from: MapRow, to: MapRow, kind: MapLinks["links"][number]["kind"], violation: boolean, groups: readonly Entity[]): void => {
        // Stubs of what's outside a folder shown alone link only to what's inside it.
        if (isStub(from) && isStub(to)) return;
        links.push({ from: endOf(from, 1), to: endOf(to, -1), kind, violation, groups: groups.map(String) });
    };
    for (const [entity] of placed) {
        const facts = lookup.nodes(entity)?.[node];
        const own = rowOf(entity);
        if (facts === undefined || own === null) continue;
        if (facts.kind === "system") {
            const module = folderOf(facts.id);
            for (const kind of ["read", "write", "add", "remove"] as const) {
                for (const id of facts[`${kind}s`] ?? []) {
                    const target = entityOf(id), row = rowOf(target);
                    const used = target === undefined ? undefined : lookup.nodes(target)?.[node];
                    if (row === null || target === undefined || used === undefined) continue;
                    const owner = folderOf(used.parent), access = used.public ?? true;
                    const outside = owner !== module && !module.startsWith(`${owner}/`);
                    const allowed = access === true || (kind === "read" ? access === "read" : access === "write");
                    if (kind === "read") join(row, own, kind, outside && !allowed, [entity, target]);
                    else join(own, row, kind, outside && !allowed, [entity, target]);
                }
            }
        }
        if (facts.kind === "listener") {
            for (const id of facts.events ?? []) {
                const target = entityOf(id), row = rowOf(target);
                if (row !== null && target !== undefined) join(row, own, "event", false, [entity, target]);
            }
            for (const call of facts.calls ?? []) {
                const target = entityOf(call.system), row = rowOf(target);
                if (row !== null && target !== undefined) join(own, row, "runs", false, [entity, target]);
            }
        }
    }
    const visible = (element: Element): boolean => element.getClientRects().length > 0;
    const boxes: Box[] = [], modules: Box[] = [];
    for (const box of map.content.querySelectorAll("map-box")) if (box instanceof MapBox && blocking.has(box.variant) && visible(box)) boxes.push(boxOf(box));
    for (const folder of map.content.querySelectorAll("map-folder")) {
        if (!(folder instanceof MapFolder) || !visible(folder.summary)) continue;
        boxes.push(boxOf(folder.summary));
        if (folder.variant === "module") (folder.open ? modules : boxes).push(boxOf(folder.open ? folder.firstElementChild ?? folder : folder));
    }
    const leave = (end: End): End => ({ x: end.x + end.side * stub, y: end.y, side: end.side });
    const route = createRouter(boxes, modules, links.flatMap(link => [leave(link.from), leave(link.to)]));
    layer.width = map.content.scrollWidth;
    layer.height = map.content.scrollHeight;
    layer.links = links.map(link => ({ points: [link.from, ...route(leave(link.from), leave(link.to)), link.to], kind: link.kind, violation: link.violation, groups: link.groups }));
});

/** The boxes links go around: the rest, plugins and connects, they run inside. */
const blocking: ReadonlySet<MapBox["variant"]> = new Set(["components", "resources", "element", "system", "outside"]);

/** Whether a row is a stub of what's outside a folder shown alone. */
const isStub = (row: MapRow): boolean => row.parentElement instanceof MapBox && row.parentElement.variant === "outside";

type MapLinks = import("../../elements/index.js").MapLinks;
