// © 2026 Adobe. MIT License. See /LICENSE for details.
import "../../main/view/viewer.css";
import { describe, expect, it } from "vitest";
import { todosDocument } from "../../../test/documents/model/index.js";
import { mapWith } from "../../../test/maps/view/index.js";
import { MapFolder } from "../../map/elements/index.js";
import * as MapModel from "../../map/model/index.js";
import * as MapView from "../../map/view/index.js";
import { plugin } from "./index.js";

/** The text of each outlined place, a folder's its heading. */
const outlined = (): string[] => [...document.querySelectorAll("[related]")].map(element => element instanceof MapFolder ? `folder ${element.heading}` : element.textContent ?? "");

/** Moves the pointer onto an element, and waits for what it relates to be outlined. */
const point = async (element: Element | null | undefined): Promise<void> => {
    element?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 20));
};

const row = (text: string): HTMLElementTagNameMap["map-row"] | undefined => [...document.querySelectorAll("map-row")].find(each => each.textContent?.startsWith(text));

describe("relatedView", () => {
    it("outlines every place of what's under the pointer and of what it refers to or what refers to it", async () => {
        await using _map = await mapWith(todosDocument, [MapModel.plugin, MapView.plugin, plugin]);
        await point(row("todo-add →")?.querySelector(".event"));
        expect(outlined()).toEqual(["addTodo({ label: string })", "todo-add : CustomEvent<{ label: string }>", "todo-add → addTodo({ label })", "addTodo"]);
        // A field a listener gives a system: the system's input field, and the event's field it's given.
        await point(row("todo-add →")?.partAt(4));
        expect(outlined()).toEqual(["label", "label", "label"]);
        await point(row("done :"));
        // completion's toggleAll and bindCompletion, collapsed, are hidden in todos' model and view.
        expect(outlined()).toEqual([
            "folder model", "done : boolean", "Todo : label, done", "byDone : [done] sorted of label", "addTodo({ label: string })", "countShown", "folder view", "renderRows", "addTodo",
        ]);
        // An index: what it's built from, and the systems looking it up, bindCompletion's watching hidden in todos' view.
        await point(row("byDone"));
        expect(outlined()).toEqual(["done : boolean", "label : string", "byDone : [done] sorted of label", "folder view", "renderRows"]);
        // An archetype: its components and the systems spawning it; a spawning system, the archetype.
        await point(row("Todo"));
        expect(outlined()).toEqual(["done : boolean", "label : string", "Todo : label, done", "addTodo({ label: string })", "addTodo"]);
        await point(row("addTodo("));
        expect(outlined()).toContain("Todo : label, done");
        // An elements constant: the elements it names, wherever they're shown.
        await point(row("defines")?.partAt(1));
        expect(outlined()).toEqual(["<todo-entry>", "<todo-row>", "connect", "todosElements", "<todo-entry>", "<todo-row>"]);
        document.querySelector("architecture-map")?.dispatchEvent(new MouseEvent("mouseleave"));
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(outlined()).toEqual([]);
    });
});
