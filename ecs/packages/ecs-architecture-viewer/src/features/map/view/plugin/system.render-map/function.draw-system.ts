// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../../../model/index.js";
import type { MapRow } from "../../../elements/index.js";
import { part } from "./function.part.js";
import { plain } from "./function.plain.js";
import { row } from "./function.row.js";
import type { Drawing } from "./type.drawing.js";
import type { RowPart } from "./type.row-part.js";

/**
 * A system's row, `name(input)`: its input, a named type by its name, else its fields, and a group's members, one the document doesn't hold by the name it's declared by. What it
 * reads joins it on the left; what it writes, adds, removes and deletes leaves it on the right.
 */
export const drawSystem = (drawing: Drawing, system: MapNode): MapRow => {
    const fields = (system.input ?? []).flatMap(id => drawing.byId.get(id) ?? []);
    const named = system.inputType !== undefined && !system.inputType.startsWith("{");
    const input = named ? [part("(", "input"), part(system.inputType ?? "", "type"), part(")", "input")] : fields.length === 0 ? [] : [
        part("({ ", "input"),
        ...separated(fields.map(field => [part(field.name, "input", field.id), part(`: ${plain(field.type ?? "")}`, "input")]), part("; ", "input")),
        part(" })", "input"),
    ];
    const group = system.group === undefined || system.group.length === 0 ? [] : [
        part(` → ${system.group.map(id => drawing.byId.get(id)?.name ?? id.slice(id.lastIndexOf("#") + 1)).join(", ")}`, "match"),
    ];
    return row(drawing, "system", [part(system.name, "name"), ...input, ...group], { left: "open", right: "open" }, system.id);
};

/** Groups of parts one after another, `separator` between each two. */
const separated = (groups: readonly (readonly RowPart[])[], separator: RowPart): RowPart[] =>
    groups.flatMap((group, index) => index === 0 ? group : [separator, ...group]);
