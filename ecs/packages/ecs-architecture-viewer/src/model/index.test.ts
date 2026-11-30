// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Entity, Query, System, workers, World } from "@adobe/ecs";
import { byNodeId, loadDocument, mapDocumentOf, neighbours, node, nodeId, parent, pluginLabel, type MapNode } from "./index.js";
import { todosDocument } from "../test/documents/model/index.js";

/** Each node's id, its parent's id and its neighbours' ids, sorted. */
const read = System.create({
    readonly: true,
    lookup: { byId: { index: byNodeId }, nodes: { query: Query.create({ with: [nodeId, node] }), optional: [parent, neighbours] } },
}, ({ lookup }) => {
    const idOf = (entity: Entity): string => lookup.nodes(entity)?.[nodeId] ?? "none";
    return Object.keys(todosDocument.nodes).sort().flatMap(id => {
        const entity = lookup.byId(id)?.entity ?? Entity.none;
        const row = lookup.nodes(entity);
        if (row === null) return [];
        return [{ id, kind: row[node].kind, parent: row[parent] === undefined ? null : idOf(row[parent]), neighbours: (row[neighbours] ?? []).map(idOf).sort() }];
    });
});

describe("loadDocument", () => {
    it("holds each node as an entity, with its facts, its parent and its neighbours", async () => {
        await using world = World.create({ [workers]: 0 });
        await world.run(loadDocument, { document: mapDocumentOf(todosDocument) });
        const nodes = await world.run(read);
        expect(nodes).toHaveLength(Object.keys(todosDocument.nodes).length);
        const of = (id: string) => nodes.find(each => each.id === id);
        expect(of("folder:.")).toEqual({ id: "folder:.", kind: "folder", parent: null, neighbours: [] });
        expect(of("folder:features/todos/model")?.parent).toBe("folder:features/todos");
        expect(of("component:features/todos/model/component.label.ts#label")?.neighbours).toEqual([
            "archetype:features/todos/model/archetype.todo.ts#Todo",
            "index:features/todos/model/index.by-done.ts#byDone",
            "system:features/todos/features/generate/ports/system.fetch-todos.ts#fetchTodos",
            "system:features/todos/model/system.add-todo.ts#addTodo",
            "system:features/todos/model/system.count-shown.ts#countShown",
            "system:features/todos/view/plugin/system.render-rows.ts#renderRows",
        ]);
        // An index's are what it's keyed by and matches, and the systems looking it up.
        expect(of("index:features/todos/model/index.by-done.ts#byDone")?.neighbours).toEqual([
            "component:features/todos/model/component.done.ts#done",
            "component:features/todos/model/component.label.ts#label",
            "system:features/todos/features/completion/view/plugin/system.bind-completion.ts#bindCompletion",
            "system:features/todos/view/plugin/system.render-rows.ts#renderRows",
        ]);
        expect(of("listener:features/todos/view/plugin.ts#plugin.todo-add")?.neighbours).toEqual([
            "event:features/todos/elements/element.todo-entry.ts#TodoEntry.todo-add",
            "system:features/todos/model/system.add-todo.ts#addTodo",
        ]);
        // A listener's field gives the event's field to the system's: each is the other's neighbour.
        expect(of("field:features/todos/model/system.add-todo.ts#addTodo.label")?.neighbours).toEqual(["field:features/todos/elements/element.todo-entry.ts#TodoEntry.todo-add.label"]);
        expect(of("definitions:features/todos/elements/constant.todos-elements.ts#todosElements")?.neighbours).toEqual([
            "connect:features/todos/view/plugin.ts#plugin",
            "element:features/todos/elements/element.todo-entry.ts#TodoEntry",
            "element:features/todos/elements/element.todo-row.ts#TodoRow",
        ]);
    });

    it("replaces the document held before", async () => {
        await using world = World.create({ [workers]: 0 });
        await world.run(loadDocument, { document: mapDocumentOf(todosDocument) });
        await world.run(loadDocument, { document: { name: "smaller", root: "folder:.", nodes: [{ id: "folder:.", kind: "folder", name: "smaller", module: false, layer: false, order: 0 }] } });
        expect((await world.run(read)).map(each => each.id)).toEqual(["folder:."]);
    });
});

describe("pluginLabel", () => {
    it("calls a plugin by its feature and layer, the root's by the app", () => {
        const plugin = (file: string): MapNode => ({ id: `plugin:${file}#plugin`, kind: "plugin", name: "plugin", file });
        expect(pluginLabel(plugin("features/todos/features/filter/view/plugin.ts"))).toBe("filter view");
        expect(pluginLabel(plugin("view/plugin.ts"))).toBe("app view");
    });
});
