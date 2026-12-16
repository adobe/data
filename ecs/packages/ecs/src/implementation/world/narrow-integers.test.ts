// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { workers } from "../../interface/resources/workers.js";
import { definitionOf } from "../../interface/registry/index.js";
import { kernelOf } from "./attach-kernel.js";
import { bindKernel } from "./kernels.js";
import { createState } from "./state.js";
import { createWorld } from "./create.js";
import { byteOf, countKeys, counted, foundOf, seedMany, lookAsWritten, lookKernel, move, readRows, rows, seed, smallOf, stepAsWritten, stepKernel, stepped, tagOf } from "./narrow-integers.test-helper.js";

const expected = (steps: number, looked: boolean) => Array.from({ length: rows }, (_, k) => {
    let small = smallOf(k);
    for (let s = 0; s < steps; s++) small = stepped(small);
    return { small, byte: (byteOf(k) + steps) % 256, tag: tagOf(k), found: looked ? foundOf(k) : 0 };
});

describe("narrow integers", () => {
    it("compile to WASM", async () => {
        const definition = definitionOf(stepKernel);
        const description = kernelOf(stepKernel);
        if (definition?.kind !== "system" || description === undefined) throw new Error("not a compiled leaf");
        expect(await bindKernel(createState(), definition, description).generateWasm()).not.toBeNull();
    });

    for (const wasm of [true, false]) {
        for (const [kind, step, look] of [["kernels", stepKernel, lookKernel], ["bodies as written", stepAsWritten, lookAsWritten]] as const) {
            it(`round-trip their bounds through ${wasm ? "WASM" : "JS"} ${kind}, lookups and archetype moves, wrapping past them as typed arrays do`, async () => {
                await using world = createWorld({ [workers]: 0 }, { wasm });
                await world.run(seed);
                expect(await readRows(world)).toEqual(expected(0, false));
                await world.run(look);
                expect(await readRows(world)).toEqual(expected(0, true));
                await world.run(step);
                expect(await readRows(world)).toEqual(expected(1, true));
                await world.run(move);
                expect(await readRows(world)).toEqual(expected(1, true));
                await world.run(step);
                expect(await readRows(world)).toEqual(expected(2, true));
            });
        }
    }

    it("key indexes built in phases by their stored values", async () => {
        await using world = createWorld({ [workers]: 0 });
        const count = 70_000;
        await world.run(seedMany, { count });
        const reference = (byte: number, tag: number) => {
            const result = { bytes: 0, byteTags: 0, tags: 0, tagBytes: 0 };
            for (let k = 0; k < count; k++) {
                if (byteOf(k) === byte) { result.bytes++; result.byteTags += tagOf(k); }
                if (tagOf(k) === tag) { result.tags++; result.tagBytes += byteOf(k); }
            }
            return result;
        };
        for (const [byte, tag] of [[255, -32768], [0, 32767], [128, -1]]) {
            await world.run(countKeys, { byte, tag });
            expect(counted).toEqual(reference(byte, tag));
        }
        expect((await world.tables()).phasedBuilds).toBeGreaterThan(0);
    });
});
