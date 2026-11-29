// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type Entity, Query, System } from "@adobe/ecs";
import { node, parent } from "../../../model/index.js";
import { focus } from "./resource.focus.js";

/** Shows a folder alone, its subtree; the root folder, or what isn't a folder, shows the whole app again. */
export const focusFolder: System<{ readonly entity: Entity }> = System.create({
    lookup: { folders: { query: Query.create({ with: [node] }), optional: [parent] } },
}, ({ lookup, resources }, input: { readonly entity: Entity }) => {
    const found = lookup.folders(input.entity);
    const next = found === null || found[node].kind !== "folder" || found[parent] === undefined ? null : input.entity;
    if (next !== resources[focus]) resources[focus] = next;
});
