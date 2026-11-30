// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../../../model/index.js";
import type { MapRow } from "../../../elements/index.js";
import { part } from "./function.part.js";
import { row } from "./function.row.js";
import type { Drawing } from "./type.drawing.js";

/**
 * An archetype's row, `Todo : todo, label, done, order`: its components, in order. It has no ports, as no link reaches
 * it; hovering it relates its components and the systems spawning it. One its module doesn't export has its name muted.
 */
export const drawArchetype = (drawing: Drawing, archetype: MapNode): MapRow => row(drawing, "declaration", [
    part(archetype.name, archetype.exported === false ? "private" : "name"), part(" : "),
    part((archetype.members ?? []).map(id => drawing.byId.get(id)?.name ?? id).join(", "), "type"),
], {}, archetype.id);
