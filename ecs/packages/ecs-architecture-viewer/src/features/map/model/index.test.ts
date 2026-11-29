// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Entity, System, workers, World } from "@adobe/ecs";
import { byNodeId, loadDocument, type MapNode, mapDocumentOf } from "../../../model/index.js";
import { todosDocument } from "../../../test/documents/model/index.js";
import { columnsOf, expandableOf, expanded, focus, focusFolder, outsideOf, placeNodes, shownPlaces, shownPlacesOf, subtreeOf, systemColumn, toggleFeature } from "./index.js";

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
        // A listener outside runs addTodo, toggleAll writes done and fetchTodos adds label; renderRows and bindCompletion read them.
        expect(outsideOf(nodes, model)).toEqual({
            before: [
                `listener:${app}/view/plugin.todos-view.ts#todosView.todo-add`, `system:${app}/features/completion/model/system.toggle-all.ts#toggleAll`,
                `system:${app}/features/generate/ports/system.fetch-todos.ts#fetchTodos`,
            ],
            after: [`system:${app}/view/plugin.todos-view/system.render-rows.ts#renderRows`, `system:${app}/features/completion/view/plugin.completion-view/system.bind-completion.ts#bindCompletion`],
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

describe("shownPlacesOf", () => {
    const todos = `folder:${app}`, sub = `folder:${app}/features`;
    const ids = {
        toggleAll: `system:${app}/features/completion/model/system.toggle-all.ts#toggleAll`,
        bindCompletion: `system:${app}/features/completion/view/plugin.completion-view/system.bind-completion.ts#bindCompletion`,
        checked: `property:${app}/features/completion/elements/element.todo-toggle-all.ts#TodoToggleAll.checked`,
        listener: `listener:${app}/features/completion/view/plugin.completion-view.ts#completionView.todo-toggle-all`,
        filter: `resource:${app}/features/filter/model/resource.filter.ts#filter`,
        fetchTodos: `system:${app}/features/generate/ports/system.fetch-todos.ts#fetchTodos`,
        done: `component:${app}/model/component.done.ts#done`,
        renderRows: `system:${app}/view/plugin.todos-view/system.render-rows.ts#renderRows`,
    };
    const placeOf = (places: ReturnType<typeof shownPlacesOf>, id: string) => places.get(id);

    it("hides a feature's sub-features in its same-named layers, or the feature where it has no such layer", () => {
        const places = shownPlacesOf(nodes, "folder:.", "folder:.", new Set());
        expect(placeOf(places, ids.toggleAll)).toEqual({ place: `${todos}/model`, box: `${todos}/model` });
        expect(placeOf(places, ids.bindCompletion)).toEqual({ place: `${todos}/view`, box: `${todos}/view` });
        expect(placeOf(places, ids.listener)?.place).toBe(`${todos}/view`);
        expect(placeOf(places, ids.checked)?.place).toBe(`${todos}/elements`);
        expect(placeOf(places, ids.filter)?.place).toBe(`${todos}/model`);
        // todos has no ports.
        expect(placeOf(places, ids.fetchTodos)?.place).toBe(todos);
        expect(placeOf(places, sub)?.place).toBe(todos);
        expect(placeOf(places, `${sub}/completion`)?.place).toBe(todos);
        expect(placeOf(places, `${sub}/completion/model`)?.place).toBe(`${todos}/model`);
        // What's shown is its own place, in the layer holding it.
        expect(placeOf(places, ids.done)).toEqual({ place: ids.done, box: `${todos}/model` });
        expect(placeOf(places, ids.renderRows)).toEqual({ place: ids.renderRows, box: `${todos}/view` });
        expect(placeOf(places, todos)?.place).toBe(todos);
        expect([...expandableOf(nodes, "folder:.")]).toEqual([todos]);
    });

    it("shows an expanded feature's sub-features, each with its own collapsed", () => {
        const undo = `${sub}/completion/features/undo`;
        const nested: MapNode[] = [
            ...nodes,
            { id: `${sub}/completion/features`, kind: "folder", name: "features", parent: `${sub}/completion`, module: false, layer: false },
            { id: undo, kind: "folder", name: "undo", parent: `${sub}/completion/features`, module: false, layer: false },
            { id: `${undo}/model`, kind: "folder", name: "model", parent: undo, module: true, layer: true },
            { id: "system:undo", kind: "system", name: "undo", parent: `${undo}/model` },
        ];
        const at = (expanding: readonly string[], top = "folder:.") => shownPlacesOf(nested, "folder:.", top, new Set(expanding)).get("system:undo")?.place;
        expect(at([])).toBe(`${todos}/model`);
        expect(at([todos])).toBe(`${sub}/completion/model`);
        expect(at([todos, `${sub}/completion`])).toBe("system:undo");
        // A sub-feature's expansion shows nothing while its feature is collapsed.
        expect(at([`${sub}/completion`])).toBe(`${todos}/model`);
        expect(shownPlacesOf(nested, "folder:.", "folder:.", new Set([todos])).get(ids.toggleAll)).toEqual({ place: ids.toggleAll, box: `${sub}/completion/model` });
        expect([...expandableOf(nested, "folder:.")].sort()).toEqual([todos, `${sub}/completion`]);
        // A folder shown alone is the top: its own sub-features collapse, those of an organizing folder show.
        expect(at([], todos)).toBe(`${todos}/model`);
        expect(at([todos], todos)).toBe(`${sub}/completion/model`);
        expect(at([], sub)).toBe(`${sub}/completion/model`);
        expect(at([], `${sub}/completion`)).toBe(`${sub}/completion/model`);
        // What's outside the top shows as itself, a stub.
        expect(shownPlacesOf(nested, "folder:.", `${sub}/completion`, new Set()).get(ids.done)?.place).toBe(ids.done);
    });
});

describe("toggleFeature and placeNodes", () => {
    it("expand and collapse a feature's sub-features, keeping where each node shows", async () => {
        await using world = World.create({ [workers]: 0 });
        await world.run(loadDocument, { document: mapDocumentOf(todosDocument) });
        const at = await world.run(System.create({ readonly: true, lookup: { byId: { index: byNodeId } } }, ({ lookup }) =>
            (id: string): Entity => lookup.byId(id)?.entity ?? Entity.none));
        const read = System.create({ readonly: true }, ({ resources }) => ({ expanded: [...resources[expanded]], places: resources[shownPlaces] }));
        const toggleAll = at(`system:${app}/features/completion/model/system.toggle-all.ts#toggleAll`);
        await world.run(placeNodes);
        expect((await world.run(read)).places.get(toggleAll)?.place).toBe(at(`folder:${app}/model`));
        await world.run(toggleFeature, { entity: at(`folder:${app}`) });
        await world.run(placeNodes);
        let shown = await world.run(read);
        expect(shown.expanded).toEqual([`folder:${app}`]);
        expect(shown.places.get(toggleAll)?.place).toBe(toggleAll);
        // The root, or what isn't a feature, expands nothing.
        await world.run(toggleFeature, { entity: at("folder:.") });
        await world.run(toggleFeature, { entity: at(`folder:${app}/model`) });
        await world.run(toggleFeature, { entity: at(`folder:${app}`) });
        await world.run(placeNodes);
        shown = await world.run(read);
        expect(shown.expanded).toEqual([]);
        expect(shown.places.get(toggleAll)?.place).toBe(at(`folder:${app}/model`));
        // Shown alone, todos is the top, its sub-features collapsed.
        await world.run(focusFolder, { entity: at(`folder:${app}`) });
        await world.run(placeNodes);
        expect((await world.run(read)).places.get(toggleAll)?.place).toBe(at(`folder:${app}/model`));
    });
});
