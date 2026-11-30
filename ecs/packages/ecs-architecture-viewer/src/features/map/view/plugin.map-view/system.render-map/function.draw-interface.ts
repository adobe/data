// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../../../model/index.js";
import type { MapBox } from "../../../elements/index.js";
import { drawDeclaration } from "./function.draw-declaration.js";
import { drawIndex } from "./function.draw-index.js";
import { drawElement } from "./function.draw-element.js";
import { drawPlugin } from "./function.draw-plugin.js";
import { drawSystem } from "./function.draw-system.js";
import { row } from "./function.row.js";
import type { Drawing } from "./type.drawing.js";

/**
 * A module's interface, top to bottom: a box each of its components, resources and indexes, its elements, a box of
 * its systems, each in its own box, and its plugins; each group by name, empty groups not shown; null for a module
 * showing nothing of its own.
 */
export const drawInterface = (drawing: Drawing, module: MapNode): HTMLElement | null => {
    const parts = drawing.childrenOf(module.id);
    const of = (kind: MapNode["kind"]): MapNode[] => parts.filter(each => each.kind === kind).sort(byName);
    const systems = of("system");
    const elements = parts.filter(each => each.kind === "element");
    const plugins = of("plugin");
    const data = (["component", "resource", "index"] as const).map(kind => ({ kind, shown: of(kind) }));
    if (data.every(each => each.shown.length === 0) && systems.length + elements.length + plugins.length === 0) return null;
    const list = document.createElement("div");
    list.className = "interface";
    for (const { kind, shown } of data) {
        if (shown.length === 0) continue;
        const box = group(drawing, variants[kind]);
        for (const each of shown) box.append(kind === "index" ? drawIndex(drawing, each) : drawDeclaration(drawing, each));
        list.append(box);
    }
    for (const element of elements) list.append(drawElement(drawing, element));
    if (systems.length > 0) {
        const box = group(drawing, "systems");
        for (const system of systems) box.append(drawSystem(drawing, system));
        list.append(box);
    }
    for (const plugin of plugins) list.append(drawPlugin(drawing, plugin));
    return list;
};

/** The box of each kind of data. */
const variants = { component: "components", resource: "resources", index: "indexes" } as const;

/** A group's box, headed by what it holds. */
const group = (drawing: Drawing, variant: "components" | "resources" | "indexes" | "systems"): MapBox => {
    const box = document.createElement("map-box");
    box.variant = variant;
    box.append(row(drawing, "heading", [{ text: variant, style: "group" }]));
    return box;
};

/** By name, ignoring case. */
const byName = (a: MapNode, b: MapNode): number => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
