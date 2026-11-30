// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Entity, System, workers, World } from "@adobe/ecs";
import { byNodeId, loadDocument, type MapNode, mapDocumentOf } from "../../../model/index.js";
import { todosDocument } from "../../../test/documents/model/index.js";
import {
    closedLayers, columnsOf, expandableOf, expanded, focus, focusFolder, foldFolders, folds, layersOf, outsideOf, placeNodes, showView, shownPlaces, subtreeOf,
    systemColumn, toggledFolds, toggleFeature, toggleFold, toggleLayer,
} from "./index.js";
import { foldsOf } from "./system.fold-folders/function.folds-of.js";
import { shownPlacesOf } from "./system.place-nodes/function.shown-places-of.js";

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

    it("put an index right of what it's keyed by and matches, and a system looking it up under it", () => {
        const index: MapNode = { id: "byA", kind: "index", name: "byA", key: ["b"], query: { with: ["a"], not: [] } };
        const lookingUp: MapNode = { id: "reader", kind: "system", name: "reader", lookups: [{ index: "byA", changed: true }] };
        const columns = columnsOf([...["a", "b", "c"].map(declaration), index], [system("ab", { reads: ["a"], writes: ["b"] }), { ...lookingUp, id: "writer", writes: ["c"] }]);
        expect(Object.fromEntries(columns)).toEqual({ a: 0, b: 1, c: 3, byA: 2 });
        expect(systemColumn(lookingUp, columns)).toBe(2);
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
            `folder:${app}/model`, `index:${app}/model/index.by-done.ts#byDone`, `resource:${app}/model/resource.shown.ts#shown`, `system:${app}/model/system.add-todo.ts#addTodo`, `system:${app}/model/system.count-shown.ts#countShown`,
            `system:${app}/model/system.move-todo.ts#moveTodo`,
        ]);
        // A listener outside runs addTodo, toggleAll writes done and fetchTodos adds label; renderRows and bindCompletion read
        // them and look up byDone.
        expect(outsideOf(nodes, model)).toEqual({
            before: [
                `listener:${app}/view/plugin.todos-view.ts#todosView.todo-add`, `system:${app}/features/completion/model/system.toggle-all.ts#toggleAll`,
                `system:${app}/features/generate/ports/system.fetch-todos.ts#fetchTodos`,
            ],
            after: [`system:${app}/view/plugin.todos-view/system.render-rows.ts#renderRows`, `system:${app}/features/completion/view/plugin.completion-view/system.bind-completion.ts#bindCompletion`],
        });
        // The view reads the model's data, looks up its index, writes a row's label, and hears an entry's and a row's events.
        expect(outsideOf(nodes, subtreeOf(nodes, `folder:${app}/view`))).toEqual({
            before: [
                `component:${app}/model/component.label.ts#label`, `component:${app}/model/component.done.ts#done`, `index:${app}/model/index.by-done.ts#byDone`,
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

describe("foldsOf and layersOf", () => {
    it("fold only what has something inside, groups and modules showing their own open, the modules inside one folded", () => {
        const shown = foldsOf(nodes, new Set(), new Set(), new Set());
        expect(shown.get(`folder:${app}`)).toEqual({ foldable: true, open: true, layer: null });
        expect(shown.get(`folder:${app}/model`)).toEqual({ foldable: true, open: true, layer: "model" });
        // The test feature's module holds a module, but nothing of its own.
        expect(shown.get("folder:test/todos/model")).toEqual({ foldable: false, open: false, layer: "model" });
        const empty: MapNode[] = [
            { id: "folder:.", kind: "folder", name: "." },
            { id: "folder:a", kind: "folder", name: "a", parent: "folder:.", module: true },
            { id: "folder:a/b", kind: "folder", name: "b", parent: "folder:a", module: true },
            { id: "folder:g", kind: "folder", name: "g", parent: "folder:." },
        ];
        const bare = foldsOf(empty, new Set(), new Set(), new Set());
        expect(bare.get("folder:a")).toEqual({ foldable: true, open: false, layer: null });
        expect(bare.get("folder:a/*")).toEqual({ foldable: true, open: false, layer: null });
        expect(bare.get("folder:a/b")).toEqual({ foldable: false, open: false, layer: null });
        expect(bare.get("folder:g")).toEqual({ foldable: false, open: false, layer: null });
        // With its inner module hidden, a module with nothing of its own has nothing to open.
        const hidden = foldsOf(empty, new Set(["folder:a/b"]), new Set(), new Set());
        expect(hidden.get("folder:a")?.foldable).toBe(false);
        expect(hidden.has("folder:a/*")).toBe(false);
    });

    it("fold a closed layer's folders, a toggled fold showing the opposite", () => {
        const shown = foldsOf(nodes, new Set(), new Set(["model"]), new Set([`folder:${app}/view`, `folder:${app}/features/completion/model`]));
        expect(shown.get(`folder:${app}/model`)?.open).toBe(false);
        expect(shown.get(`folder:${app}/features/completion/model`)?.open).toBe(true);
        expect(shown.get(`folder:${app}/view`)?.open).toBe(false);
        expect(shown.get(`folder:${app}/elements`)?.open).toBe(true);
    });

    it("list the layers, the standard's in order", () => {
        expect(layersOf(nodes)).toEqual(["model", "ports", "elements", "view"]);
        expect(layersOf([{ id: "a", kind: "folder", name: "zeta", layer: true }, { id: "b", kind: "folder", name: "view", layer: true }, { id: "c", kind: "folder", name: "alpha", layer: true }])).toEqual(["view", "alpha", "zeta"]);
    });
});

describe("toggleLayer, toggleFold and showView", () => {
    const start = async () => {
        const world = World.create({ [workers]: 0 });
        await world.run(loadDocument, { document: mapDocumentOf(todosDocument) });
        const at = await world.run(System.create({ readonly: true, lookup: { byId: { index: byNodeId } } }, ({ lookup }) =>
            (id: string): Entity => lookup.byId(id)?.entity ?? Entity.none));
        const settle = async () => {
            await world.run(placeNodes);
            await world.run(foldFolders);
        };
        const read = System.create({ readonly: true }, ({ resources }) => ({
            focus: resources[focus], expanded: [...resources[expanded]], closed: [...resources[closedLayers]], toggled: [...resources[toggledFolds]], folds: resources[folds],
        }));
        await settle();
        return { world, at, settle, read: () => world.run(read) };
    };

    it("close a layer's folders at once, a fold toggled after, a layer's toggle forgetting its folds", async () => {
        const { world, at, settle, read } = await start();
        await using _world = world;
        await world.run(toggleLayer, { layer: "view" });
        await settle();
        expect((await read()).folds.get(`folder:${app}/view`)?.open).toBe(false);
        await world.run(toggleFold, { entity: at(`folder:${app}/view`), inside: false });
        await world.run(toggleFold, { entity: at(`folder:${app}/model`), inside: false });
        await settle();
        let shown = await read();
        expect(shown.toggled.sort()).toEqual([`folder:${app}/model`, `folder:${app}/view`]);
        expect(shown.folds.get(`folder:${app}/view`)?.open).toBe(true);
        expect(shown.folds.get(`folder:${app}/model`)?.open).toBe(false);
        // A fold with nothing inside doesn't toggle.
        await world.run(toggleFold, { entity: at("folder:test/todos/model"), inside: false });
        await world.run(toggleLayer, { layer: "view" });
        await settle();
        shown = await read();
        expect(shown.closed).toEqual([]);
        expect(shown.toggled).toEqual([`folder:${app}/model`]);
        expect(shown.folds.get(`folder:${app}/view`)?.open).toBe(true);
    });

    it("show a view by ids, leaving out what the document doesn't hold", async () => {
        const { world, at, settle, read } = await start();
        await using _world = world;
        await world.run(showView, {
            focus: `folder:${app}`, expanded: [`folder:${app}`, "folder:nowhere", `folder:${app}/model`],
            closed: ["view", "nothing"], toggled: [`folder:${app}/model`, `folder:${app}/model/*`, "folder:gone"],
        });
        await settle();
        const shown = await read();
        expect(shown.focus).toBe(at(`folder:${app}`));
        expect(shown.expanded).toEqual([`folder:${app}`]);
        expect(shown.closed).toEqual(["view"]);
        expect(shown.toggled).toEqual([`folder:${app}/model`]);
        await world.run(showView, { focus: "folder:.", expanded: [], closed: [], toggled: [] });
        expect((await read()).focus).toBe(null);
    });
});
