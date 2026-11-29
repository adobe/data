// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../model/index.js";

/**
 * Each of a module's components' and resources' column, left to right as data flows: one a system computes from others
 * sits right of them, so those no system computes from the module's data come first. Those in a cycle share a column.
 * `systems` is every system of the app, as any may read one of the module's and write another.
 */
export const columnsOf = (declarations: readonly MapNode[], systems: readonly MapNode[]): ReadonlyMap<string, number> => {
    const ids = new Set(declarations.map(each => each.id));
    const next = new Map<string, Set<string>>();
    for (const system of systems) {
        const into = [...system.writes ?? [], ...system.adds ?? []].filter(id => ids.has(id));
        for (const from of (system.reads ?? []).filter(id => ids.has(id))) {
            for (const to of into) if (to !== from) next.set(from, (next.get(from) ?? new Set()).add(to));
        }
    }
    const reaches = (from: string, to: string, seen: Set<string>): boolean => {
        if (from === to) return true;
        if (seen.has(from)) return false;
        seen.add(from);
        for (const each of next.get(from) ?? []) if (reaches(each, to, seen)) return true;
        return false;
    };
    const columns = new Map<string, number>([...ids].map(id => [id, 0]));
    for (let pass = 0; pass < ids.size; pass++) {
        let moved = false;
        for (const [from, tos] of next) {
            for (const to of tos) {
                if (reaches(to, from, new Set())) continue;
                const column = (columns.get(from) ?? 0) + 1;
                if (column > (columns.get(to) ?? 0)) {
                    columns.set(to, column);
                    moved = true;
                }
            }
        }
        if (!moved) break;
    }
    return columns;
};
