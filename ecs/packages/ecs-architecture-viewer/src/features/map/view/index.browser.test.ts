// © 2026 Adobe. MIT License. See /LICENSE for details.
import "../../main/view/viewer.css";
import { describe, expect, it } from "vitest";
import { Entity, System } from "@adobe/ecs";
import { byNodeId } from "../../../model/index.js";
import { todosDocument } from "../../../test/documents/model/index.js";
import { mapWith } from "../../../test/maps/view/index.js";
import { focusFolder, mapModel, toggleFeature } from "../model/index.js";
import { mapView, places } from "./index.js";

const app = "features/todos";

/** The text of each element `selector` finds. */
const texts = (selector: string): string[] => [...document.querySelectorAll(selector)].map(element => element.textContent ?? "");

/** A folder's element by its heading. */
const folderNamed = (heading: string, index = 0): HTMLElementTagNameMap["map-folder"] => {
    const found = [...document.querySelectorAll("map-folder")].filter(folder => folder.heading === heading)[index];
    if (found === undefined) throw new Error(`No folder ${heading}.`);
    return found;
};

const entityOf = System.create({ readonly: true, lookup: { byId: { index: byNodeId } } }, ({ lookup }) => (id: string): Entity => lookup.byId(id)?.entity ?? Entity.none);
const placesOf = System.create({ readonly: true, resources: { is: [places] } }, ({ resources }) => resources[places]);

/** Waits for the next frame, after which a tick has drawn what the runs before it changed. */
const frame = (): Promise<void> => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

describe("mapView", () => {
    it("draws the root's folders in order, a feature's layers stacked, groups open and modules open where they show anything", async () => {
        await using _map = await mapWith(todosDocument, [mapModel, mapView]);
        expect(document.querySelector("h1")?.textContent).toBe("todos-app");
        const top = document.querySelector(".map-content > .folders");
        expect([...top?.children ?? []].map(child => child.localName === "map-folder" ? child.querySelector(".folder-name")?.textContent : child.className)).toEqual(["features", "test"]);
        expect(texts(".layers > map-folder > details > summary > .folder-name")).toEqual(["model", "elements", "view", "model"]);
        expect(folderNamed("features").open).toBe(true);
        expect(folderNamed("model").open).toBe(true);
        // The test feature's module shows nothing of its own.
        expect(folderNamed("model", 1).open).toBe(false);
        expect(folderNamed("model").variant).toBe("module");
        expect(folderNamed("features").variant).toBe("group");
    });

    it("lays a module's data out as data flows, components over resources, systems under what they compute", async () => {
        await using _map = await mapWith(todosDocument, [mapModel, mapView]);
        const model = folderNamed("model");
        const columns = [...model.querySelectorAll(".interface > .column")].map(column => [...column.querySelectorAll("map-row")].map(row => row.textContent));
        // countShown reads label and done, so shown, which it writes, is right of them.
        expect(columns).toEqual([
            ["label : string", "done : boolean"], ["addTodo({ label: string })", "moveTodo(Move)"],
            ["shown : number"], ["countShown [label, done]"],
        ]);
        expect(model.querySelector("map-box.components")).not.toBe(null);
        expect(model.querySelector("map-box.resources")?.textContent).toBe("shown : number");
        const done = [...model.querySelectorAll("map-row")].find(row => row.textContent === "done : boolean");
        // done may only be read from outside its module.
        expect([done?.left, done?.right]).toEqual(["closed", "open"]);
    });

    it("draws elements, plugins, their connects and listeners, each field in an event or input a place of its own", async () => {
        await using map = await mapWith(todosDocument, [mapModel, mapView]);
        expect(texts("map-box.element > map-row")).toEqual([
            "<todo-entry>", "todo-add : CustomEvent<{ label: string }>",
            "<todo-row>", "label : string", "todo-delete : CustomEvent",
        ]);
        expect(texts("map-box.connect > map-row")).toEqual([
            "connect", "defines todosElements <todo-entry> <todo-row> ", "todo-add → addTodo({ label })", "todo-delete → deleteTodo",
        ]);
        // A system the document doesn't hold shows by its name, not a place.
        expect(document.querySelector("map-box.connect > map-row:last-child span.muted:not([place])")?.textContent).toBe("deleteTodo");
        expect(texts("map-box.plugin > map-box.system > map-row")).toEqual(["renderRows"]);
        const at = await map.world.run(entityOf);
        const placed = await map.world.run(placesOf) ?? new Map<Entity, readonly Element[]>();
        const shownAs = (id: string): string[] => (placed.get(at(id)) ?? []).map(element => element.textContent ?? "");
        expect(shownAs(`field:${app}/model/system.add-todo.ts#addTodo.label`)).toEqual(["label", "label"]);
        expect(shownAs(`field:${app}/elements/element.todo-entry.ts#TodoEntry.todo-add.label`)).toEqual(["label"]);
        expect(shownAs(`element:${app}/elements/element.todo-row.ts#TodoRow`)).toEqual(["<todo-row>", "<todo-row>"]);
        expect(shownAs(`system:${app}/model/system.add-todo.ts#addTodo`)).toEqual(["addTodo({ label: string })", "addTodo"]);
    });

    it("shows a folder alone, with what its links reach outside it on either side, and a trail back", async () => {
        await using map = await mapWith(todosDocument, [mapModel, mapView]);
        const at = await map.world.run(entityOf);
        await map.world.run(focusFolder, { entity: at(`folder:${app}/model`) });
        await frame();
        expect(texts(".map-crumb")).toEqual(["todos-app", "features", "todos", "model"]);
        expect(texts("map-box.outside > map-row")).toEqual([
            "from outside", `todo-add in ${app}/view`, `toggleAll in ${app}/features/completion/model`, `fetchTodos in ${app}/features/generate/ports`,
            "to outside", `renderRows in ${app}/view`, `bindCompletion in ${app}/features/completion/view`,
        ]);
        expect(texts(".map-content > .folders > .layers > map-folder > details > summary > .folder-name")).toEqual(["model"]);
        document.querySelectorAll<HTMLElement>(".map-crumb")[1]?.click();
        await frame();
        expect(texts(".map-crumb")).toEqual(["todos-app", "features"]);
        expect(texts(".map-content > .folders > map-folder > details > summary > .folder-name")).toEqual(["features"]);
        document.querySelectorAll<HTMLElement>(".map-crumb")[0]?.click();
        await frame();
        expect(texts(".map-crumb")).toEqual([]);
        // A folder's button shows it alone.
        folderNamed("elements").querySelector<HTMLElement>(".folder-focus")?.click();
        await frame();
        expect(texts(".map-crumb").at(-1)).toBe("elements");
    });

    it("shows a feature's layers, its sub-features only once its button expands them", async () => {
        await using map = await mapWith(todosDocument, [mapModel, mapView]);
        const headings = (): string[] => [...document.querySelectorAll("map-folder")].map(folder => folder.heading);
        expect(headings()).toEqual(["features", "todos", "model", "elements", "view", "test", "todos", "model"]);
        const todos = folderNamed("todos");
        expect([todos.expandable, todos.expanded, folderNamed("model").expandable]).toEqual([true, false, false]);
        // The model's columns leave out toggleAll, hidden in it.
        expect(texts("map-row").filter(text => text.startsWith("toggleAll"))).toEqual([]);
        todos.querySelector<HTMLElement>(".folder-expand")?.click();
        await frame();
        expect(folderNamed("todos").expanded).toBe(true);
        expect(headings()).toEqual([
            "features", "todos", "model", "elements", "view", "features", "completion", "model", "elements", "view", "filter", "model", "generate", "ports",
            "test", "todos", "model",
        ]);
        expect(texts("map-row").filter(text => text.startsWith("toggleAll"))).toEqual(["toggleAll"]);
        folderNamed("todos").querySelector<HTMLElement>(".folder-expand")?.click();
        await frame();
        expect(headings()).not.toContain("completion");
        // Shown alone, todos is the top, its sub-features collapsed until expanded.
        const at = await map.world.run(entityOf);
        await map.world.run(focusFolder, { entity: at(`folder:${app}`) });
        await frame();
        expect(headings()).toEqual(["todos", "model", "elements", "view"]);
        await map.world.run(toggleFeature, { entity: at(`folder:${app}`) });
        await frame();
        expect(headings()).toContain("generate");
    });
});
