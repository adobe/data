// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import type { Schema } from "../schema/schema.js";
import { threadOfDeclaration } from "./declarations.js";
import { layoutOf, viewsOf } from "./layout.js";
import { allowsNull, conditional, hasBoolean, isStruct } from "./schemas.js";

const f32: Schema = { type: "number", precision: 1 };
const vec = (length: number, layout?: "storage" | "vertex"): Schema => ({ type: "array", items: f32, minItems: length, maxItems: length, ...layout === undefined ? {} : { layout } });

/** Byte offsets of each leaf, and the element stride. */
const placement = (schema: Schema): { readonly stride: number; readonly offsets: readonly number[] } => {
    const layout = layoutOf(schema);
    if (layout.kind !== "linear") throw new Error("not linear");
    return { stride: layout.stride, offsets: layout.leaves.map(leaf => leaf.offset) };
};

describe("layoutOf", () => {
    it("follows WGSL storage rules: vec3 aligned to 16 but 12 bytes, so a scalar packs after it", () => {
        expect(placement(vec(3, "storage"))).toEqual({ stride: 16, offsets: [0, 4, 8] });
        expect(placement(vec(2, "storage"))).toEqual({ stride: 8, offsets: [0, 4] });
        expect(placement({ type: "object", layout: "storage", properties: { position: vec(3), mass: f32 } })).toEqual({ stride: 16, offsets: [0, 4, 8, 12] });
        expect(placement({ type: "object", layout: "storage", properties: { mass: f32, position: vec(3) } })).toEqual({ stride: 32, offsets: [0, 16, 20, 24] });
        // array<vec3<f32>, 2>: elements at a 16-byte stride.
        expect(placement({ type: "array", layout: "storage", items: vec(3), minItems: 2, maxItems: 2 })).toEqual({ stride: 32, offsets: [0, 4, 8, 16, 20, 24] });
    });

    it("packs vertex layouts tightly at 4 bytes", () => {
        expect(placement(vec(3, "vertex"))).toEqual({ stride: 12, offsets: [0, 4, 8] });
        expect(placement({ type: "object", layout: "vertex", properties: { mass: f32, position: vec(3), flag: { type: "boolean" } } })).toEqual({ stride: 20, offsets: [0, 4, 8, 12, 16] });
    });

    it("packs CPU layouts tightly with natural alignment", () => {
        expect(placement(vec(3))).toEqual({ stride: 12, offsets: [0, 4, 8] });
        expect(placement({ type: "object", properties: { flag: { type: "boolean" }, weight: { type: "number" }, mass: f32 } })).toEqual({ stride: 24, offsets: [0, 8, 16] });
    });

    it("stores a union of number constants as a number column: integers at the narrowest width holding them", () => {
        const views = (schema: Schema) => {
            const layout = layoutOf(schema);
            return layout.kind === "linear" ? layout.leaves.map(leaf => leaf.view) : layout.kind;
        };
        expect(views({ anyOf: [{ const: 0 }, { const: 1 }, { const: 2 }] })).toEqual(["u8"]);
        expect(views({ anyOf: [{ const: 1 }, { const: -1 }] })).toEqual(["i8"]);
        expect(views({ anyOf: [{ const: 0 }, { const: 70000 }] })).toEqual(["u32"]);
        expect(views({ anyOf: [{ const: 0.5 }, { const: 1 }] })).toEqual(["f64"]);
        expect(views({ anyOf: [{ const: 0 }, { const: 2 ** 40 }] })).toEqual(["f64"]);
        // An integer column would store -0 as 0.
        expect(views({ anyOf: [{ const: -0 }, { const: 1 }] })).toEqual(["f64"]);
        expect(views({ type: "object", properties: { mode: { anyOf: [{ const: 0 }, { const: 1 }] }, at: f32 } })).toEqual(["u8", "f32"]);
        expect(views({ anyOf: [{ const: 0 }, { const: "a" }] })).toBe("object");
        expect(views({ anyOf: [{ const: 0 }, { type: "null" }] })).toBe("object");
        // A struct, so it lives in shared memory, on no thread.
        expect(isStruct({ anyOf: [{ const: 0 }, { const: 1 }] })).toBe(true);
        expect(threadOfDeclaration({ type: { anyOf: [{ const: 0 }, { const: 1 }] } })).toBe(null);
    });

    it("stores an integer on the CPU at the narrowest of u8, i8, u16, i16, u32 and i32 holding its range", () => {
        const view = (minimum: number, maximum: number) => {
            const layout = layoutOf({ type: "integer", minimum, maximum });
            return layout.kind === "linear" ? layout.leaves[0].view : layout.kind;
        };
        expect([view(0, 255), view(-128, 127), view(0, 65535), view(-32768, 32767), view(0, 2 ** 32 - 1), view(-(2 ** 31), 2 ** 31 - 1)]).toEqual(["u8", "i8", "u16", "i16", "u32", "i32"]);
        expect([view(0, 256), view(-129, 0), view(-1, 255), view(0, 65536), view(-32769, 0), view(-1, 2 ** 31)]).toEqual(["u16", "i16", "i16", "u32", "i32", "f64"]);
        const struct = layoutOf({ type: "object", properties: { a: { type: "integer", minimum: 0, maximum: 255 }, b: { type: "integer", minimum: -32768, maximum: 32767 }, c: { type: "integer", minimum: -128, maximum: 127 } } });
        if (struct.kind !== "linear") throw new Error("not linear");
        expect({ stride: struct.stride, offsets: struct.leaves.map(leaf => leaf.offset), units: struct.leaves.map(leaf => [leaf.unitStride, leaf.unitOffset]) }).toEqual({ stride: 6, offsets: [0, 2, 4], units: [[6, 0], [3, 1], [6, 4]] });
        expect(placement({ type: "array", items: { type: "integer", minimum: 0, maximum: 255 }, minItems: 4, maxItems: 4 })).toEqual({ stride: 4, offsets: [0, 1, 2, 3] });
    });

    it("widens narrow integers to 32 bits in storage layouts, as booleans", () => {
        const u8: Schema = { type: "integer", minimum: 0, maximum: 255 };
        const i16: Schema = { type: "integer", minimum: -32768, maximum: 32767 };
        const layout = layoutOf({ type: "object", layout: "storage", properties: { a: u8, b: i16, at: { type: "array", items: u8, minItems: 2, maxItems: 2 } } });
        if (layout.kind !== "linear") throw new Error("not linear");
        expect(layout.leaves.map(leaf => [leaf.scalar, leaf.view, leaf.offset])).toEqual([["u32", "u32", 0], ["i32", "i32", 4], ["u32", "u32", 8], ["u32", "u32", 12]]);
        expect(layout.stride).toBe(16);
        expect(placement({ type: "array", layout: "storage", items: { type: "object", properties: { a: u8 } }, minItems: 2, maxItems: 2 })).toEqual({ stride: 8, offsets: [0, 4] });
    });

    it("keeps narrow integers in vertex layouts where a WebGPU vertex format takes them, alone or in twos and fours", () => {
        const u8: Schema = { type: "integer", minimum: 0, maximum: 255 };
        const i8: Schema = { type: "integer", minimum: -128, maximum: 127 };
        const u16: Schema = { type: "integer", minimum: 0, maximum: 65535 };
        const tuple = (items: Schema, length: number): Schema => ({ type: "array", items, minItems: length, maxItems: length });
        const views = (schema: Schema) => {
            const layout = layoutOf(schema);
            if (layout.kind !== "linear") throw new Error("not linear");
            return { stride: layout.stride, leaves: layout.leaves.map(leaf => `${leaf.view}@${leaf.offset}`) };
        };
        // uint8x4, then uint16x2 at 4, sint8 at 8, then a vec3 of u8, which no format takes, widened at 12.
        expect(views({ type: "object", layout: "vertex", properties: { color: tuple(u8, 4), uv: tuple(u16, 2), side: i8, normal: tuple(u8, 3) } })).toEqual({
            stride: 24,
            leaves: ["u8@0", "u8@1", "u8@2", "u8@3", "u16@4", "u16@6", "i8@8", "u32@12", "u32@16", "u32@20"],
        });
        // A uint8x2 at an offset of 2, then a uint16 at 4; the stride is a multiple of 4, as WebGPU's must be.
        expect(views({ type: "object", layout: "vertex", properties: { a: u8, pair: tuple(u8, 2), b: u16 } })).toEqual({ stride: 8, leaves: ["u8@0", "u8@2", "u8@3", "u16@4"] });
    });

    it("round-trips narrow integers at their bounds, wrapping values outside them as typed arrays do", () => {
        const layout = layoutOf({ type: "object", properties: {
            a: { type: "integer", minimum: 0, maximum: 255 },
            b: { type: "integer", minimum: -128, maximum: 127 },
            c: { type: "integer", minimum: 0, maximum: 65535 },
            d: { type: "integer", minimum: -32768, maximum: 32767 },
            pair: { type: "array", items: { type: "integer", minimum: -128, maximum: 127 }, minItems: 2, maxItems: 2 },
        } });
        if (layout.kind !== "linear") throw new Error("not linear");
        const buffer = new ArrayBuffer(64);
        const views = viewsOf(buffer, 0, 64);
        for (const value of [{ a: 0, b: -128, c: 0, d: -32768, pair: [-128, 127] }, { a: 255, b: 127, c: 65535, d: 32767, pair: [127, -128] }]) {
            layout.write(views, 1, value);
            expect(layout.read(views, 1)).toEqual(value);
        }
        layout.write(views, 1, { a: 256, b: 128, c: 65536, d: 32768, pair: [-129, 255] });
        expect(layout.read(views, 1)).toEqual({ a: 0, b: -128, c: 0, d: -32768, pair: [127, -1] });
    });

    it("stores sets and maps as objects, even of numbers, and nothing in them as a struct", () => {
        const set: Schema = { type: "set", items: { type: "number" } };
        const map: Schema = { type: "map", keys: { type: "integer", minimum: 0, maximum: 9 }, values: { type: "boolean" } };
        expect([layoutOf(set).kind, layoutOf(map).kind]).toEqual(["object", "object"]);
        expect(layoutOf({ type: "object", properties: { at: f32, marks: set } }).kind).toBe("object");
        expect([isStruct(set), isStruct(map), hasBoolean(map), allowsNull(set), conditional(map)]).toEqual([false, false, false, false, false]);
        expect(threadOfDeclaration({ type: map })).toBe("world");
        expect(() => layoutOf({ type: "array", layout: "storage", items: set, minItems: 2, maxItems: 2 })).toThrow("storage layout needs");
    });

    it("rejects GPU layouts the GPU can't share, naming the leaf", () => {
        expect(() => layoutOf({ type: "object", layout: "storage", properties: { mass: { type: "number" } } })).toThrow('["mass"] is f64');
        expect(() => layoutOf({ type: "array", layout: "vertex", items: { type: "string" }, minItems: 2, maxItems: 2 })).toThrow("vertex layout needs");
    });

    it("reads and writes interleaved values, leaving padding untouched", () => {
        const layout = layoutOf(vec(3, "storage"));
        if (layout.kind !== "linear") throw new Error("not linear");
        const buffer = new ArrayBuffer(64);
        const views = viewsOf(buffer, 0, buffer.byteLength);
        views.f32.fill(-1);
        layout.write(views, 1, [1, 2, 3]);
        expect(layout.read(views, 1)).toEqual([1, 2, 3]);
        expect([...views.f32.subarray(0, 8)]).toEqual([-1, -1, -1, -1, 1, 2, 3, -1]);
    });

    it("reads and writes structs of every leaf kind, nested and with any member name", () => {
        const integer: Schema = { type: "integer", minimum: 0, maximum: 255 };
        const layout = layoutOf({
            type: "object",
            properties: {
                ["__proto__"]: f32,
                flag: { type: "boolean" },
                count: integer,
                at: vec(2),
                inner: { type: "object", properties: { x: { type: "number" }, pairs: { type: "array", items: vec(2), minItems: 2, maxItems: 2 } } },
            },
        });
        if (layout.kind !== "linear") throw new Error("not linear");
        const buffer = new ArrayBuffer(256);
        const views = viewsOf(buffer, 0, buffer.byteLength);
        const value = JSON.parse('{ "__proto__": 0.5, "flag": true, "count": 7, "at": [1, 2], "inner": { "x": 0.25, "pairs": [[3, 4], [5, 6]] } }');
        layout.write(views, 1, value);
        const read = layout.read(views, 1);
        expect(read).toEqual(value);
        expect(Object.getPrototypeOf(read)).toBe(Object.prototype);
        layout.write(views, 1, { flag: false, count: 1, at: [0, 0] });
        expect(layout.read(views, 1)).toEqual(JSON.parse('{ "__proto__": null, "flag": false, "count": 1, "at": [0, 0], "inner": { "x": null, "pairs": [[null, null], [null, null]] } }', (_, leaf: unknown) => leaf === null ? NaN : leaf));
    });
});

describe("a typed array's layout", () => {
    it("holds its elements and one past its end, which its views leave out, rows 8-byte aligned", () => {
        const layout = layoutOf({ type: "typedArray", array: "Uint8Array", length: 8 });
        if (layout.kind !== "linear" || layout.array === undefined) throw new Error("expected a typed array's layout");
        expect(layout.stride).toBe(16);
        expect(layout.leaves).toEqual([]);
        const views = viewsOf(new SharedArrayBuffer(64), 0, 64);
        const live = layout.array.live(views, 1);
        expect([live.length, live.byteOffset]).toEqual([8, 16]);
        layout.write(views, 1, new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]));
        expect([...layout.array.live(views, 1)]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
        expect(views.u8[16 + 8]).toBe(0);
        const floats = layoutOf({ type: "typedArray", array: "Float64Array", length: 3 });
        expect(floats.kind === "linear" ? floats.stride : 0).toBe(32);
    });
});
