// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Entity, System, workers, World } from "@adobe/ecs";
import { byNodeId, loadDocument, mapDocumentOf, nodeId } from "../../../model/index.js";
import { todosDocument } from "../../../test/documents/model/index.js";
import { pin } from "../../notes/model/index.js";
import { hover, hovered, relate, related } from "./index.js";

/** The entity of each node, by id. */
const entities = System.create({ readonly: true, lookup: { byId: { index: byNodeId } } }, ({ lookup }) =>
    new Map(Object.keys(todosDocument.nodes).map(id => [id, lookup.byId(id)?.entity ?? Entity.none])));

/** The hovered node's id and the related nodes' ids, sorted. */
const read = System.create({ readonly: true, lookup: { nodes: { with: [nodeId] } } }, ({ lookup, resources }) => {
    const idOf = (entity: Entity | null): string | null => entity === null ? null : lookup.nodes(entity)?.[nodeId] ?? null;
    return { hovered: idOf(resources[hovered]), related: resources[related].map(idOf).sort() };
});

const app = "features/todos";

/** Hovers `entity`, and relates what's hovered and pinned. */
const hoverOn = async (world: World, entity: Entity): Promise<void> => {
    await world.run(hover, { entity });
    await world.run(relate);
};

describe("hover", () => {
    it("relates a node, what it refers to and what refers to it", async () => {
        await using world = World.create({ [workers]: 0 });
        await world.run(loadDocument, { document: mapDocumentOf(todosDocument) });
        const of = await world.run(entities);
        const at = (id: string): Entity => of.get(id) ?? Entity.none;
        const listener = `listener:${app}/view/plugin.ts#plugin.todo-add`;
        await hoverOn(world, at(listener));
        expect(await world.run(read)).toEqual({
            hovered: listener,
            related: [`event:${app}/elements/element.todo-entry.ts#TodoEntry.todo-add`, listener, `system:${app}/model/system.add-todo.ts#addTodo`],
        });
        // A system's input field and the event's field a listener gives it.
        const field = `field:${app}/model/system.add-todo.ts#addTodo.label`;
        await hoverOn(world, at(field));
        expect((await world.run(read)).related).toEqual([`field:${app}/elements/element.todo-entry.ts#TodoEntry.todo-add.label`, field]);
        const done = `component:${app}/model/component.done.ts#done`;
        await hoverOn(world, at(done));
        expect((await world.run(read)).related).toEqual([
            `archetype:${app}/model/todo/components.ts#components`, done, `index:${app}/model/index.by-done.ts#byDone`, `system:${app}/features/completion/model/system.toggle-all.ts#toggleAll`,
            `system:${app}/features/completion/view/plugin/system.bind-completion.ts#bindCompletion`, `system:${app}/model/system.add-todo.ts#addTodo`, `system:${app}/model/system.count-shown.ts#countShown`,
            `system:${app}/view/plugin/system.render-rows.ts#renderRows`,
        ]);
        // An index, what it's built from and the systems looking it up or watching it.
        const byDone = `index:${app}/model/index.by-done.ts#byDone`;
        await hoverOn(world, at(byDone));
        expect((await world.run(read)).related).toEqual([
            done, `component:${app}/model/component.label.ts#label`, byDone,
            `system:${app}/features/completion/view/plugin/system.bind-completion.ts#bindCompletion`,
            `system:${app}/view/plugin/system.render-rows.ts#renderRows`,
        ]);
        // An archetype, its components, its operations and the systems spawning it; a spawning system, the archetype among what it uses.
        const todo = `archetype:${app}/model/todo/components.ts#components`, addTodo = `system:${app}/model/system.add-todo.ts#addTodo`;
        await hoverOn(world, at(todo));
        expect((await world.run(read)).related).toEqual([todo, done, `component:${app}/model/component.label.ts#label`, addTodo, `system:${app}/model/todo/clear.ts#clear`]);
        await hoverOn(world, at(addTodo));
        expect((await world.run(read)).related).toContain(todo);
    });

    it("relates nothing for none, or what isn't a node", async () => {
        await using world = World.create({ [workers]: 0 });
        await world.run(loadDocument, { document: mapDocumentOf(todosDocument) });
        const of = await world.run(entities);
        await hoverOn(world, of.get("folder:.") ?? Entity.none);
        await hoverOn(world, Entity.none);
        expect(await world.run(read)).toEqual({ hovered: null, related: [] });
    });

    it("relates the pinned node too, while another is hovered and after", async () => {
        await using world = World.create({ [workers]: 0 });
        await world.run(loadDocument, { document: mapDocumentOf(todosDocument) });
        const of = await world.run(entities);
        const at = (id: string): Entity => of.get(id) ?? Entity.none;
        const todo = `archetype:${app}/model/todo/components.ts#components`, field = `field:${app}/model/system.add-todo.ts#addTodo.label`;
        const fieldRelated = [`field:${app}/elements/element.todo-entry.ts#TodoEntry.todo-add.label`, field];
        await world.run(pin, { entity: at(field) });
        await hoverOn(world, at(todo));
        expect((await world.run(read)).related).toEqual([...fieldRelated, todo, `component:${app}/model/component.done.ts#done`, `component:${app}/model/component.label.ts#label`, `system:${app}/model/system.add-todo.ts#addTodo`, `system:${app}/model/todo/clear.ts#clear`].sort());
        await hoverOn(world, Entity.none);
        expect(await world.run(read)).toEqual({ hovered: null, related: fieldRelated });
        await world.run(pin, { entity: Entity.none });
        await world.run(relate);
        expect((await world.run(read)).related).toEqual([]);
    });
});
