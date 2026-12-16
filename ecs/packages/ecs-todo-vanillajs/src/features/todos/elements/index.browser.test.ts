// © 2026 Adobe. MIT License. See /LICENSE for details.
import { afterEach, describe, expect, it } from "vitest";
import { mutationsOf, part, record } from "../../../test/dom/elements/index.js";
import { todosElements } from "./index.js";
import { define } from "../../../view/index.js";

define(todosElements);

afterEach(() => {
    document.body.replaceChildren();
});

const createRow = (label: string, done = false): HTMLElementTagNameMap["todo-row"] => {
    const row = document.createElement("todo-row");
    row.label = label;
    row.done = done;
    document.body.append(row);
    return row;
};

describe("todo-row", () => {
    it("renders its label and done state, reflecting done as an attribute", () => {
        const row = createRow("Buy milk");
        expect(part(row, ".label", HTMLElement).textContent).toBe("Buy milk");
        expect(part(row, ".toggle", HTMLInputElement).checked).toBe(false);
        expect(row.hasAttribute("done")).toBe(false);
        row.done = true;
        row.label = "Buy oat milk";
        expect(part(row, ".toggle", HTMLInputElement).checked).toBe(true);
        expect(row.hasAttribute("done")).toBe(true);
        expect(part(row, ".label", HTMLElement).textContent).toBe("Buy oat milk");
    });

    it("isn't shown while hidden", () => {
        const row = createRow("Buy milk");
        expect(row.checkVisibility()).toBe(true);
        row.hidden = true;
        expect(row.checkVisibility()).toBe(false);
    });

    it("drops writes of the value it has", () => {
        const row = createRow("Buy milk", true);
        expect(mutationsOf(row, () => {
            row.label = "Buy milk";
            row.done = true;
        })).toEqual([]);
    });

    it("dispatches todo-toggle on a click, keeping the done state it was given", () => {
        const row = createRow("Buy milk");
        const seen = record(document.body, "todo-toggle");
        part(row, ".toggle", HTMLInputElement).click();
        expect(seen).toEqual([{ type: "todo-toggle", detail: null, target: row }]);
        expect(row.done).toBe(false);
        expect(part(row, ".toggle", HTMLInputElement).checked).toBe(false);
    });

    it("dispatches todo-delete", () => {
        const row = createRow("Buy milk");
        const seen = record(document.body, "todo-delete");
        part(row, ".delete", HTMLButtonElement).click();
        expect(seen).toEqual([{ type: "todo-delete", detail: null, target: row }]);
    });

    it("edits on a double click: Enter and blur dispatch todo-edit, Escape cancels, and the label stays as given", () => {
        const row = createRow("Buy milk");
        const seen = record(document.body, "todo-edit");
        const label = part(row, ".label", HTMLElement);
        const edit = part(row, ".edit", HTMLInputElement);
        label.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
        expect(edit.hidden).toBe(false);
        expect(edit.value).toBe("Buy milk");
        expect(row.shadowRoot?.activeElement).toBe(edit);
        edit.value = "Buy oat milk";
        edit.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
        expect(seen).toEqual([{ type: "todo-edit", detail: { label: "Buy oat milk" }, target: row }]);
        expect(edit.hidden).toBe(true);
        expect(label.textContent).toBe("Buy milk");

        label.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
        edit.value = "Never mind";
        edit.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
        expect(seen).toHaveLength(1);

        label.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
        edit.value = "Blurred";
        edit.blur();
        expect(seen.map(event => event.detail)).toEqual([{ label: "Buy oat milk" }, { label: "Blurred" }]);
    });

    it("isn't draggable while editing, so its text can be selected, and ignores Enter while composing", () => {
        const row = createRow("Buy milk");
        const seen = record(document.body, "todo-edit");
        part(row, ".label", HTMLElement).dispatchEvent(new MouseEvent("dblclick"));
        expect(row.draggable).toBe(false);
        const edit = part(row, ".edit", HTMLInputElement);
        edit.value = "Buy 牛乳";
        edit.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true }));
        expect(seen).toEqual([]);
        edit.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
        expect(seen.map(event => event.detail)).toEqual([{ label: "Buy 牛乳" }]);
        expect(row.draggable).toBe(true);
    });

    it("is focusable and draggable once connected, and can be created before it is", () => {
        const row = document.createElement("todo-row");
        expect(row.hasAttribute("tabindex")).toBe(false);
        document.body.append(row);
        expect(row.tabIndex).toBe(0);
        expect(row.draggable).toBe(true);
    });
});

describe("todo-list", () => {
    type Row = HTMLElementTagNameMap["todo-row"];

    /** A list of `count` items whose first four, a to d, it shows, on the page. */
    const createList = (count = 4): { readonly list: HTMLElementTagNameMap["todo-list"]; readonly rows: readonly [Row, Row, Row, Row] } => {
        const list = document.createElement("todo-list");
        document.body.append(list);
        list.count = count;
        list.render(0, ["a", "b", "c", "d"], (row, key) => {
            row.label = String(key);
        });
        const row = (key: string): Row => {
            const found = list.elementOf(key);
            if (found === null) throw new Error(`No row ${key}.`);
            return found;
        };
        return { list, rows: [row("a"), row("b"), row("c"), row("d")] };
    };

    const press = (row: Row, key: "ArrowUp" | "ArrowDown", altKey = true): void => {
        row.dispatchEvent(new KeyboardEvent("keydown", { key, altKey, bubbles: true }));
    };

    it("makes todo-rows, and says there's nothing to do while it has none", () => {
        const { list, rows } = createList();
        expect(rows.map(row => row.label)).toEqual(["a", "b", "c", "d"]);
        const empty = part(list, ".empty", HTMLElement);
        expect(empty.checkVisibility()).toBe(false);
        list.count = 0;
        list.render(0, [], () => {});
        expect(empty.checkVisibility()).toBe(true);
    });

    it("dispatches todo-move for Alt+ArrowUp and Alt+ArrowDown, and never moves children itself", () => {
        const { list, rows } = createList();
        const [a, b, c, d] = rows;
        const children = [...list.children];
        const seen = record(document.body, "todo-move");
        press(c, "ArrowUp");
        press(a, "ArrowDown");
        press(c, "ArrowDown");
        // At either end there's nowhere to go, and without Alt the keys do nothing.
        press(a, "ArrowUp");
        press(d, "ArrowDown");
        press(c, "ArrowUp", false);
        expect(seen.map(event => event.detail)).toEqual([{ item: c, before: b }, { item: a, before: c }, { item: c, before: null }]);
        expect([...list.children]).toEqual(children);
        expect(rows.map(row => list.indexOf(row))).toEqual([0, 1, 2, 3]);
    });

    it("drops a move to before an item it has no row for", () => {
        const { rows } = createList(10);
        const seen = record(document.body, "todo-move");
        // Items 4 and 5, which c and d would go before, have no rows.
        press(rows[2], "ArrowDown");
        press(rows[3], "ArrowDown");
        expect(seen).toEqual([]);
    });

    it("dispatches todo-move for a drop: before the row dropped on, or after it in its lower half", () => {
        const { list, rows } = createList();
        const [a, b, c] = rows;
        const seen = record(document.body, "todo-move");
        const drop = (item: HTMLElement, onto: HTMLElement, lower: boolean): void => {
            const dataTransfer = new DataTransfer();
            item.dispatchEvent(new DragEvent("dragstart", { bubbles: true, composed: true, dataTransfer }));
            const bounds = onto.getBoundingClientRect();
            const clientY = lower ? bounds.bottom - 1 : bounds.top + 1;
            onto.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, composed: true, dataTransfer, clientY }));
            onto.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, composed: true, dataTransfer, clientY }));
        };
        drop(c, a, false);
        drop(a, b, true);
        expect(seen.map(event => event.detail)).toEqual([{ item: c, before: a }, { item: a, before: c }]);
        expect(rows.map(row => list.indexOf(row))).toEqual([0, 1, 2, 3]);
    });
});

describe("todo-entry", () => {
    it("dispatches todo-add on Enter and clears itself, ignoring blank text; Escape clears", () => {
        const entry = document.createElement("todo-entry");
        document.body.append(entry);
        const seen = record(document.body, "todo-add");
        const input = part(entry, "input", HTMLInputElement);
        input.value = "Buy milk";
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
        expect(seen).toEqual([{ type: "todo-add", detail: { label: "Buy milk" }, target: entry }]);
        expect(input.value).toBe("");
        input.value = "   ";
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
        expect(seen).toHaveLength(1);
        input.value = "Draft";
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
        expect(input.value).toBe("");
    });

    it("ignores Enter while composing", () => {
        const entry = document.createElement("todo-entry");
        document.body.append(entry);
        const seen = record(document.body, "todo-add");
        const input = part(entry, "input", HTMLInputElement);
        input.value = "牛乳";
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true }));
        expect(seen).toEqual([]);
        expect(input.value).toBe("牛乳");
    });

    it("hydrates declarative shadow DOM without duplicating markup", () => {
        const host = document.createElement("div");
        host.setHTMLUnsafe(`
            <todo-entry>
                <template shadowrootmode="open" shadowrootdelegatesfocus>
                    <input placeholder="What needs to be done?" aria-label="New todo">
                </template>
            </todo-entry>
            <todo-list>
                <template shadowrootmode="open">
                    <div class="spacer"><slot><p class="empty">Nothing to do.</p></slot></div>
                </template>
            </todo-list>
        `);
        document.body.append(host);
        const entry = host.querySelector("todo-entry");
        const list = host.querySelector("todo-list");
        if (entry === null || list === null) throw new Error("missing elements");
        expect(entry.shadowRoot?.querySelectorAll("input")).toHaveLength(1);
        expect(list.shadowRoot?.querySelectorAll(".empty")).toHaveLength(1);
        const seen = record(document.body, "todo-add");
        const input = part(entry, "input", HTMLInputElement);
        input.value = "Hydrated";
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
        expect(seen).toEqual([{ type: "todo-add", detail: { label: "Hydrated" }, target: entry }]);
    });
});
