// © 2026 Adobe. MIT License. See /LICENSE for details.
import "../../main/view/viewer.css";
import { afterEach, describe, expect, it } from "vitest";
import { define } from "../../../view/index.js";
import { mapElements } from "./index.js";

define(mapElements);

afterEach(() => {
    document.body.replaceChildren();
});

/** The events of `types` reaching the body, each with the element it was dispatched from. */
const recorded = (...types: (keyof HTMLElementEventMap)[]): { readonly type: string; readonly target: EventTarget | null }[] => {
    const seen: { readonly type: string; readonly target: EventTarget | null }[] = [];
    for (const type of types) document.body.addEventListener(type, event => seen.push({ type, target: event.target }));
    return seen;
};

const row = (parts: HTMLElementTagNameMap["map-row"]["parts"], variant: HTMLElementTagNameMap["map-row"]["variant"] = "declaration"): HTMLElementTagNameMap["map-row"] => {
    const element = document.createElement("map-row");
    element.variant = variant;
    element.parts = parts;
    return element;
};

describe("architecture-map", () => {
    it("shows its heading, its message and its trail, each crumb a button but the last", () => {
        const map = document.body.appendChild(document.createElement("architecture-map"));
        map.heading = "app";
        map.message = "Nothing yet.";
        expect(map.querySelector("h1")?.textContent).toBe("app");
        expect(map.querySelector(".map-message")?.textContent).toBe("Nothing yet.");
        expect(map.querySelector<HTMLElement>(".map-trail")?.hidden).toBe(true);
        map.trail = ["app", "features", "todos"];
        expect([...map.querySelectorAll(".map-crumb")].map(crumb => crumb.textContent)).toEqual(["app", "features", "todos"]);
        expect(map.crumbAt(2)).toBeInstanceOf(HTMLButtonElement);
        expect(map.crumbAt(2)?.matches(":disabled")).toBe(true);
        expect(map.crumbAt(3)).toBe(null);
        map.message = "";
        expect(map.querySelector<HTMLElement>(".map-message")?.hidden).toBe(true);
    });

    it("dispatches map-hover from each place the pointer enters, and from itself as it leaves them", () => {
        const map = document.body.appendChild(document.createElement("architecture-map"));
        const done = map.content.appendChild(row([{ text: "done", style: "name" }, { text: "label", place: true }]));
        const seen = recorded("map-hover");
        done.firstElementChild?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        // Still within the same place: nothing new.
        done.querySelector(".name")?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        const label = done.partAt(1);
        label?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        map.dispatchEvent(new MouseEvent("mouseleave"));
        expect(seen).toEqual([{ type: "map-hover", target: done }, { type: "map-hover", target: label }, { type: "map-hover", target: map }]);
        expect(map.hoveredPlace).toBe(null);
    });

    it("dispatches map-pin from the place clicked, or from itself for a click on none, and map-crumb from a crumb", () => {
        const map = document.body.appendChild(document.createElement("architecture-map"));
        map.trail = ["app", "features"];
        const done = map.content.appendChild(row([{ text: "done" }]));
        const seen = recorded("map-pin", "map-crumb");
        done.click();
        expect(map.pickedPlace).toBe(done);
        map.content.click();
        map.crumbAt(0)?.click();
        expect(seen).toEqual([{ type: "map-pin", target: done }, { type: "map-pin", target: map }, { type: "map-crumb", target: map.crumbAt(0) }]);
    });
});

describe("architecture-map's layers", () => {
    it("shows a toggle per layer, pressed while open, each dispatching layer-toggle with its name, not map-pin", () => {
        const map = document.body.appendChild(document.createElement("architecture-map"));
        expect(map.querySelector<HTMLElement>(".map-layers")?.hidden).toBe(true);
        map.layers = [{ name: "model", open: true }, { name: "view", open: false }];
        const toggles = [...map.querySelectorAll<HTMLButtonElement>(".map-layer")];
        expect(toggles.map(toggle => [toggle.textContent, toggle.getAttribute("aria-pressed")])).toEqual([["model", "true"], ["view", "false"]]);
        const layers: string[] = [];
        map.addEventListener("layer-toggle", event => layers.push(event.detail.layer));
        const seen = recorded("map-pin");
        toggles[1]?.click();
        expect(layers).toEqual(["view"]);
        expect(seen).toEqual([]);
    });
});

describe("map-folder", () => {
    it("opens and folds, holding what it's given, and dispatches folder-toggle only for a user's toggle", async () => {
        const folder = document.body.appendChild(document.createElement("map-folder"));
        folder.heading = "model";
        folder.variant = "module";
        folder.body.append("inside");
        const seen = recorded("folder-toggle");
        folder.open = true;
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(folder.querySelector("details")?.open).toBe(true);
        expect(folder.querySelector("details")?.className).toBe("folder module");
        expect(seen).toEqual([]);
        folder.summary.click();
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(folder.open).toBe(false);
        expect(seen).toEqual([{ type: "folder-toggle", target: folder }]);
    });

    it("neither opens nor folds while it isn't foldable", async () => {
        const folder = document.body.appendChild(document.createElement("map-folder"));
        expect(folder.foldable).toBe(true);
        folder.foldable = false;
        const seen = recorded("folder-toggle");
        folder.summary.click();
        await new Promise(resolve => setTimeout(resolve, 20));
        expect([folder.open, folder.summary.classList.contains("unfoldable")]).toEqual([false, true]);
        expect(seen).toEqual([]);
        folder.foldable = true;
        folder.summary.click();
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(folder.open).toBe(true);
    });

    it("dispatches folder-focus from its heading's button while focusable, without folding", async () => {
        const folder = document.body.appendChild(document.createElement("map-folder"));
        folder.open = true;
        expect(folder.focusable).toBe(false);
        folder.focusable = true;
        const seen = recorded("folder-focus", "folder-toggle");
        folder.querySelector<HTMLButtonElement>(".folder-focus")?.click();
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(folder.open).toBe(true);
        expect(seen).toEqual([{ type: "folder-focus", target: folder }]);
    });
});

describe("map-row and map-box", () => {
    it("show a row's parts in their styles, its places and its ports", () => {
        const box = document.body.appendChild(document.createElement("map-box"));
        box.variant = "systems";
        expect(box.classList.contains("systems")).toBe(true);
        const line = box.appendChild(row([{ text: "addTodo", style: "name" }, { text: "label", style: "input", place: true }, { text: ": string" }], "system"));
        line.left = "open";
        line.right = "closed";
        expect(line.textContent).toBe("addTodolabel: string");
        expect(line.hasAttribute("place")).toBe(true);
        expect(line.partAt(0)?.className).toBe("name");
        expect(line.partAt(1)?.hasAttribute("place")).toBe(true);
        expect(line.partAt(3)).toBe(null);
        expect(line.portAt("left").className).toBe("port left open");
        expect(line.portAt("right").className).toBe("port right closed");
        line.parts = [{ text: "renamed" }];
        expect(line.textContent).toBe("renamed");
        expect(line.firstElementChild).toBe(line.portAt("left"));
        expect(line.lastElementChild).toBe(line.portAt("right"));
        expect(row([{ text: "defines" }], "text").hasAttribute("place")).toBe(false);
    });

    it("stripe every other row of a box listing rows with ports, from the first under its heading, across the box", () => {
        const box = document.body.appendChild(document.createElement("map-box"));
        box.variant = "element";
        const lines = [row([{ text: "<todo-list>", style: "tag" }], "heading"), ...["create", "overscan", "count", "todo-move : CustomEvent<{ item: HTMLElement }>"]
            .map(text => row([{ text, style: "name" }], "declaration"))];
        box.append(...lines);
        const striped = lines.map(line => getComputedStyle(line).backgroundColor !== "rgba(0, 0, 0, 0)");
        expect(striped).toEqual([false, true, false, true, false]);
        // Across the box's padding, to its border: the row's own width, and as far again each side.
        expect(getComputedStyle(lines[1] ?? box).boxShadow).toContain("-8px 0px 0px");
        expect(lines[1]?.getBoundingClientRect().width).toBe(lines[2]?.getBoundingClientRect().width);
        const systems = document.body.appendChild(document.createElement("map-box"));
        systems.variant = "systems";
        const rows = [row([{ text: "systems", style: "group" }], "heading"), row([{ text: "a" }], "system"), row([{ text: "b" }], "system")];
        systems.append(...rows);
        expect(rows.map(line => getComputedStyle(line).backgroundColor !== "rgba(0, 0, 0, 0)")).toEqual([false, true, false]);
    });

    it("stripe a connect's rows as any box listing rows with ports", () => {
        const box = document.body.appendChild(document.createElement("map-box"));
        box.variant = "connect";
        const lines = [row([{ text: "connect", style: "tag" }], "heading"), ...["defines todosElements", "todo-add → addTodo", "todo-edit → editTodo"]
            .map(text => row([{ text, style: "name" }], "declaration"))];
        box.append(...lines);
        expect(lines.map(line => getComputedStyle(line).backgroundColor !== "rgba(0, 0, 0, 0)")).toEqual([false, true, false, true]);
    });
});
