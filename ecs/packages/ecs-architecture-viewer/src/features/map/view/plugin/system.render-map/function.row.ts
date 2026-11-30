// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapRow } from "../../../elements/index.js";
import type { Drawing } from "./type.drawing.js";
import type { RowPart } from "./type.row-part.js";

/** A row of `parts`, a place of `id` where given, each part with an id a place of its node. */
export const row = (drawing: Drawing, variant: MapRow["variant"], parts: readonly RowPart[], ports: { readonly left?: MapRow["left"]; readonly right?: MapRow["right"] } = {}, id?: string): MapRow => {
    const element = document.createElement("map-row");
    element.variant = variant;
    element.parts = parts.map(part => ({ text: part.text, ...(part.style === undefined ? {} : { style: part.style }), ...(part.id === undefined ? {} : { place: true }), ...(part.title === undefined ? {} : { title: part.title }) }));
    element.left = ports.left ?? "none";
    element.right = ports.right ?? "none";
    if (id !== undefined) drawing.place(element, id);
    parts.forEach((part, index) => {
        const shown = element.partAt(index);
        if (part.id !== undefined && shown !== null) drawing.place(shown, part.id);
    });
    return element;
};
