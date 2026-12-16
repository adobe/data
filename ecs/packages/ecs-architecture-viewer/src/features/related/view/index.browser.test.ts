// © 2026 Adobe. MIT License. See /LICENSE for details.
import "../../main/view/viewer.css";
import { describe, expect, it } from "vitest";
import { todosDocument } from "../../../test/documents/model/index.js";
import { mapWith } from "../../../test/maps/view/index.js";
import { MapFolder } from "../../map/elements/index.js";
import * as MapModel from "../../map/model/index.js";
import * as MapView from "../../map/view/index.js";
import * as RelatedModel from "../model/index.js";
import { plugin } from "./index.js";

/** The text of each tinted place, a folder's its heading. */
const tinted = (): string[] => [...document.querySelectorAll("[related]")].map(element => element instanceof MapFolder ? `folder ${element.heading}` : element.textContent ?? "");

/** Moves the pointer onto an element, and waits for what it relates to be tinted. */
const point = async (element: Element | null | undefined): Promise<void> => {
    element?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 20));
};

const row = (text: string): HTMLElementTagNameMap["map-row"] | undefined => [...document.querySelectorAll("map-row")].find(each => each.textContent?.startsWith(text));

describe("relatedView", () => {
    it("tints every place of what's under the pointer and of what it refers to or what refers to it", async () => {
        await using _map = await mapWith(todosDocument, [MapModel.plugin, MapView.plugin, RelatedModel.plugin, plugin]);
        await point(row("todo-add →")?.querySelector(".event"));
        expect(tinted()).toEqual(["addTodo({ label: string })", "todo-add : CustomEvent<{ label: string }>", "todo-add → addTodo({ label })", "addTodo"]);
        // A field a listener gives a system: the system's input field, and the event's field it's given.
        await point(row("todo-add →")?.partAt(4));
        expect(tinted()).toEqual(["label", "label", "label"]);
        await point(row("done :"));
        // completion's toggleAll and bindCompletion, collapsed, are hidden in todos' model and view.
        expect(tinted()).toEqual([
            "folder model", "done : boolean", "byDone : [done] sorted of label", "addTodo({ label: string })", "countShown", "Todo : label, done", "folder view", "renderRows", "addTodo",
        ]);
        // An index: what it's built from, and the systems looking it up, bindCompletion's watching hidden in todos' view.
        await point(row("byDone"));
        expect(tinted()).toEqual(["done : boolean", "label : string", "byDone : [done] sorted of label", "folder view", "renderRows"]);
        // An archetype: its components, its operations and the systems spawning it; a spawning system, the archetype.
        await point(row("Todo"));
        expect(tinted()).toEqual(["done : boolean", "label : string", "addTodo({ label: string })", "Todo : label, done", "clear", "addTodo"]);
        await point(row("addTodo("));
        expect(tinted()).toContain("Todo : label, done");
        // An elements constant: the elements it names, wherever they're shown.
        await point(row("defines")?.partAt(1));
        expect(tinted()).toEqual(["<todo-entry>", "<todo-row>", "connect", "todosElements", "<todo-entry>", "<todo-row>"]);
        document.querySelector("architecture-map")?.dispatchEvent(new MouseEvent("mouseleave"));
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(tinted()).toEqual([]);
    });

    it("tints a related row's background hot pink, a folder hiding one fainter, with no outline", async () => {
        await using _map = await mapWith(todosDocument, [MapModel.plugin, MapView.plugin, RelatedModel.plugin, plugin]);
        await point(row("done :"));
        await new Promise(resolve => setTimeout(resolve, 200));
        const done = getComputedStyle(row("done :") ?? document.body);
        expect(done.backgroundColor).toBe("rgba(255, 45, 149, 0.2)");
        expect(done.outlineStyle).toBe("none");
        const folder = [...document.querySelectorAll("map-folder[related] > details.folder")][0];
        expect(getComputedStyle(folder ?? document.body).backgroundColor).toBe("rgba(255, 45, 149, 0.08)");
        expect(row("label :")?.matches("[related]")).toBe(false);
    });
});
