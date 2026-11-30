// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type Entity, Query, System } from "@adobe/ecs";
import { node } from "../../../model/index.js";
import { folds } from "./resource.folds.js";
import { toggledFolds } from "./resource.toggled-folds.js";

/** Opens a folder, or folds it, or, `inside`, the modules inside it; a fold with nothing inside changes nothing. */
export const toggleFold: System<{ readonly entity: Entity; readonly inside: boolean }> = System.create({
    lookup: { nodes: { query: Query.create({ with: [node] }) } },
}, ({ lookup, resources }, input: { readonly entity: Entity; readonly inside: boolean }) => {
    const found = lookup.nodes(input.entity);
    if (found === null) return;
    const key = input.inside ? `${found[node].id}/*` : found[node].id;
    if (resources[folds].get(key)?.foldable !== true) return;
    const next = new Set(resources[toggledFolds]);
    if (!next.delete(key)) next.add(key);
    resources[toggledFolds] = next;
});
