// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import type { I32 } from "../../interface/math/i32/index.js";
import type { U32 } from "../../interface/math/index.js";
import { workers } from "../../interface/resources/workers.js";
import { Index } from "../../interface/indexes/index-type.js";
import { System } from "../../interface/system/system.js";
import { Query } from "../../interface/query/query-type.js";
import { createWorld, startTicksAt } from "./create.js";
import { readEach, select } from "./reads.test-helper.js";

const value = Symbol("tickWidthTest/value");
const at = Symbol("tickWidthTest/at");
const seen = Symbol("tickWidthTest/seen");

declare module "@adobe/ecs" {
    interface Components {
        [value]: { type: number };
        [at]: { type: U32 };
        [seen]: { type: number };
    }
}

const rows = 3000;

const seed = System.create({}, ({ commands }) => {
    for (let i = 0; i < rows; i++) commands.spawn([value, at, seen])({ [value]: 0, [at]: i, [seen]: 0 });
});
const spawnOne = System.create({}, ({ commands }, input: { readonly at: number }) => {
    commands.spawn([value, at, seen])({ [value]: 0, [at]: input.at, [seen]: 0 });
});
const writeSome = System.create({ kernel: true, components: { with: [at, value] } }, (row, _context, input: { readonly a: I32; readonly b: I32; readonly c: I32 }) => {
    const here = row[at];
    if (here === input.a || here === input.b || here === input.c) row[value] += 1;
});
const watch = System.create({ kernel: true, components: { with: [seen], changed: [value] } }, row => {
    row[seen] += 1;
});
let found: number[] = [];
const onMain = System.create({ components: { with: [at], changed: [value] } }, row => { found.push(row[at]); });
let arrived: number[] = [];
const byAt = Index.create({ key: [at] });
let listed: string[] = [];
const onIndex = System.create({ lookup: { byAt: { index: byAt, changed: true } } }, ({ lookup }, input: { readonly at: number }) => {
    const fresh = lookup.byAt(input.at);
    const stable = lookup.byAt(100);
    listed.push(`${fresh.length}${fresh.changed ? "*" : ""} ${stable.length}${stable.changed ? "*" : ""}`);
});
const onAdded = System.create({ components: { with: [at], added: [value] } }, row => { arrived.push(row[at]); });

/** The rows each change filter finds after writes, in a world whose ticks start at `tick`. */
const filtered = async (tick: number, wasm: boolean) => {
    const world = createWorld({ [workers]: 0 }, { wasm });
    startTicksAt(world, tick);
    try {
        await world.run(seed);
        await world.run(watch);
        await world.run(onMain);
        await world.run(onAdded);
        await world.run(onIndex, { at: rows });
        listed = [];
        const all = await select(world, Query.create({ with: [seen] }));
        const before = await readEach(world, all, seen);
        const rounds: { kernel: number[]; main: number[]; added: number[]; index: string[] }[] = [];
        for (let round = 0; round < 3; round++) {
            await world.run(writeSome, { a: 5 + round, b: 1500 + round, c: rows - 1 - round });
            await world.run(spawnOne, { at: rows + round });
            await world.run(watch);
            found = [];
            arrived = [];
            await world.run(onMain);
            await world.run(onAdded);
            await world.run(onIndex, { at: rows + round });
            // With no entry changed since, it's skipped.
            await world.run(onIndex, { at: rows + round });
            const after = await readEach(world, await select(world, Query.create({ with: [seen] })), seen);
            const kernel = after.flatMap((count, k) => count !== (before[k] ?? 0) ? [k] : []);
            after.forEach((count, k) => { before[k] = count; });
            rounds.push({ kernel, main: [...found].sort((a, b) => a - b), added: arrived, index: listed });
            listed = [];
        }
        return rounds;
    }
    finally {
        await world[Symbol.asyncDispose]();
    }
};

const expected = [0, 1, 2].map(round => ({
    kernel: [5 + round, 1500 + round, rows - 1 - round, rows + round].sort((a, b) => a - b),
    main: [5 + round, 1500 + round, rows - 1 - round, rows + round].sort((a, b) => a - b),
    added: [rows + round],
    index: ["1* 1"],
}));

describe("change ticks", () => {
    for (const wasm of [false, true]) {
        it(`filter rows across tick 2^31, as unsigned 32-bit ticks${wasm ? ", in WASM" : ""}`, async () => {
            expect(await filtered(2 ** 31 - 4, wasm)).toEqual(expected);
        });
        it(`filter rows across tick 2^32, where stored ticks wrap around${wasm ? ", in WASM" : ""}`, async () => {
            expect(await filtered(2 ** 32 - 4, wasm)).toEqual(expected);
        });
    }
});
