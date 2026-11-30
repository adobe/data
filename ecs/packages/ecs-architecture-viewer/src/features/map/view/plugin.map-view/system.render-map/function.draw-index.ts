// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../../../model/index.js";
import type { MapRow } from "../../../elements/index.js";
import { part } from "./function.part.js";
import { row } from "./function.row.js";
import type { Drawing } from "./type.drawing.js";

/**
 * An index's row, `byDoneInOrder : [done, order] sorted of todo`: its key, whether it's sorted or unique, and what its
 * query matches. What it's keyed by and matches joins it on the left; systems looking it up leave it on the right. One its
 * module doesn't export has its name muted and its ports faint.
 */
export const drawIndex = (drawing: Drawing, index: MapNode): MapRow => {
    const names = (ids: readonly string[] | undefined): string[] => (ids ?? []).map(id => drawing.byId.get(id)?.name ?? id);
    const matched = [...names(index.query?.with), ...names(index.query?.not).map(name => `!${name}`)];
    const traits = [...index.sorted === true ? ["sorted"] : [], ...index.unique === true ? ["unique"] : []];
    return row(drawing, "declaration", [
        part(index.name, index.exported === false ? "private" : "name"), part(" : "), part(`[${names(index.key).join(", ")}]`, "type"),
        ...traits.length === 0 ? [] : [part(` ${traits.join(" ")}`, "muted")],
        ...matched.length === 0 ? [] : [part(` of ${matched.join(", ")}`, "match")],
    ], index.exported === false ? { left: "closed", right: "closed" } : { left: "open", right: "open" }, index.id);
};
