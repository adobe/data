// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../../../model/index.js";
import type { MapBox } from "../../../elements/index.js";
import { plain } from "./function.plain.js";
import { row } from "./function.row.js";
import type { Drawing } from "./type.drawing.js";
import type { RowPart } from "./type.row-part.js";

/**
 * A custom element, by its tag: each property, joined on the left by the systems setting it where it may be set and
 * on the right by those reading it where it may be read, and each event it dispatches, leaving it on the right.
 */
export const drawElement = (drawing: Drawing, element: MapNode): MapBox => {
    const box = document.createElement("map-box");
    box.variant = "element";
    box.append(row(drawing, "heading", [{ text: element.tag === undefined ? element.name : `<${element.tag}>`, style: "tag" }], {}, element.id));
    for (const part of drawing.childrenOf(element.id)) {
        if (part.kind === "property") {
            box.append(row(drawing, "declaration", [{ text: part.name, style: "name" }, { text: " : " }, { text: plain(part.type ?? ""), style: "type" }],
                { left: part.set === true ? "open" : "none", right: part.get === true ? "open" : "none" }, part.id));
        }
        if (part.kind === "event") box.append(row(drawing, "event", [{ text: part.name, style: "event" }, { text: " : " }, ...typeParts(drawing, part)], { right: "open" }, part.id));
    }
    return box;
};

/** An event's type, as written, each of its detail's fields named in it a place of its own; `CustomEvent<null>` as `CustomEvent`. */
const typeParts = (drawing: Drawing, event: MapNode): RowPart[] => {
    const type = plain(event.type ?? "").replace(/^CustomEvent<\s*null\s*>$/, "CustomEvent");
    const fields = new Map((event.fields ?? []).flatMap((id): [string, string][] => {
        const field = drawing.byId.get(id);
        return field === undefined ? [] : [[field.name, field.id]];
    }));
    if (fields.size === 0) return [{ text: type, style: "type" }];
    const parts: RowPart[] = [];
    let at = 0;
    for (const found of type.matchAll(/\b([A-Za-z_$][\w$]*)(?=\??\s*:)/g)) {
        const id = fields.get(found[1] ?? "");
        if (id === undefined) continue;
        if (found.index > at) parts.push({ text: type.slice(at, found.index), style: "type" });
        parts.push({ text: found[0], style: "type", id });
        at = found.index + found[0].length;
    }
    if (at < type.length) parts.push({ text: type.slice(at), style: "type" });
    return parts;
};
