// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../model/index.js";

/** A system's column in a module: under the leftmost of the module's data it writes, adds or removes, else the rightmost it reads, else the first. */
export const systemColumn = (system: MapNode, columns: ReadonlyMap<string, number>): number => {
    const into = [...system.writes ?? [], ...system.adds ?? [], ...system.removes ?? []].flatMap(id => columns.get(id) ?? []);
    if (into.length > 0) return Math.min(...into);
    const from = (system.reads ?? []).flatMap(id => columns.get(id) ?? []);
    return from.length > 0 ? Math.max(...from) : 0;
};
