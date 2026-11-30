// © 2026 Adobe. MIT License. See /LICENSE for details.
import "./viewer.css";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { todosDocument } from "../../../test/documents/model/index.js";
import { createApp } from "./function.create-app.js";
import type { App } from "./function.create-app/type.app.js";

const settle = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 30));

/** Waits until `ready` holds, or fails after a while. */
const until = async (ready: () => boolean): Promise<void> => {
    for (let tries = 0; !ready(); tries++) {
        if (tries > 200) throw new Error("Never ready.");
        await settle();
    }
};

const row = (text: string): HTMLElementTagNameMap["map-row"] | undefined => [...document.querySelectorAll("map-row")].find(each => each.textContent?.startsWith(text));

describe("the viewer", () => {
    let app: App | null = null;
    let errors: unknown[] = [];
    const logged = console.error;

    beforeEach(() => {
        errors = [];
        console.error = (...values: unknown[]) => errors.push(values);
        document.body.innerHTML = "<architecture-map></architecture-map>";
    });

    afterEach(async () => {
        await app?.dispose();
        app = null;
        Reflect.deleteProperty(globalThis, "architectureMap");
        console.error = logged;
        document.body.replaceChildren();
        expect(errors).toEqual([]);
    });

    it("draws the document a script set as globalThis.architectureMap, used as a user would", async () => {
        Reflect.set(globalThis, "architectureMap", todosDocument);
        app = createApp(document.body);
        await until(() => document.querySelectorAll("svg.links > g").length > 0);
        expect(document.querySelector("h1")?.textContent).toBe("todos-app");
        expect(document.querySelectorAll("svg.links:not(.front) > g")).toHaveLength(21);
        row("todo-add →")?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        await settle();
        expect(document.querySelectorAll("[related]")).toHaveLength(4);
        expect(document.querySelectorAll("svg.front > g")).toHaveLength(2);
        row("todo-add →")?.click();
        await settle();
        expect(document.querySelector("map-note")?.hidden).toBe(false);
        const view = [...document.querySelectorAll("map-folder")].find(folder => folder.heading === "view");
        view?.querySelector<HTMLElement>(".folder-focus")?.click();
        await settle();
        expect([...document.querySelectorAll(".map-crumb")].map(crumb => crumb.textContent)).toEqual(["todos-app", "features", "todos", "view"]);
        expect(document.querySelectorAll("map-box.outside")).toHaveLength(2);
        await settle();
        // renderRows reads label and done, looks up byDone and writes a row's label; todo-add and todo-delete reach their
        // listeners, the first running addTodo.
        expect(document.querySelectorAll("svg.links:not(.front) > g")).toHaveLength(7);
    });

    it("says how to give it a document when it has none", async () => {
        app = createApp(document.body);
        await until(() => document.querySelector(".map-message")?.textContent !== "");
        expect(document.querySelector(".map-message")?.textContent).toMatch(/map\.js/);
        expect(document.querySelectorAll("map-folder")).toHaveLength(0);
    });
});
