// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../../../model/index.js";
import { columnsOf, systemColumn } from "../../../model/index.js";
import { drawDeclaration } from "./function.draw-declaration.js";
import { drawIndex } from "./function.draw-index.js";
import { drawElement } from "./function.draw-element.js";
import { drawPlugin } from "./function.draw-plugin.js";
import { drawSystem } from "./function.draw-system.js";
import type { Drawing } from "./type.drawing.js";

/**
 * A module's interface, left to right as data flows: each column its components over its resources over its indexes, the
 * first its elements too, and under them the systems computing them, each in its own box, and the plugins of the leftmost
 * system they add; null for a module showing nothing of its own.
 */
export const drawInterface = (drawing: Drawing, module: MapNode): HTMLElement | null => {
    const parts = drawing.childrenOf(module.id);
    const declarations = parts.filter(each => each.kind === "component" || each.kind === "resource" || each.kind === "index");
    const systems = parts.filter(each => each.kind === "system");
    const elements = parts.filter(each => each.kind === "element");
    const plugins = parts.filter(each => each.kind === "plugin");
    if (declarations.length + systems.length + elements.length + plugins.length === 0) return null;
    const columns = columnsOf(declarations, drawing.systems);
    const pluginColumn = (plugin: MapNode): number => {
        const own = drawing.childrenOf(plugin.id).filter(each => each.kind === "system");
        return own.length === 0 ? 0 : Math.min(...own.map(system => systemColumn(system, columns)));
    };
    const count = Math.max(0, ...columns.values(), ...systems.map(system => systemColumn(system, columns)), ...plugins.map(pluginColumn)) + 1;
    const grid = document.createElement("div");
    grid.className = "interface";
    for (let column = 0; column < count; column++) {
        const here = declarations.filter(each => columns.get(each.id) === column);
        const data = cell(column, 1);
        for (const kind of ["component", "resource", "index"] as const) {
            const shown = here.filter(each => each.kind === kind);
            if (shown.length === 0) continue;
            const box = data.appendChild(document.createElement("map-box"));
            box.variant = variants[kind];
            for (const each of shown) box.append(kind === "index" ? drawIndex(drawing, each) : drawDeclaration(drawing, each));
        }
        if (column === 0) for (const element of elements) data.append(drawElement(drawing, element));
        const work = cell(column, 2);
        for (const system of systems) if (systemColumn(system, columns) === column) work.append(drawSystem(drawing, system));
        for (const plugin of plugins) if (pluginColumn(plugin) === column) work.append(drawPlugin(drawing, plugin));
        grid.append(data, work);
    }
    return grid;
};

/** The box of each kind of data. */
const variants = { component: "components", resource: "resources", index: "indexes" } as const;

/** A cell of the interface's grid. */
const cell = (column: number, gridRow: number): HTMLElement => {
    const element = document.createElement("div");
    element.className = "column";
    element.style.gridColumn = String(column + 1);
    element.style.gridRow = String(gridRow);
    return element;
};
