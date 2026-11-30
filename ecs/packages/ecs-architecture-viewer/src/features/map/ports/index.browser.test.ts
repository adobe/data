// © 2026 Adobe. MIT License. See /LICENSE for details.
import { afterEach, describe, expect, it } from "vitest";
import { Entity, Plugin, System, workers, World } from "@adobe/ecs";
import { byNodeId } from "../../../model/index.js";
import { todosDocument } from "../../../test/documents/model/index.js";
import { root } from "../../../view/index.js";
import { closedLayers, expanded, focus, focusFolder, toggledFolds, toggleLayer } from "../model/index.js";
import * as MapModel from "../model/index.js";
import * as MapView from "../view/index.js";
import { plugin } from "./index.js";

const app = "features/todos";
const page = `${location.pathname}${location.search}`;

afterEach(() => {
    history.replaceState(null, "", page);
    Reflect.deleteProperty(globalThis, "architectureMap");
    document.body.replaceChildren();
});

/** Waits for a frame and the tick in it. */
const frame = (): Promise<void> => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

/** The page's query without the test runner's parameters. */
const query = (): string => location.search.split(/[?&]/).filter(pair => /^(focus|open|closed|fold)=/.test(pair)).join("&");

/** A world started as the page starts one, the document given as `map.js` gives it, once the query's view shows. */
const started = async () => {
    Reflect.set(globalThis, "architectureMap", todosDocument);
    document.body.replaceChildren(document.createElement("architecture-map"));
    const world = World.create({ [workers]: 0, [root]: document.body });
    const plugins = Plugin.start(world, [MapModel.plugin, MapView.plugin, plugin], { [root]: document.body });
    for (let wait = 0; document.querySelector("map-row") === null && wait < 100; wait++) await frame();
    await frame();
    const at = await world.run(System.create({ readonly: true, lookup: { byId: { index: byNodeId } } }, ({ lookup }) =>
        (id: string): Entity => lookup.byId(id)?.entity ?? Entity.none));
    const view = System.create({ readonly: true }, ({ resources }) => ({
        focus: resources[focus], expanded: [...resources[expanded]], closed: [...resources[closedLayers]].sort(), toggled: [...resources[toggledFolds]],
    }));
    return {
        world, at, view: () => world.run(view),
        [Symbol.asyncDispose]: async () => {
            plugins[Symbol.dispose]();
            await world.dispose();
        },
    };
};

describe("mapPorts", () => {
    it("shows the view the query names, writes the view to it as it changes, and shows it again from a new page", async () => {
        history.replaceState(null, "", `${page}${page.includes("?") ? "&" : "?"}focus=${app}&open=${app},nowhere&closed=view,elements&fold=${app}/model`);
        {
            await using map = await started();
            expect(await map.view()).toEqual({ focus: map.at(`folder:${app}`), expanded: [`folder:${app}`], closed: ["elements", "view"], toggled: [`folder:${app}/model`] });
            expect([...document.querySelectorAll(".map-layer")].map(toggle => toggle.getAttribute("aria-pressed"))).toEqual(["true", "true", "false", "false"]);
            // What names nothing is left out.
            expect(query()).toBe(`focus=${app}&open=${app}&closed=elements,view&fold=${app}/model`);
            const entries = history.length;
            await map.world.run(toggleLayer, { layer: "view" });
            await frame();
            expect(query()).toBe(`focus=${app}&open=${app}&closed=elements&fold=${app}/model`);
            expect(history.length).toBe(entries);
            // A new focus is a new entry.
            await map.world.run(focusFolder, { entity: map.at(`folder:${app}/model`) });
            await frame();
            expect(query()).toBe(`focus=${app}/model&open=${app}&closed=elements&fold=${app}/model`);
            expect(history.length).toBe(entries + 1);
        }
        await using map = await started();
        expect(await map.view()).toEqual({ focus: map.at(`folder:${app}/model`), expanded: [`folder:${app}`], closed: ["elements"], toggled: [`folder:${app}/model`] });
    });

    it("shows the view of the entry gone back or forward to", async () => {
        await using map = await started();
        expect(await map.view()).toEqual({ focus: null, expanded: [], closed: [], toggled: [] });
        history.replaceState(null, "", `${page}${page.includes("?") ? "&" : "?"}focus=${app}&closed=model`);
        dispatchEvent(new PopStateEvent("popstate"));
        await frame();
        expect(await map.view()).toEqual({ focus: map.at(`folder:${app}`), expanded: [], closed: ["model"], toggled: [] });
        expect(document.querySelector(".map-crumb:last-child")?.textContent).toBe("todos");
    });
});
