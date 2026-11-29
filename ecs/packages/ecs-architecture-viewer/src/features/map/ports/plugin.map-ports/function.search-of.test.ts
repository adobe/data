// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { searchOf } from "./function.search-of.js";
import { viewOf } from "./function.view-of.js";

describe("searchOf and viewOf", () => {
    const view = {
        focus: "folder:features/todos",
        expanded: ["folder:features/todos/features/completion", "folder:features/todos"],
        closed: ["view", "elements"],
        toggled: ["folder:features/main/view", "folder:features/todos/model/*"],
    };

    it("write a view as folder paths, after the query's other parameters, and read it back", () => {
        const search = searchOf(view, "?map=maps/app.json");
        expect(search).toBe("?map=maps/app.json&focus=features/todos&open=features/todos,features/todos/features/completion&closed=elements,view&fold=features/main/view,features/todos/model/*");
        expect(viewOf(search)).toEqual({
            focus: "folder:features/todos",
            expanded: ["folder:features/todos", "folder:features/todos/features/completion"],
            closed: ["elements", "view"],
            toggled: ["folder:features/main/view", "folder:features/todos/model/*"],
        });
    });

    it("replace the view a query names, and leave out what names nothing", () => {
        const search = searchOf(view, "?focus=old&map=a.json&fold=x");
        expect(searchOf({ focus: null, expanded: [], closed: [], toggled: [] }, search)).toBe("?map=a.json");
        expect(searchOf({ focus: null, expanded: [], closed: [], toggled: [] }, "")).toBe("");
        expect(viewOf("")).toEqual({ focus: null, expanded: [], closed: [], toggled: [] });
    });

    it("encode what a path holds but its slashes, so a comma in one reads back", () => {
        const search = searchOf({ focus: "folder:a,b/c d", expanded: [], closed: [], toggled: [] }, "");
        expect(search).toBe("?focus=a%2Cb/c%20d");
        expect(viewOf(search).focus).toBe("folder:a,b/c d");
    });

    it("read what's empty or encoded wrongly as nothing", () => {
        expect(viewOf("?open=,features/a,%E0%A4%A&closed=&focus=")).toEqual({ focus: null, expanded: ["folder:features/a"], closed: [], toggled: [] });
    });
});
