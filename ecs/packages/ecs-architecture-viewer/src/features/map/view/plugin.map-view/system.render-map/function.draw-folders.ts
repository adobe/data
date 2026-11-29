// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../../../model/index.js";
import type { MapFolder } from "../../../elements/index.js";
import { drawInterface } from "./function.draw-interface.js";
import type { Drawing } from "./type.drawing.js";

/** Folders left to right in their order, a feature's layers stacked top to bottom first; null for none. */
export const drawFolders = (drawing: Drawing, folders: readonly MapNode[]): HTMLElement | null => {
    const drawn = folders.filter(folder => !drawing.hidden(folder.id));
    if (drawn.length === 0) return null;
    const sorted = [...drawn].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const row = document.createElement("div");
    row.className = "folders";
    const layers = sorted.filter(folder => folder.layer === true);
    if (layers.length > 0) {
        const stack = row.appendChild(document.createElement("div"));
        stack.className = "layers";
        for (const folder of layers) stack.append(drawFolder(drawing, folder));
    }
    for (const folder of sorted) if (folder.layer !== true) row.append(drawFolder(drawing, folder));
    return row;
};

/**
 * A folder: a group, open, showing the folders it holds, a feature's sub-features only while expanded; a module, open when it shows anything of its own, its
 * interface, with the modules inside it folded away.
 */
const drawFolder = (drawing: Drawing, folder: MapNode): MapFolder => {
    const element = document.createElement("map-folder");
    element.heading = folder.name;
    element.focusable = true;
    drawing.place(element, folder.id);
    const expansion = drawing.expansion(folder.id);
    element.expandable = expansion !== null;
    element.expanded = expansion === true;
    const inner = drawing.childrenOf(folder.id).filter(each => each.kind === "folder");
    if (folder.module !== true) {
        element.variant = "group";
        element.open = true;
        const folders = drawFolders(drawing, inner);
        if (folders !== null) element.body.append(folders);
        return element;
    }
    element.variant = "module";
    const shown = drawInterface(drawing, folder);
    element.open = shown !== null;
    if (shown !== null) element.body.append(shown);
    const folders = drawFolders(drawing, inner);
    if (folders !== null) {
        const modules = element.body.appendChild(document.createElement("map-folder"));
        modules.variant = "modules";
        modules.heading = `${inner.length} inside`;
        modules.open = false;
        modules.body.append(folders);
    }
    return element;
};
