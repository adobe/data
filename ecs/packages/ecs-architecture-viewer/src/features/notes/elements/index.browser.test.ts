// © 2026 Adobe. MIT License. See /LICENSE for details.
import { afterEach, describe, expect, it } from "vitest";
import { define } from "../../../view/index.js";
import { notesElements } from "./index.js";

define(notesElements);

afterEach(() => {
    document.body.replaceChildren();
});

const style = <E extends HTMLElement>(element: E): E => {
    element.style.cssText = "position: fixed; display: block; width: 200px";
    return element;
};

describe("map-tip", () => {
    it("shows its text beside its anchor, to its left where the window ends, and hides without either", () => {
        const tip = document.body.appendChild(style(document.createElement("map-tip")));
        tip.text = "Whether a todo is done.";
        expect(tip.hidden).toBe(true);
        tip.anchor = new DOMRect(100, 50, 80, 20);
        expect(tip.hidden).toBe(false);
        expect(tip.style.left).toBe("192px");
        expect(tip.style.top).toBe("50px");
        tip.anchor = new DOMRect(innerWidth - 100, 50, 80, 20);
        expect(parseFloat(tip.style.left)).toBeLessThan(innerWidth - 100);
        tip.text = "";
        expect(tip.hidden).toBe(true);
        tip.code = "Range = { start: number; end: number }";
        expect(tip.hidden).toBe(false);
        expect(tip.querySelector("code")?.textContent).toBe("Range = { start: number; end: number }");
        expect(tip.querySelector("div")?.hidden).toBe(true);
    });

    it("hides as the window scrolls, until given an anchor again", () => {
        const tip = document.body.appendChild(style(document.createElement("map-tip")));
        tip.text = "doc";
        tip.anchor = new DOMRect(10, 10, 10, 10);
        dispatchEvent(new Event("scroll"));
        expect(tip.hidden).toBe(true);
        tip.anchor = new DOMRect(10, 10, 10, 10);
        expect(tip.hidden).toBe(false);
    });
});

describe("map-note", () => {
    it("shows a note's file, linked, its doc, what it matches above its code highlighted, and keeps clicks inside", () => {
        const note = document.body.appendChild(style(document.createElement("map-note")));
        expect(note.hidden).toBe(true);
        note.note = { file: "model/system.add.ts", line: 7, href: "vscode://file/src/model/system.add.ts:7", doc: "Adds one.", matches: "matches: todo, not: done", code: "export const add = 1;", compiled: [] };
        expect(note.hidden).toBe(false);
        expect(note.querySelector(".file a")?.getAttribute("href")).toBe("vscode://file/src/model/system.add.ts:7");
        expect(note.querySelector(".file a")?.getAttribute("target")).toBe("_top");
        expect(note.querySelector(".file")?.textContent).toBe("model/system.add.ts:7");
        expect(note.querySelector(".doc")?.textContent).toBe("Adds one.");
        expect(note.querySelector(".matches")?.textContent).toBe("matches: todo, not: done");
        expect(note.querySelector(".matches")?.nextElementSibling?.tagName).toBe("PRE");
        expect(note.querySelector("pre")?.textContent).toBe("export const add = 1;");
        expect([...note.querySelectorAll("pre .keyword")].map(span => span.textContent)).toEqual(["export", "const"]);
        let reached = false;
        document.body.addEventListener("click", () => { reached = true; });
        note.querySelector("pre")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        expect(reached).toBe(false);
    });

    it("shows each compiled form after the code under its heading, JavaScript highlighted, with why where it says", () => {
        const note = document.body.appendChild(style(document.createElement("map-note")));
        note.note = {
            file: "a.ts", line: 1, href: null, doc: "", matches: "", code: "a",
            compiled: [
                { heading: "JavaScript", reason: "", code: "export const create = 1;", highlight: true },
                { heading: "WebAssembly (WAT), made when the world registers it", reason: "it reads a key declared elsewhere", code: "", highlight: false },
                { heading: "WGSL, if declared so", reason: "With `kernel: \"gpu\"`, it would run as this", code: "@compute fn main() {}", highlight: false },
            ],
        };
        expect([...note.querySelectorAll(".compiled")].map(heading => heading.textContent)).toEqual([
            "JavaScript", "WebAssembly (WAT), made when the world registers it", "WGSL, if declared so",
        ]);
        expect([...note.querySelectorAll(".reason")].map(reason => reason.textContent)).toEqual(["it reads a key declared elsewhere", "With `kernel: \"gpu\"`, it would run as this"]);
        const codes = [...note.querySelectorAll("pre")];
        expect(codes.map(code => code.textContent)).toEqual(["a", "export const create = 1;", "@compute fn main() {}"]);
        expect(codes[1]?.querySelector(".keyword")?.textContent).toBe("export");
        expect(codes[2]?.querySelector("span")).toBe(null);
    });

    it("shows a close button dispatching note-close, and hides with no note; a note without a link, doc or query shows none", () => {
        const note = document.body.appendChild(document.createElement("map-note"));
        expect(note.hidden).toBe(true);
        note.note = { file: "a.ts", line: 1, href: null, doc: "", matches: "", code: "a", compiled: [] };
        expect(note.hidden).toBe(false);
        expect(note.querySelector(".file a")).toBe(null);
        expect(note.querySelector(".doc")).toBe(null);
        expect(note.querySelector(".matches")).toBe(null);
        const close = note.querySelector("button");
        expect(close?.getAttribute("aria-label")).toBe("Close");
        const seen: string[] = [];
        document.body.addEventListener("note-close", event => seen.push(event.type));
        document.body.addEventListener("click", event => seen.push(event.type));
        close?.click();
        expect(seen).toEqual(["note-close"]);
        note.note = null;
        expect(note.hidden).toBe(true);
    });
});
