// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Entity, System, workers, World } from "@adobe/ecs";
import { byNodeId, loadDocument, type MapNode, mapDocumentOf } from "../../../model/index.js";
import { todosDocument } from "../../../test/documents/model/index.js";
import { columnsOf, focus, focusFolder, outsideOf, subtreeOf, systemColumn } from "./index.js";

const nodes = mapDocumentOf(todosDocument).nodes;
const app = "features/todos";
const node = (id: string): MapNode => {
    const found = nodes.find(each => each.id === id);
    if (found === undefined) throw new Error(`No ${id}.`);
    return found;
};
const declaration = (id: string): MapNode => ({ id, kind: "component", name: id });
const system = (id: string, uses: { readonly reads?: readonly string[]; readonly writes?: readonly string[]; readonly adds?: readonly string[]; readonly removes?: readonly string[] }): MapNode => ({ id, kind: "system", name: id, ...uses });

describe("columnsOf and systemColumn", () => {
    it("put data right of what it's computed from, and a system under the leftmost data it writes", () => {
        const data = ["a", "b", "c", "d"].map(declaration);
        const systems = [system("ab", { reads: ["a"], writes: ["b"] }), system("bc", { reads: ["b"], adds: ["c"] }), system("reader", { reads: ["c", "a"] }), system("remover", { removes: ["d", "c"] })];
        const columns = columnsOf(data, systems);
        expect(Object.fromEntries(columns)).toEqual({ a: 0, b: 1, c: 2, d: 0 });
        expect(systems.map(each => systemColumn(each, columns))).toEqual([1, 2, 2, 0]);
    });

    it("put data in a cycle in one column", () => {
        const columns = columnsOf(["a", "b", "c"].map(declaration), [system("ab", { reads: ["a"], writes: ["b"] }), system("ba", { reads: ["b"], writes: ["a"] }), system("bc", { reads: ["b"], writes: ["c"] })]);
        expect(columns.get("a")).toBe(columns.get("b"));
        expect(columns.get("c")).toBeGreaterThan(columns.get("b") ?? Infinity);
    });
});

describe("subtreeOf and outsideOf", () => {
    it("give a folder's nodes, and what its links leave and enter outside it", () => {
        const model = subtreeOf(nodes, `folder:${app}/model`);
        expect([...model].sort()).toEqual([
            `component:${app}/model/component.done.ts#done`, `component:${app}/model/component.label.ts#label`, `field:${app}/model/system.add-todo.ts#addTodo.label`,
            `field:${app}/model/system.move-todo.ts#moveTodo.by`, `field:${app}/model/system.move-todo.ts#moveTodo.index`,
            `folder:${app}/model`, `resource:${app}/model/resource.shown.ts#shown`, `system:${app}/model/system.add-todo.ts#addTodo`, `system:${app}/model/system.count-shown.ts#countShown`,
            `system:${app}/model/system.move-todo.ts#moveTodo`,
        ]);
        // A listener outside runs addTodo; renderRows reads label and done.
        expect(outsideOf(nodes, model)).toEqual({
            before: [`listener:${app}/view/plugin.todos-view.ts#todosView.todo-add`],
            after: [`system:${app}/view/plugin.todos-view/system.render-rows.ts#renderRows`],
        });
        // The view reads the model's data, writes a row's label, and hears an entry's and a row's events.
        expect(outsideOf(nodes, subtreeOf(nodes, `folder:${app}/view`))).toEqual({
            before: [
                `component:${app}/model/component.label.ts#label`, `component:${app}/model/component.done.ts#done`,
                `event:${app}/elements/element.todo-entry.ts#TodoEntry.todo-add`, `event:${app}/elements/element.todo-row.ts#TodoRow.todo-delete`,
            ],
            after: [`system:${app}/model/system.add-todo.ts#addTodo`, `property:${app}/elements/element.todo-row.ts#TodoRow.label`],
        });
        expect(outsideOf(nodes, subtreeOf(nodes, "folder:."))).toEqual({ before: [], after: [] });
        expect(node(`folder:${app}/view`).kind).toBe("folder");
    });
});

describe("focusFolder", () => {
    it("shows a folder alone, and the whole app for the root, what isn't a folder, or none", async () => {
        await using world = World.create({ [workers]: 0 });
        await world.run(loadDocument, { document: mapDocumentOf(todosDocument) });
        const entities = await world.run(System.create({ readonly: true, lookup: { byId: { index: byNodeId } } }, ({ lookup }) =>
            (id: string): Entity => lookup.byId(id)?.entity ?? Entity.none));
        const at = (id: string): Entity => entities(id);
        const shown = System.create({ readonly: true }, ({ resources }) => resources[focus]);
        const model = at(`folder:${app}/model`);
        await world.run(focusFolder, { entity: model });
        expect(await world.run(shown)).toBe(model);
        await world.run(focusFolder, { entity: at(`component:${app}/model/component.done.ts#done`) });
        expect(await world.run(shown)).toBe(null);
        await world.run(focusFolder, { entity: model });
        await world.run(focusFolder, { entity: at("folder:.") });
        expect(await world.run(shown)).toBe(null);
        await world.run(focusFolder, { entity: model });
        await world.run(focusFolder, { entity: Entity.none });
        expect(await world.run(shown)).toBe(null);
    });
});
