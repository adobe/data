// © 2026 Adobe. MIT License. See /LICENSE for details.
import "../../main/view/viewer.css";
import { describe, expect, it } from "vitest";
import { Entity, System } from "@adobe/ecs";
import { byNodeId } from "../../../model/index.js";
import { todosDocument } from "../../../test/documents/model/index.js";
import { mapWith } from "../../../test/maps/view/index.js";
import { focusFolder, toggleFeature } from "../model/index.js";
import * as MapModel from "../model/index.js";
import { plugin, places } from "./index.js";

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
        await using _map = await mapWith(todosDocument, [MapModel.plugin, plugin]);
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

    it("stacks a module's groups, each headed and by name: components, archetypes, resources, indexes, then its systems", async () => {
        await using _map = await mapWith(todosDocument, [MapModel.plugin, plugin]);
        const model = folderNamed("model");
        expect(model.querySelector(".interface > .column")).toBe(null);
        const groups = [...model.querySelectorAll(".interface > map-box")].map(box => [box.className, ...[...box.querySelectorAll("map-row")].map(row => row.textContent)]);
        expect(groups).toEqual([
            ["components", "components", "done : boolean", "label : string"],
            ["resources", "resources", "shown : number"],
            ["indexes", "indexes", "byDone : [done] sorted of label"],
            ["systems", "systems", "addTodo({ label: string })", "countShown", "moveTodo(Move)"],
            // The TypeSpace inside it, headed by its archetype's name: the archetype and its operations.
            ["archetypes", "archetypes", "Todo : label, done"],
            ["systems", "systems", "clear"],
        ]);
        const heading = model.querySelector<HTMLElementTagNameMap["map-row"]>("map-box.systems > map-row.heading");
        expect(heading?.querySelector(".group")?.textContent).toBe("systems");
        expect(heading?.left).toBe("none");
        // A row each system, ports on both sides; what its query matches is in its note.
        const systems = [...model.querySelectorAll<HTMLElementTagNameMap["map-row"]>("map-box.systems > map-row.system")];
        expect(systems.map(row => [row.left, row.right])).toEqual([["open", "open"], ["open", "open"], ["open", "open"], ["open", "open"]]);
        expect(model.querySelector("map-box.systems map-box")).toBe(null);
        const byDone = [...model.querySelectorAll("map-row")].find(row => row.textContent?.startsWith("byDone"));
        expect([byDone?.left, byDone?.right]).toEqual(["open", "open"]);
        expect(model.querySelector("map-box.components")).not.toBe(null);
        expect(model.querySelector("map-box.resources")?.textContent).toBe("resourcesshown : number");
        // An archetype's row has no ports: no link reaches it.
        const todo = model.querySelector<HTMLElementTagNameMap["map-row"]>("map-box.archetypes > map-row:not(.heading)");
        expect([todo?.left, todo?.right]).toEqual(["none", "none"]);
        expect(model.querySelector("map-box.archetypes > map-row.heading .group")?.textContent).toBe("archetypes");
        const done = [...model.querySelectorAll("map-row")].find(row => row.textContent === "done : boolean");
        // done may only be read from outside its module.
        expect([done?.left, done?.right]).toEqual(["closed", "open"]);
    });

    it("shows data its module doesn't export in its module's data, its name muted and its ports faint", async () => {
        await using map = await mapWith(todosDocument, [MapModel.plugin, plugin]);
        const at = await map.world.run(entityOf);
        await map.world.run(toggleFeature, { entity: at(`folder:${app}`) });
        await frame();
        const view = folderNamed("view", 1);
        expect(view.querySelector("map-box.resources")?.textContent).toBe("resourcessummary : string");
        const summary = view.querySelector<HTMLElementTagNameMap["map-row"]>("map-box.resources > map-row:not(.heading)");
        expect(summary?.querySelector(".private")?.textContent).toBe("summary");
        expect([summary?.left, summary?.right]).toEqual(["closed", "closed"]);
    });

    it("draws elements, plugins, their connects and listeners, each field in an event or input a place of its own", async () => {
        await using map = await mapWith(todosDocument, [MapModel.plugin, plugin]);
        expect(texts("map-box.element > map-row")).toEqual([
            "<todo-entry>", "todo-add : CustomEvent<{ label: string }>",
            "<todo-row>", "label : string", "todo-delete : CustomEvent",
        ]);
        expect(texts("map-box.connect > map-row")).toEqual([
            "connect", "defines todosElements <todo-entry> <todo-row> ", "todo-add → addTodo({ label })", "todo-delete → deleteTodo",
        ]);
        // A system the document doesn't hold shows by its name, not a place.
        expect(document.querySelector("map-box.connect > map-row:last-child span.muted:not([place])")?.textContent).toBe("deleteTodo");
        expect(texts("map-box.plugin > map-box.systems > map-row")).toEqual(["systems", "renderRows"]);
        const at = await map.world.run(entityOf);
        const placed = await map.world.run(placesOf) ?? new Map<Entity, readonly Element[]>();
        const shownAs = (id: string): string[] => (placed.get(at(id)) ?? []).map(element => element.textContent ?? "");
        expect(shownAs(`field:${app}/model/system.add-todo.ts#addTodo.label`)).toEqual(["label", "label"]);
        expect(shownAs(`field:${app}/elements/element.todo-entry.ts#TodoEntry.todo-add.label`)).toEqual(["label"]);
        expect(shownAs(`element:${app}/elements/element.todo-row.ts#TodoRow`)).toEqual(["<todo-row>", "<todo-row>"]);
        expect(shownAs(`system:${app}/model/system.add-todo.ts#addTodo`)).toEqual(["addTodo({ label: string })", "addTodo"]);
    });

    it("shows a folder alone, with what its links reach outside it on either side, and a trail back", async () => {
        await using map = await mapWith(todosDocument, [MapModel.plugin, plugin]);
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
        await using map = await mapWith(todosDocument, [MapModel.plugin, plugin]);
        const headings = (): string[] => [...document.querySelectorAll("map-folder")].map(folder => folder.heading);
        expect(headings()).toEqual(["features", "todos", "model", "1 inside", "Todo", "elements", "view", "test", "todos", "model"]);
        const todos = folderNamed("todos");
        expect([todos.expandable, todos.expanded, folderNamed("model").expandable]).toEqual([true, false, false]);
        // The model's columns leave out toggleAll, hidden in it.
        expect(texts("map-row").filter(text => text.startsWith("toggleAll"))).toEqual([]);
        todos.querySelector<HTMLElement>(".folder-expand")?.click();
        await frame();
        expect(folderNamed("todos").expanded).toBe(true);
        expect(headings()).toEqual([
            "features", "todos", "model", "1 inside", "Todo", "elements", "view", "features", "completion", "model", "elements", "view", "filter", "model", "generate", "ports",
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
        expect(headings()).toEqual(["todos", "model", "1 inside", "Todo", "elements", "view"]);
        await map.world.run(toggleFeature, { entity: at(`folder:${app}`) });
        await frame();
        expect(headings()).toContain("generate");
    });

    it("shows a caret only on what has something inside, as what's shown changes", async () => {
        await using map = await mapWith(todosDocument, [MapModel.plugin, plugin]);
        const caret = (folder: HTMLElementTagNameMap["map-folder"]): boolean => getComputedStyle(folder.summary).display === "list-item" && getComputedStyle(folder.summary).listStyleType !== "none";
        // The test feature's module holds nothing: it has no caret, and its heading doesn't open it.
        const testModel = folderNamed("model", 1);
        expect([folderNamed("model").foldable, caret(folderNamed("model"))]).toEqual([true, true]);
        expect([testModel.foldable, caret(testModel)]).toEqual([false, false]);
        testModel.summary.click();
        await frame();
        expect(folderNamed("model", 1).open).toBe(false);
        // Expanded, todos shows its sub-features, each with something inside.
        const at = await map.world.run(entityOf);
        await map.world.run(toggleFeature, { entity: at(`folder:${app}`) });
        await frame();
        expect([...document.querySelectorAll("map-folder")].filter(folder => !folder.foldable).map(folder => folder.heading)).toEqual(["model"]);
        expect(caret(folderNamed("generate"))).toBe(true);
    });

    it("opens or folds every folder of a layer from its toggle, a folder's own fold still working after", async () => {
        await using _map = await mapWith(todosDocument, [MapModel.plugin, plugin]);
        const toggles = (): string[] => [...document.querySelectorAll(".map-layer")].map(toggle => `${toggle.textContent}:${toggle.getAttribute("aria-pressed")}`);
        expect(toggles()).toEqual(["model:true", "ports:true", "elements:true", "view:true"]);
        document.querySelector<HTMLElement>(".map-layer[data-layer=view]")?.click();
        document.querySelector<HTMLElement>(".map-layer[data-layer=elements]")?.click();
        await frame();
        expect(toggles()).toEqual(["model:true", "ports:true", "elements:false", "view:false"]);
        expect([folderNamed("model").open, folderNamed("elements").open, folderNamed("view").open]).toEqual([true, false, false]);
        folderNamed("view").summary.click();
        await frame();
        expect(folderNamed("view").open).toBe(true);
        document.querySelector<HTMLElement>(".map-layer[data-layer=view]")?.click();
        await frame();
        document.querySelector<HTMLElement>(".map-layer[data-layer=view]")?.click();
        await frame();
        // Toggled again, the layer forgets the view's own fold.
        expect(folderNamed("view").open).toBe(false);
        expect(toggles()).toEqual(["model:true", "ports:true", "elements:false", "view:false"]);
    });
});
