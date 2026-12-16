// © 2026 Adobe. MIT License. See /LICENSE for details.
import "../../main/view/viewer.css";
import { describe, expect, it } from "vitest";
import { Entity, System } from "@adobe/ecs";
import type { ArchitectureDocument } from "@adobe/ecs-architecture";
import { byNodeId } from "../../../model/index.js";
import { todosDocument } from "../../../test/documents/model/index.js";
import { mapWith } from "../../../test/maps/view/index.js";
import { toggleFeature, toggleFold } from "../../map/model/index.js";
import * as MapModel from "../../map/model/index.js";
import * as MapView from "../../map/view/index.js";
import { hover } from "../../related/model/index.js";
import { plugin } from "./index.js";

const app = "features/todos";

/** Each link's kind, as drawn. */
const kinds = (): string[] => [...document.querySelectorAll("svg.links:not(.front) > g")].map(group => group.getAttribute("class") ?? "").sort();

const frame = (): Promise<void> => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

const entityOf = System.create({ readonly: true, lookup: { byId: { index: byNodeId } } }, ({ lookup }) => (id: string): Entity => lookup.byId(id)?.entity ?? Entity.none);

describe("linksView", () => {
    it("draws each system's reads, writes and adds, and each listener's event and runs", async () => {
        await using _map = await mapWith(todosDocument, [MapModel.plugin, MapView.plugin, plugin]);
        // addTodo adds label and done; countShown reads them and writes shown; renderRows reads them and writes a row's
        // label; todo-add and todo-delete reach their listeners, the first running addTodo. Of the collapsed
        // sub-features, from their layers in todos': bindCompletion reads done and writes the toggle's checked;
        // todo-toggle-all reaches its listener, which runs toggleAll; fetchTodos, in todos itself, reads filter and adds
        // label. byDone is built from done and label; renderRows looks it up and bindCompletion watches it. toggleAll
        // reading and writing done is the model's own.
        expect(kinds()).toEqual([
            "add", "add", "add", "event", "event", "event", "index", "index", "lookup", "read", "read", "read", "read", "read", "read", "runs", "runs", "watch",
            "write", "write", "write",
        ]);
    });

    it("ends a link hidden in a collapsed sub-feature on the layer showing it, drawing links sharing both ends as one", async () => {
        const completion = `${app}/features/completion`;
        const bindCompletion = `system:${completion}/view/plugin/system.bind-completion.ts#bindCompletion`;
        const bind = todosDocument.nodes[bindCompletion];
        if (bind?.kind !== "system") throw new Error("No bindCompletion.");
        const bindToggle = `system:${completion}/view/plugin/system.bind-toggle.ts#bindToggle`;
        const twice: ArchitectureDocument = { ...todosDocument, nodes: { ...todosDocument.nodes, [bindToggle]: { ...bind, name: "bindToggle", reads: [] } } };
        await using map = await mapWith(twice, [MapModel.plugin, MapView.plugin, plugin]);
        const layer = document.querySelector("map-links");
        const at = await map.world.run(entityOf);
        // bindCompletion and bindToggle both write the toggle's checked: one link from todos' view to its elements.
        const writes = (layer?.links ?? []).filter(link => link.kind === "write" && link.groups.includes(String(at(bindToggle))));
        expect(writes).toHaveLength(1);
        expect(writes[0]?.groups).toContain(String(at(bindCompletion)));
        expect(kinds().filter(kind => kind === "write")).toHaveLength(3);
        // bindCompletion reads done: the link ends on the border of todos' view, level with its heading.
        const view = [...document.querySelectorAll("map-folder")].find(folder => folder.heading === "view");
        const read = (layer?.links ?? []).find(link => link.kind === "read" && link.groups.includes(String(at(bindCompletion))));
        const end = read?.points.at(-1);
        const origin = document.querySelector(".map-overlay")?.getBoundingClientRect();
        const border = view?.firstElementChild?.getBoundingClientRect(), heading = view?.summary.getBoundingClientRect();
        expect(end?.x).toBe((border?.left ?? 0) - (origin?.left ?? 0));
        expect(end?.y).toBe(((heading?.top ?? 0) + (heading?.bottom ?? 0)) / 2 - (origin?.top ?? 0));
        // Expanded, completion's links end on its own rows, and toggleAll's on done.
        await map.world.run(toggleFeature, { entity: at(`folder:${app}`) });
        await frame();
        const toggleAll = at(`system:${completion}/model/system.toggle-all.ts#toggleAll`);
        expect((document.querySelector("map-links")?.links ?? []).filter(link => link.groups.includes(String(toggleAll))).map(link => link.kind).sort()).toEqual(["read", "runs", "write"]);
        // bindCompletion and bindToggle write summary, their plugin's own resource, as they do any other.
        const summary = at(`resource:${completion}/view/plugin/resource.summary.ts#summary`);
        const written = (document.querySelector("map-links")?.links ?? []).filter(link => link.groups.includes(String(summary)));
        expect(written.map(link => [link.kind, link.violation])).toEqual([["write", false], ["write", false]]);
    });

    it("joins a link to its ports at 90 degrees, its ends at the ports' outer sides", async () => {
        await using _map = await mapWith(todosDocument, [MapModel.plugin, MapView.plugin, plugin]);
        const path = document.querySelector("svg.links:not(.front) > g.event > .line")?.getAttribute("d") ?? "";
        const event = [...document.querySelectorAll("map-row")].find(row => row.textContent?.startsWith("todo-add :"));
        const port = event?.portAt("right").getBoundingClientRect();
        const origin = document.querySelector(".map-overlay")?.getBoundingClientRect();
        const [, x, y] = /^M(-?[\d.]+) (-?[\d.]+)/.exec(path) ?? [];
        expect(Number(x)).toBe((port?.right ?? 0) - (origin?.left ?? 0));
        expect(Number(y)).toBe(((port?.top ?? 0) + (port?.bottom ?? 0)) / 2 - (origin?.top ?? 0));
        expect(path).not.toMatch(/[CA]/);
    });

    it("marks a link from another module that a component's public trait doesn't allow", async () => {
        const renderRows = `system:${app}/view/plugin/system.render-rows.ts#renderRows`;
        const node = todosDocument.nodes[renderRows];
        if (node?.kind !== "system") throw new Error("No renderRows.");
        // done may only be read outside its module.
        const writing: ArchitectureDocument = { ...todosDocument, nodes: { ...todosDocument.nodes, [renderRows]: { ...node, writes: [...node.writes ?? [], `component:${app}/model/component.done.ts#done`] } } };
        await using _map = await mapWith(writing, [MapModel.plugin, MapView.plugin, plugin]);
        expect(kinds().filter(kind => kind.includes("violation"))).toEqual(["write violation"]);
    });

    it("draws the hovered node's links in front, and draws them again as a folder folds", async () => {
        await using map = await mapWith(todosDocument, [MapModel.plugin, MapView.plugin, plugin]);
        const at = await map.world.run(entityOf);
        await map.world.run(hover, { entity: at(`system:${app}/model/system.add-todo.ts#addTodo`) });
        expect([...document.querySelectorAll("svg.front > g")].map(group => group.getAttribute("class")).sort()).toEqual(["add hot", "add hot", "runs hot"]);
        const before = document.querySelector("svg.links > g.runs > .line")?.getAttribute("d");
        const model = [...document.querySelectorAll("map-folder")].find(folder => folder.heading === "model");
        model?.summary.click();
        await frame();
        expect(document.querySelector("svg.links > g.runs > .line")?.getAttribute("d")).not.toBe(before);
        // The links of what's folded away end at the folded module's one input port, on its left border.
        const border = model?.firstElementChild?.getBoundingClientRect();
        const origin = document.querySelector(".map-overlay")?.getBoundingClientRect();
        const end = /L(-?[\d.]+) (-?[\d.]+)$/.exec(document.querySelector("svg.links > g.runs > .line")?.getAttribute("d") ?? "");
        expect(Number(end?.[1])).toBe((border?.left ?? 0) - (origin?.left ?? 0));
    });

    it("puts a port on a module's border for each end inside it a link crosses it to, inputs left and outputs right", async () => {
        await using _map = await mapWith(todosDocument, [MapModel.plugin, MapView.plugin, plugin]);
        const origin = document.querySelector(".map-overlay")?.getBoundingClientRect() ?? new DOMRect();
        const borders = [...document.querySelectorAll("map-folder")].filter(folder => folder.open).map(folder => {
            const box = folder.firstElementChild?.getBoundingClientRect() ?? new DOMRect();
            return { left: box.left - origin.left, right: box.right - origin.left, top: box.top - origin.top, bottom: box.bottom - origin.top };
        });
        const layer = document.querySelector("map-links");
        const ports = layer?.ports ?? [];
        expect(ports.length).toBeGreaterThan(0);
        for (const port of ports) {
            expect(borders.some(box => port.x === (port.side === "left" ? box.left : box.right) && box.top <= port.y && port.y <= box.bottom), JSON.stringify([port, borders])).toBe(true);
            // Each link through a port passes through it.
            for (const index of port.links) expect(layer?.links[index]?.points.some(point => point.x === port.x && point.y === port.y), JSON.stringify([port, layer?.links[index]])).toBe(true);
        }
        // done is read outside the model: an output port on the model's right border, level with done's own, as nothing
        // is right of done in its module.
        const model = [...document.querySelectorAll("map-folder")].find(folder => folder.heading === "model")?.firstElementChild?.getBoundingClientRect();
        const done = [...document.querySelectorAll("map-row")].find(row => row.textContent === "done : boolean")?.getBoundingClientRect();
        expect(ports.some(port => port.side === "right" && port.x === (model?.right ?? 0) - origin.left && Math.abs(port.y - ((done?.top ?? 0) + (done?.height ?? 0) / 2 - origin.top)) <= 0.5), JSON.stringify(ports)).toBe(true);
        expect(document.querySelectorAll("svg.ports circle")).toHaveLength(ports.length);
    });

    it("draws what a system deletes red, from its output into the deleted component's input, and says so", async () => {
        const moveTodo = "system:features/todos/model/system.move-todo.ts#moveTodo", done = "component:features/todos/model/component.done.ts#done";
        const system = todosDocument.nodes[moveTodo];
        if (system?.kind !== "system") throw new Error("No moveTodo.");
        const deleting: ArchitectureDocument = { ...todosDocument, nodes: { ...todosDocument.nodes, [moveTodo]: { ...system, deletes: [done] } } };
        await using _map = await mapWith(deleting, [MapModel.plugin, MapView.plugin, plugin]);
        const layer = document.querySelector("map-links");
        const deleted = (layer?.links ?? []).filter(link => link.kind === "delete");
        expect(deleted.map(link => link.labels)).toEqual([["moveTodo deletes done"]]);
        const path = document.querySelector("svg.links:not(.front) > g.delete > .line");
        expect(getComputedStyle(path ?? document.body).stroke).toBe("rgb(198, 40, 40)");
        const origin = document.querySelector(".map-overlay")?.getBoundingClientRect() ?? new DOMRect();
        const row = (text: string): HTMLElementTagNameMap["map-row"] | undefined => [...document.querySelectorAll("map-row")].find(each => each.textContent?.startsWith(text));
        const input = row("done :")?.portAt("left").getBoundingClientRect(), output = row("moveTodo")?.portAt("right").getBoundingClientRect();
        const end = deleted[0]?.points.at(-1), start = deleted[0]?.points[0];
        expect(end?.x).toBe((input?.left ?? 0) - origin.left);
        expect(start?.x).toBe((output?.right ?? 0) - origin.left);
    });

    it("says what each link is: what reads, writes, adds, fires and calls what", async () => {
        await using _map = await mapWith(todosDocument, [MapModel.plugin, MapView.plugin, plugin]);
        const labels = (document.querySelector("map-links")?.links ?? []).flatMap(link => link.labels);
        expect(labels).toEqual(expect.arrayContaining([
            "countShown reads label", "countShown writes shown", "addTodo adds done",
            "todo-add fires → todos view todo-add listener", "todos view todo-add listener calls addTodo",
        ]));
    });

    it("draws a port's links in front while the pointer is on it", async () => {
        await using _map = await mapWith(todosDocument, [MapModel.plugin, MapView.plugin, plugin]);
        const layer = document.querySelector("map-links");
        const circle = document.querySelector("svg.ports circle");
        const port = layer?.ports[Number(circle instanceof SVGElement ? circle.dataset["port"] : -1)];
        circle?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        expect(layer?.front).toEqual(port?.links);
        circle?.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
        expect(layer?.front).toEqual([]);
    });

    it("leaves every output going right and enters every input going right, folded or not", async () => {
        await using map = await mapWith(todosDocument, [MapModel.plugin, MapView.plugin, plugin]);
        const check = (): void => {
            for (const path of document.querySelectorAll("svg.links:not(.front) > g > .line")) {
                const numbers = (path.getAttribute("d") ?? "").match(/-?[\d.]+/g)?.map(Number) ?? [];
                const [x0, y0, x1, y1] = numbers, [xa, ya, xb, yb] = numbers.slice(-4);
                expect(y1, path.getAttribute("d") ?? "").toBe(y0);
                expect(x1, path.getAttribute("d") ?? "").toBeGreaterThan(x0 ?? Infinity);
                expect(yb, path.getAttribute("d") ?? "").toBe(ya);
                expect(xb, path.getAttribute("d") ?? "").toBeGreaterThan(xa ?? Infinity);
            }
        };
        check();
        // The view layer folded: its links leave its one output port, on its right border, and enter the model's inputs from the left.
        const at = await map.world.run(entityOf);
        for (const folder of document.querySelectorAll("map-folder")) if (folder.heading === "view" && folder.variant === "module") folder.summary.click();
        await frame();
        check();
        const view = [...document.querySelectorAll("map-folder")].find(folder => folder.heading === "view" && folder.firstElementChild?.querySelector("map-row") !== null);
        const origin = document.querySelector(".map-overlay")?.getBoundingClientRect();
        const right = (view?.firstElementChild?.getBoundingClientRect().right ?? 0) - (origin?.left ?? 0);
        const addTodo = String(at(`system:${app}/model/system.add-todo.ts#addTodo`));
        const runs = document.querySelector("map-links")?.links.find(link => link.kind === "runs" && link.groups.includes(addTodo));
        expect(runs?.points[0]?.x).toBe(right);
    });

    describe("a module inside a module", () => {
        /** The todos' document, Todo's TypeSpace, inside its model, holding `weight`, which its `clear` and the model's `countShown` read. */
        const weight = `component:${app}/model/todo/component.weight.ts#weight`, clear = `system:${app}/model/todo/clear.ts#clear`, countShown = `system:${app}/model/system.count-shown.ts#countShown`;
        const nested = (): ArchitectureDocument => {
            const nodes = { ...todosDocument.nodes };
            const clearNode = nodes[clear], countNode = nodes[countShown];
            if (clearNode?.kind !== "system" || countNode?.kind !== "system") throw new Error("No clear or countShown.");
            nodes[weight] = { kind: "component", name: "weight", parent: `folder:${app}/model/todo`, type: "number", public: "read", exported: true, file: `${app}/model/todo/component.weight.ts`, line: 4 };
            nodes[clear] = { ...clearNode, reads: [weight] };
            nodes[countShown] = { ...countNode, reads: [...countNode.reads ?? [], weight] };
            return { ...todosDocument, nodes };
        };
        const origin = (): DOMRect => document.querySelector(".map-overlay")?.getBoundingClientRect() ?? new DOMRect();
        /** Where each port the links layer draws is, as it's drawn. */
        const ports = (): { readonly x: number; readonly y: number }[] => [...document.querySelectorAll("svg.ports circle")].map(circle => {
            const rect = circle.getBoundingClientRect();
            return { x: (rect.left + rect.right) / 2 - origin().left, y: (rect.top + rect.bottom) / 2 - origin().top };
        });

        it("draws no link between rows its fold hides, and joins the rest to the fold's border level with its heading, through a port there", async () => {
            await using map = await mapWith(nested(), [MapModel.plugin, MapView.plugin, plugin]);
            const at = await map.world.run(entityOf);
            const links = document.querySelector("map-links")?.links ?? [];
            expect(links.filter(link => link.groups.includes(String(at(clear))))).toEqual([]);
            const read = links.find(link => link.kind === "read" && link.groups.includes(String(at(countShown))) && link.groups.includes(String(at(weight))));
            const fold = [...document.querySelectorAll("map-folder")].find(folder => folder.variant === "modules");
            const border = fold?.firstElementChild?.getBoundingClientRect(), heading = fold?.summary.getBoundingClientRect();
            const start = read?.points[0];
            expect(start?.x).toBeCloseTo((border?.right ?? 0) - origin().left, 3);
            expect(start?.y).toBeCloseTo(((heading?.top ?? 0) + (heading?.bottom ?? 0)) / 2 - origin().top, 3);
            expect(ports().some(port => Math.hypot(port.x - (start?.x ?? 0), port.y - (start?.y ?? 0)) < 0.5)).toBe(true);
        });

        it("sits as far in as its module's interface, leaving the gutter its links run in clear", async () => {
            await using _map = await mapWith(nested(), [MapModel.plugin, MapView.plugin, plugin]);
            const model = [...document.querySelectorAll("map-folder")].find(folder => folder.heading === "model");
            const fold = [...document.querySelectorAll("map-folder")].find(folder => folder.variant === "modules");
            const interfaceBox = model?.body.querySelector(":scope > .interface")?.getBoundingClientRect();
            const foldBox = fold?.firstElementChild?.getBoundingClientRect(), host = fold?.getBoundingClientRect();
            expect([foldBox?.left, foldBox?.right]).toEqual([interfaceBox?.left, interfaceBox?.right]);
            expect([host?.left, host?.right]).toEqual([foldBox?.left, foldBox?.right]);
        });

        it("joins a link to the row inside it once its fold opens", async () => {
            await using map = await mapWith(nested(), [MapModel.plugin, MapView.plugin, plugin]);
            const at = await map.world.run(entityOf);
            await map.world.run(toggleFold, { entity: at(`folder:${app}/model`), inside: true });
            await frame();
            const links = document.querySelector("map-links")?.links ?? [];
            const read = links.find(link => link.kind === "read" && link.groups.includes(String(at(clear))));
            const row = [...document.querySelectorAll("map-row")].find(each => each.textContent?.startsWith("weight"));
            const port = row?.portAt("right").getBoundingClientRect();
            expect(read?.points[0]?.x).toBeCloseTo((port?.right ?? 0) - origin().left, 3);
        });
    });
});
