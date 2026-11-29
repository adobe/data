// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { todosDocument } from "../../../../test/documents/model/index.js";
import { isArchitectureDocument } from "./function.is-architecture-document.js";

describe("isArchitectureDocument", () => {
    it("takes a document of format 1, and nothing else", () => {
        expect(isArchitectureDocument(JSON.parse(JSON.stringify(todosDocument)))).toBe(true);
        for (const value of [null, undefined, "map", { ...todosDocument, format: 2 }, { ...todosDocument, nodes: null }, { format: 1, name: "a", nodes: {} }]) {
            expect(isArchitectureDocument(value)).toBe(false);
        }
    });
});
