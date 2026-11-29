// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { System } from "../../interface/system/system.js";
import { Query } from "../../interface/query/query-type.js";
import { World } from "../../interface/world/world.js";
import { definitionOf } from "../../interface/registry/index.js";
import { attachKernel, kernelOf } from "./attach-kernel.js";
import { bindKernel } from "./kernels.js";
import type { KernelDescription } from "./kernel.js";
import { createState } from "./state.js";

const value = Symbol("kernelsTest/value");
const other = Symbol("kernelsTest/other");
const scale = Symbol("kernelsTest/scale");

declare module "@adobe/ecs" {
    export interface Components {
        [value]: { type: number };
        [other]: { type: number };
        [label]: { type: string | null };
    }
    export interface Resources {
        [scale]: { type: number; default: 1 };
    }
}

const label = Symbol("kernelsTest/label");

/** Reads `value` and `other`, writes nothing, reads no resources. */
const system = System.create({ kernel: true, components: { query: Query.create({ with: [value, other] }) } }, row => {
    if (row[value] > row[other]) return;
});

const spawn = System.create({}, ({ commands }) => { commands.spawn([value, other])({ [value]: 3, [other]: 0 }); });
const double = System.create({ kernel: true, components: { query: Query.create({ with: [value] }) } }, row => {
    row[value] = row[value] * 2;
});

const describing = (overrides: Partial<KernelDescription>): KernelDescription =>
    ({ columns: [], shapes: [], resources: [], lookups: [], keys: [], spawns: [], structuredValues: [], url: "unused", program: null, reductions: [], reducedShapes: [], ...overrides });

const bind = (overrides: Partial<KernelDescription>): void => {
    const definition = definitionOf(attachKernel(system, describing(overrides)));
    if (definition === undefined || definition.kind === "composite") throw new Error("not a leaf");
    bindKernel(createState(), definition, describing(overrides));
};

describe("bindKernel", () => {
    it("rejects a kernel reading a resource the system doesn't declare", () => {
        expect(() => bind({ resources: [scale] })).toThrow('reads resource "kernelsTest/scale"');
    });
    it("rejects a changed column for a component the system only reads", () => {
        expect(() => bind({ columns: [{ kind: "changed", component: value }] })).toThrow("isn't in its components' write");
    });
    it("rejects a whole-value write of a component the system only reads", () => {
        expect(() => bind({ shapes: [{ component: value, leaves: [[]] }] })).toThrow("isn't in its components' write");
    });
    it("rejects a spawn list naming a component twice", () => {
        expect(() => bind({ keys: [value, other], spawns: [[0, 1], [1, 0, 1]] })).toThrow('spawns a list naming "kernelsTest/other" twice');
    });
});

describe("attachKernel", () => {
    it("rejects at registration a spawn site naming a component twice", () => {
        expect(() => attachKernel(system, describing({ keys: [value, other], spawns: [[1, 0, 1]] }))).toThrow('spawns a list naming "kernelsTest/other" twice.');
    });
    it("rejects at registration a tuple or struct given to a component without a linear layout", () => {
        expect(() => attachKernel(system, describing({ keys: [value, label], structuredValues: [1] }))).toThrow('gives "kernelsTest/label" a tuple or struct, which only a component stored in linear memory takes.');
        expect(() => attachKernel(system, describing({ keys: [value, label], structuredValues: [0] }))).not.toThrow();
    });
    it("attaches nothing, and throws nothing, for a kernel the build tried that doesn't match", () => {
        const tried = System.create({ components: { query: Query.create({ with: [value, other] }) } }, row => {
            if (row[value] > row[other]) return;
        });
        expect(attachKernel(tried, describing({ keys: [value, label], structuredValues: [1] }), true)).toBe(tried);
        expect(kernelOf(tried)).toBeUndefined();
        expect(attachKernel(tried, describing({}), true)).toBe(tried);
        expect(kernelOf(tried)).toBeDefined();
    });
    it("rejects at registration a spawn site naming a component outside its keys", () => {
        expect(() => attachKernel(system, describing({ keys: [value], spawns: [[0, 1]] }))).toThrow('spawns a list naming component 1 of its 1 keys.');
    });
});
