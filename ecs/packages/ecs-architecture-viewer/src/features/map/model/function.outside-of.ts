// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../model/index.js";
import { indexedBy } from "./function.indexed-by.js";
import { readsOf } from "./function.reads-of.js";

/**
 * What a folder's links reach outside it, when it's shown alone, by id, in the order `nodes` lists them: `before` it,
 * what its links leave, data its systems read and its indexes are keyed by or match, indexes its systems look up,
 * systems writing its data, events its listeners hear and listeners
 * running its systems; and `after` it, what its links enter, the rest. A node both leaves and enters is before it.
 */
export const outsideOf = (nodes: readonly MapNode[], inside: ReadonlySet<string>): { readonly before: readonly string[]; readonly after: readonly string[] } => {
    const before = new Set<string>(), after = new Set<string>();
    /** Records the outside end of a link from `from` to `to` that has one end inside. */
    const link = (from: string, to: string): void => {
        if (inside.has(from) === inside.has(to)) return;
        if (inside.has(to)) before.add(from);
        else after.add(to);
    };
    for (const each of nodes) {
        for (const id of readsOf(each)) link(id, each.id);
        for (const id of indexedBy(each)) link(id, each.id);
        for (const id of [...each.writes ?? [], ...each.adds ?? [], ...each.removes ?? [], ...each.deletes ?? []]) link(each.id, id);
        for (const id of each.events ?? []) link(id, each.id);
        for (const call of each.calls ?? []) link(each.id, call.system);
    }
    return {
        before: nodes.flatMap(each => before.has(each.id) ? [each.id] : []),
        after: nodes.flatMap(each => after.has(each.id) && !before.has(each.id) ? [each.id] : []),
    };
};
