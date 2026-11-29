// © 2026 Adobe. MIT License. See /LICENSE for details.
import "../../main/view/viewer.css";
import { describe, expect, it } from "vitest";
import { Entity, System } from "@adobe/ecs";
import type { ArchitectureDocument } from "@adobe/ecs-architecture";
import { byNodeId } from "../../../model/index.js";
import { todosDocument } from "../../../test/documents/model/index.js";
import { mapWith } from "../../../test/maps/view/index.js";
import { mapView } from "../../map/view/index.js";
import { hover } from "../../related/model/index.js";
import { linksView } from "./index.js";

const app = "features/todos";

/** Each link's kind, as drawn. */
const kinds = (): string[] => [...document.querySelectorAll("svg.links:not(.front) > g")].map(group => group.getAttribute("class") ?? "").sort();

const frame = (): Promise<void> => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

const entityOf = System.create({ readonly: true, lookup: { byId: { index: byNodeId } } }, ({ lookup }) => (id: string): Entity => lookup.byId(id)?.entity ?? Entity.none);

describe("linksView", () => {
    it("draws each system's reads, writes and adds, and each listener's event and runs", async () => {
        await using _map = await mapWith(todosDocument, [mapView, linksView]);
        // addTodo adds label and done; countShown reads them and writes shown; renderRows reads them and writes a row's
        // label; todo-add and todo-delete reach their listeners, the first running addTodo.
        expect(kinds()).toEqual(["add", "add", "event", "event", "read", "read", "read", "read", "runs", "write", "write"]);
    });

    it("joins a link to its ports at 90 degrees, its ends at the ports' outer sides", async () => {
        await using _map = await mapWith(todosDocument, [mapView, linksView]);
        const path = document.querySelector("svg.links:not(.front) > g.event > .line")?.getAttribute("d") ?? "";
        const event = [...document.querySelectorAll("map-row")].find(row => row.textContent?.startsWith("todo-add :"));
        const port = event?.portAt("right").getBoundingClientRect();
        const origin = document.querySelector(".map-overlay")?.getBoundingClientRect();
        const [, x, y] = /^M(-?[\d.]+) (-?[\d.]+)/.exec(path) ?? [];
        expect(Number(x)).toBe(Math.round((port?.right ?? 0) - (origin?.left ?? 0)));
        expect(Number(y)).toBe(Math.round(((port?.top ?? 0) + (port?.bottom ?? 0)) / 2 - (origin?.top ?? 0)));
        expect(path).not.toMatch(/[CA]/);
    });

    it("marks a link from another module that a component's public trait doesn't allow", async () => {
        const renderRows = `system:${app}/view/plugin.todos-view/system.render-rows.ts#renderRows`;
        const node = todosDocument.nodes[renderRows];
        if (node?.kind !== "system") throw new Error("No renderRows.");
        // done may only be read outside its module.
        const writing: ArchitectureDocument = { ...todosDocument, nodes: { ...todosDocument.nodes, [renderRows]: { ...node, writes: [...node.writes ?? [], `component:${app}/model/component.done.ts#done`] } } };
        await using _map = await mapWith(writing, [mapView, linksView]);
        expect(kinds().filter(kind => kind.includes("violation"))).toEqual(["write violation"]);
    });

    it("draws the hovered node's links in front, and draws them again as a folder folds", async () => {
        await using map = await mapWith(todosDocument, [mapView, linksView]);
        const at = await map.world.run(entityOf);
        await map.world.run(hover, { entity: at(`system:${app}/model/system.add-todo.ts#addTodo`) });
        expect([...document.querySelectorAll("svg.front > g")].map(group => group.getAttribute("class")).sort()).toEqual(["add hot", "add hot", "runs hot"]);
        const before = document.querySelector("svg.links > g.runs > .line")?.getAttribute("d");
        const model = [...document.querySelectorAll("map-folder")].find(folder => folder.heading === "model");
        model?.summary.click();
        await frame();
        expect(document.querySelector("svg.links > g.runs > .line")?.getAttribute("d")).not.toBe(before);
        // The links of what's folded away end at the folder's heading.
        const summary = model?.summary.getBoundingClientRect();
        const origin = document.querySelector(".map-overlay")?.getBoundingClientRect();
        const end = /L(-?[\d.]+) (-?[\d.]+)$/.exec(document.querySelector("svg.links > g.runs > .line")?.getAttribute("d") ?? "");
        expect(Number(end?.[1])).toBe(Math.round((summary?.left ?? 0) - (origin?.left ?? 0)));
    });
});
