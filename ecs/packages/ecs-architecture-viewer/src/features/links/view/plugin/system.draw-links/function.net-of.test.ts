// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { netOf } from "./function.net-of.js";

describe("netOf", () => {
    it("puts links of one kind from one port in one net, and of different kinds or ports in different nets", () => {
        const write = { kind: "write", points: [{ x: 10, y: 20 }, { x: 90, y: 40 }] };
        expect(netOf(write)).toBe(netOf({ kind: "write", points: [{ x: 10, y: 20 }, { x: 50, y: 70 }] }));
        expect(netOf(write)).not.toBe(netOf({ kind: "delete", points: [{ x: 10, y: 20 }, { x: 90, y: 40 }] }));
        expect(netOf(write)).not.toBe(netOf({ kind: "write", points: [{ x: 10, y: 30 }, { x: 90, y: 40 }] }));
    });
});
