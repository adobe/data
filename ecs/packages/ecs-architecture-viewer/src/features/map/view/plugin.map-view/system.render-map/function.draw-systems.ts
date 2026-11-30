// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../../../model/index.js";
import type { MapBox } from "../../../elements/index.js";
import { drawSystem } from "./function.draw-system.js";
import { byName } from "./function.by-name.js";
import { row } from "./function.row.js";
import type { Drawing } from "./type.drawing.js";

/** A box headed `systems` of a row each of `systems`, by name. */
export const drawSystems = (drawing: Drawing, systems: readonly MapNode[]): MapBox => {
    const box = document.createElement("map-box");
    box.variant = "systems";
    box.append(row(drawing, "heading", [{ text: "systems", style: "group" }]));
    for (const system of [...systems].sort(byName)) box.append(drawSystem(drawing, system));
    return box;
};

