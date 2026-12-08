// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import type { I32 } from "../../interface/math/i32/index.js";
import type { F32 } from "../../interface/math/index.js";
import { workers } from "../../interface/resources/workers.js";
import { System } from "../../interface/system/system.js";
import type { World } from "../../interface/world/world.js";
import { createWorld } from "./create.js";

// A kernel writing a component on some of its rows stamps only those rows changed: a reader filtering on `changed`
// after it runs exactly the rows written, whichever way the body decides to write.

const id = Symbol("conditionalWritesTest/id");
const count = Symbol("conditionalWritesTest/count");
const point = Symbol("conditionalWritesTest/point");
const other = Symbol("conditionalWritesTest/other");

declare module "@adobe/ecs" {
    interface Components {
        [id]: { type: I32 };
        [count]: { type: I32 };
        [point]: { type: { readonly x: F32; readonly y: F32 } };
        [other]: { type: I32 };
    }
}

/** Rows: more than a chunk, so blocks and chunks without a write are skipped too. */
const rows = 3000;

const seed = System.create({}, ({ commands }) => {
    const spawn = commands.spawn([id, count, point, other]);
    for (let i = 0; i < rows; i++) spawn({ [id]: i, [count]: 0, [point]: { x: 0, y: 0 }, [other]: 0 });
});

const countOnSome = System.create({ kernel: true, components: { with: [id, count] } }, row => {
    if (row[id] % 7 === 3) row[count] += 1;
});
const pointOnSome = System.create({ kernel: true, components: { with: [id, point] } }, row => {
    if (row[id] % 7 === 3) row[point] = { x: row[id], y: 1 };
});
const nested = System.create({ kernel: true, components: { with: [id, count] } }, row => {
    if (row[id] % 2 === 0) {
        if (row[id] % 3 === 0) row[count] += 1;
        else if (row[id] % 5 === 0) row[count] += 2;
    }
});
const returnsEarly = System.create({ kernel: true, components: { with: [id, count] } }, row => {
    if (row[id] % 11 !== 4) return;
    row[count] += 1;
});
/** Picks rows by their entity, an integer below 2^53. */
const byEntity = System.create({ kernel: true, components: { with: [id, count] } }, row => {
    if (row.entity % 7 === 3) row[count] = row.entity % 1000;
});
/** Writes `count` on some rows and `other` on others, so neither is written on every row. */
const eitherOr = System.create({ kernel: true, components: { with: [id, count, other] } }, row => {
    if (row[id] % 4 === 1) row[count] += 1;
    else if (row[id] % 4 === 2) row[other] += 1;
});

let found: number[] = [];
let foundEntities: number[] = [];
const countChangedEntities = System.create({ components: { with: [count], changed: [count] } }, row => { foundEntities.push(row.entity); found.push(row[count]); });
const allEntities = System.create({ readonly: true, components: { with: [id] } }, row => { foundEntities.push(row.entity); });
const countChanged = System.create({ components: { with: [id], changed: [count] } }, row => { found.push(row[id]); });
const pointChanged = System.create({ components: { with: [id], changed: [point] } }, row => { found.push(row[id]); });
const otherChanged = System.create({ components: { with: [id], changed: [other] } }, row => { found.push(row[id]); });

/** The ids `reader` runs on after `writer`, the reader having run once before so it sees only what `writer` changed. */
const changedBy = async (world: World, writer: System, reader: System): Promise<number[]> => {
    await world.run(reader);
    await world.run(writer);
    found = [];
    await world.run(reader);
    return [...found].sort((a, b) => a - b);
};

const ids = (keep: (i: number) => boolean) => Array.from({ length: rows }, (_, i) => i).filter(keep);

describe("conditional writes stamp only the rows written", () => {
    for (const wasm of [false, true]) {
        const label = wasm ? "WASM" : "JS";
        const world = async () => {
            const created = createWorld({ [workers]: 0 }, { wasm });
            await created.run(seed);
            return created;
        };

        it(`a number written on some rows (${label} kernels)`, async () => {
            await using w = await world();
            expect(await changedBy(w, countOnSome, countChanged)).toEqual(ids(i => i % 7 === 3));
        });

        it(`a whole struct written on some rows (${label} kernels)`, async () => {
            await using w = await world();
            expect(await changedBy(w, pointOnSome, pointChanged)).toEqual(ids(i => i % 7 === 3));
        });

        it(`writes in nested branches (${label} kernels)`, async () => {
            await using w = await world();
            expect(await changedBy(w, nested, countChanged)).toEqual(ids(i => i % 2 === 0 && (i % 3 === 0 || i % 5 === 0)));
        });

        it(`a return before the write (${label} kernels)`, async () => {
            await using w = await world();
            expect(await changedBy(w, returnsEarly, countChanged)).toEqual(ids(i => i % 11 === 4));
        });

        it(`rows picked by a remainder of their entity (${label} kernels)`, async () => {
            await using w = await world();
            foundEntities = [];
            await w.run(allEntities);
            const picked = foundEntities.filter(entity => entity % 7 === 3).sort((a, b) => a - b);
            expect(picked.length).toBeGreaterThan(400);
            await w.run(countChangedEntities);
            await w.run(byEntity);
            found = [];
            foundEntities = [];
            await w.run(countChangedEntities);
            expect([...foundEntities].sort((a, b) => a - b)).toEqual(picked);
            expect([...found].sort((a, b) => a - b)).toEqual(picked.map(entity => entity % 1000).sort((a, b) => a - b));
        });

        it(`components written on some rows and not others (${label} kernels)`, async () => {
            await using w = await world();
            expect(await changedBy(w, eitherOr, countChanged)).toEqual(ids(i => i % 4 === 1));
            expect(await changedBy(w, eitherOr, otherChanged)).toEqual(ids(i => i % 4 === 2));
        });
    }
});
