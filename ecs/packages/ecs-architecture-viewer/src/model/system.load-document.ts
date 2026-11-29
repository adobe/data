// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type Entity, Query, System } from "@adobe/ecs";
import { neighbours } from "./component.neighbours.js";
import { node } from "./component.node.js";
import { nodeId } from "./component.node-id.js";
import { parent } from "./component.parent.js";
import { sequence } from "./component.sequence.js";
import { loaded } from "./resource.loaded.js";
import type { MapDocument } from "./type.map-document.js";
import { neighboursOf } from "./system.load-document/function.neighbours-of.js";

/**
 * Holds a document: each of its nodes an entity, with its id, its facts, its parent and its neighbours, in place of
 * the nodes of the document held before.
 */
export const loadDocument: System<{ readonly document: MapDocument }> = System.create({}, ({ commands, resources }, input: { readonly document: MapDocument }) => {
    const { name, source, root, nodes } = input.document;
    commands.despawnWhere(held);
    resources[loaded] = source === undefined ? { name, root } : { name, source, root };
    const entities = new Map<string, Entity>();
    nodes.forEach((each, index) => entities.set(each.id, commands.spawn([nodeId, node, sequence])({ [nodeId]: each.id, [node]: each, [sequence]: index })));
    const related = neighboursOf(nodes);
    for (const each of nodes) {
        const entity = entities.get(each.id);
        if (entity === undefined) continue;
        const holder = each.parent === undefined ? undefined : entities.get(each.parent);
        if (holder !== undefined) commands.add(entity, parent, holder);
        commands.add(entity, neighbours, (related.get(each.id) ?? []).flatMap(id => entities.get(id) ?? []));
    }
});

const held = Query.create({ with: [nodeId] });
