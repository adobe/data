// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../../../model/index.js";
import type { MapBox } from "../../../elements/index.js";
import { part } from "./function.part.js";
import { plain } from "./function.plain.js";
import { row } from "./function.row.js";
import type { Drawing } from "./type.drawing.js";
import type { RowPart } from "./type.row-part.js";

/**
 * A system in its own box: its name, its input, a named type by its name, else its fields, what its query matches and a
 * group's members. What it reads
 * joins it on the left; what it writes, adds, removes and deletes leaves it on the right.
 */
export const drawSystem = (drawing: Drawing, system: MapNode): MapBox => {
    const box = document.createElement("map-box");
    box.variant = "system";
    const fields = (system.input ?? []).flatMap(id => drawing.byId.get(id) ?? []);
    const named = system.inputType !== undefined && !system.inputType.startsWith("{");
    const input = named ? [part("(", "input"), part(system.inputType ?? "", "type"), part(")", "input")] : fields.length === 0 ? [] : [
        part("({ ", "input"),
        ...separated(fields.map(field => [part(field.name, "input", field.id), part(`: ${plain(field.type ?? "")}`, "input")]), part("; ", "input")),
        part(" })", "input"),
    ];
    const query = system.query === undefined ? [] : [
        part(" [", "match"),
        ...separated([
            ...system.query.with.map(name => [part(name, "match")]),
            ...system.query.not.map(name => [part(`!${name}`, "not")]),
            ...system.query.where ? [[part("where …", "match")]] : [],
        ], part(", ", "match")),
        part("]", "match"),
    ];
    const group = system.group === undefined || system.group.length === 0 ? [] : [
        part(` → ${system.group.map(id => drawing.byId.get(id)?.name ?? id).join(", ")}`, "match"),
    ];
    box.append(row(drawing, "system", [part(system.name, "name"), ...input, ...query, ...group], { left: "open", right: "open" }, system.id));
    return box;
};

/** Groups of parts one after another, `separator` between each two. */
const separated = (groups: readonly (readonly RowPart[])[], separator: RowPart): RowPart[] =>
    groups.flatMap((group, index) => index === 0 ? group : [separator, ...group]);
