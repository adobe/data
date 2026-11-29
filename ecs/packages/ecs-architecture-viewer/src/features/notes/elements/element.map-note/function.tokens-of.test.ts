// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { tokensOf } from "./function.tokens-of.js";

describe("tokensOf", () => {
    it("cuts code into comments, strings, numbers, keywords, keys, types and names, which join to the code", () => {
        const code = `// adds\nexport const add: System<{ readonly label: string }> = System.create({ at: 1.5e3 }, () => "hi");`;
        const tokens = tokensOf(code);
        expect(tokens.map(token => token.text).join("")).toBe(code);
        const of = (kind: string | null): string[] => tokens.filter(token => token.kind === kind).map(token => token.text);
        expect(of("comment")).toEqual(["// adds"]);
        expect(of("keyword")).toEqual(["export", "const", "readonly"]);
        expect(of("key")).toEqual(["add", "label", "at"]);
        expect(of("type")).toEqual(["System", "System"]);
        expect(of("name")).toEqual(["string", "create"]);
        expect(of("number")).toEqual(["1.5e3"]);
        expect(of("string")).toEqual([`"hi"`]);
    });

    it("keeps a block comment and a template literal whole", () => {
        expect(tokensOf("/* a\nb */ `x ${y}`")).toEqual([{ kind: "comment", text: "/* a\nb */" }, { kind: null, text: " " }, { kind: "string", text: "`x ${y}`" }]);
    });
});
