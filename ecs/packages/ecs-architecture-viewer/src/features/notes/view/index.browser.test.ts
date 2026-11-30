// © 2026 Adobe. MIT License. See /LICENSE for details.
import "../../main/view/viewer.css";
import { describe, expect, it } from "vitest";
import type { ArchitectureDocument } from "@adobe/ecs-architecture";
import { todosDocument } from "../../../test/documents/model/index.js";
import { mapWith } from "../../../test/maps/view/index.js";
import * as MapModel from "../../map/model/index.js";
import * as MapView from "../../map/view/index.js";
import * as RelatedView from "../../related/view/index.js";
import { plugin } from "./index.js";

const row = (text: string): HTMLElementTagNameMap["map-row"] | undefined => [...document.querySelectorAll("map-row")].find(each => each.textContent?.startsWith(text));
const settle = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 20));
/** Long enough for the pointer resting on a name to show its tip. */
const rest = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 500));
const over = (target: Element | null | undefined): void => void target?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
const tip = (): HTMLElementTagNameMap["map-tip"] | null => document.querySelector("map-tip");
const note = (): HTMLElementTagNameMap["map-note"] | null => document.querySelector("map-note");

describe("notesView", () => {
    it("shows a node's doc comment beside it once the pointer rests on its name, slightly translucent, never under the pointer", async () => {
        await using _map = await mapWith(todosDocument, [MapModel.plugin, MapView.plugin, RelatedView.plugin, plugin]);
        const done = row("done :");
        // Its port, its type and its row are no name: hovering them tints what's related at once, but shows no tip.
        for (const target of [done?.portAt("right"), done?.partAt(2), done]) {
            target?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
            await rest();
            expect(tip()?.hidden).toBe(true);
            expect(done?.hasAttribute("related")).toBe(true);
        }
        over(done?.partAt(0));
        await settle();
        expect(tip()?.hidden).toBe(true);
        await rest();
        expect(tip()?.hidden).toBe(false);
        expect(tip()?.querySelector("div")?.textContent).toBe("Whether a todo is done.");
        expect(tip()?.getBoundingClientRect().left).toBeGreaterThan(done?.getBoundingClientRect().right ?? Infinity);
        const style = getComputedStyle(tip() ?? document.body);
        expect(Number(style.opacity)).toBeCloseTo(0.88);
        expect(style.pointerEvents).toBe("none");
        // Moving on to another name shows its tip at once; off every name, none.
        over(row("label :")?.partAt(0));
        await settle();
        expect(tip()?.querySelector("div")?.textContent).toBe("A todo's text.");
        over(row("label :")?.partAt(2));
        await settle();
        expect(tip()?.hidden).toBe(true);
        over(done?.partAt(0));
        await settle();
        expect(tip()?.hidden).toBe(false);
        // A field has no doc comment.
        over(row("todo-add →")?.partAt(4));
        await settle();
        expect(tip()?.hidden).toBe(true);
    });

    it("shows the object type a named type stands for, expanded, under the doc comment", async () => {
        await using _map = await mapWith(todosDocument, [MapModel.plugin, MapView.plugin, RelatedView.plugin, plugin]);
        over(row("moveTodo")?.partAt(0));
        await rest();
        expect(tip()?.hidden).toBe(false);
        expect(tip()?.querySelector("div")?.textContent).toBe("Moves a todo.");
        expect(tip()?.querySelector("code")?.textContent).toBe("Move = { index: number; by: number }");
        over(row("done :")?.partAt(0));
        await settle();
        expect(tip()?.querySelector("code")?.hidden).toBe(true);
    });

    it("pins the node clicked, its file linked to its line, its doc and its code, until a click elsewhere or Escape", async () => {
        await using _map = await mapWith(todosDocument, [MapModel.plugin, MapView.plugin, RelatedView.plugin, plugin]);
        expect(note()?.hidden).toBe(true);
        row("done :")?.click();
        await settle();
        expect(note()?.hidden).toBe(false);
        expect(note()?.querySelector(".file a")?.getAttribute("href")).toBe("vscode://file/work/todos-app/src/features/todos/model/component.done.ts:4");
        expect(note()?.querySelector(".doc")?.textContent).toBe("Whether a todo is done.");
        expect(note()?.querySelector("pre")?.textContent).toBe("[done]: { type: boolean };");
        // A click in the note stays there.
        note()?.querySelector("pre")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        await settle();
        expect(note()?.hidden).toBe(false);
        document.querySelector<HTMLElement>(".map-content")?.click();
        await settle();
        expect(note()?.hidden).toBe(true);
        row("<todo-row>")?.click();
        await settle();
        expect(note()?.querySelector("pre")?.textContent).toBe("class TodoRow");
        document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        await settle();
        expect(note()?.hidden).toBe(true);
    });

    it("shows a system's note in the window's bottom right corner, what its query matches above its code", async () => {
        await using _map = await mapWith(todosDocument, [MapModel.plugin, MapView.plugin, RelatedView.plugin, plugin]);
        row("countShown")?.click();
        await settle();
        const box = note()?.getBoundingClientRect();
        expect(Math.round(box?.right ?? 0)).toBe(innerWidth - 12);
        expect(Math.round(box?.bottom ?? 0)).toBe(innerHeight - 12);
        expect(note()?.querySelector(".matches")?.textContent).toBe("matches: label, done");
        expect(note()?.querySelector(".matches")?.nextElementSibling?.tagName).toBe("PRE");
    });

    it("shows a compiled system's forms after its code, and a badge on its row for each, its tooltip saying what runs it", async () => {
        const id = "system:features/todos/model/system.count-shown.ts#countShown";
        const system = todosDocument.nodes[id];
        if (system?.kind !== "system") throw new Error("No countShown.");
        const compiled: ArchitectureDocument = {
            ...todosDocument,
            nodes: {
                ...todosDocument.nodes,
                [id]: {
                    ...system,
                    compiled: {
                        runsOn: "WASM on the kernel pool's workers",
                        js: { state: "compiled", code: "export const create = () => {};" },
                        wasm: { state: "compiled", code: "(module)" },
                        wgsl: { state: "eligible", code: "@compute fn main() {}", reason: "With `kernel: \"gpu\"`, it would run as this compute shader" },
                    },
                },
            },
        };
        await using _map = await mapWith(compiled, [MapModel.plugin, MapView.plugin, RelatedView.plugin, plugin]);
        const badges = [...row("countShown")?.querySelectorAll(".badge") ?? []];
        expect(badges.map(badge => badge.textContent)).toEqual(["JS", "WASM"]);
        expect(badges[1]?.getAttribute("title")).toBe("Compiles to a WASM kernel. Runs as: WASM on the kernel pool's workers.");
        row("countShown")?.click();
        await settle();
        expect([...note()?.querySelectorAll(".compiled") ?? []].map(heading => heading.textContent)).toEqual(["JavaScript", "WebAssembly (WAT)", "WGSL, if declared so"]);
        expect([...note()?.querySelectorAll("pre") ?? []].slice(1).map(code => code.textContent)).toEqual(["export const create = () => {};", "(module)", "@compute fn main() {}"]);
    });
});
