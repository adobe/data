// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapBox } from "../../../elements/index.js";
import { row } from "./function.row.js";
import type { Drawing } from "./type.drawing.js";

/**
 * The stubs of what a folder shown alone links to outside it, each `name in folder`, its links leaving it on the right
 * for those `before` the folder and entering it on the left for those after; null for none.
 */
export const drawOutside = (drawing: Drawing, outside: readonly string[], before: boolean): MapBox | null => {
    if (outside.length === 0) return null;
    const box = document.createElement("map-box");
    box.variant = "outside";
    box.append(row(drawing, "heading", [{ text: before ? "from outside" : "to outside", style: "tag" }]));
    for (const id of outside) {
        const found = drawing.byId.get(id);
        if (found === undefined) continue;
        box.append(row(drawing, "declaration", [{ text: found.name, style: "name" }, { text: " in ", style: "muted" }, { text: folderOf(drawing, id), style: "muted" }], before ? { right: "open" } : { left: "open" }, id));
    }
    return box;
};

/** The path of the folder holding a node. */
const folderOf = (drawing: Drawing, id: string): string => {
    for (let at = drawing.byId.get(id)?.parent; at !== undefined; at = drawing.byId.get(at)?.parent) {
        if (drawing.byId.get(at)?.kind === "folder") return at.slice("folder:".length);
    }
    return ".";
};
