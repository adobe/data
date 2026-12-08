// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Index } from "../../interface/indexes/index-type.js";
import { System } from "../../interface/system/system.js";
import type { World } from "../../interface/world/world.js";
import type { I16, I8, U16, U8 } from "../../interface/math/index.js";

// Keys and systems the node and browser tests of narrow integers share: the same runs, with and without workers.

export const small = Symbol("narrowIntegersTest/small");
export const byte = Symbol("narrowIntegersTest/byte");
export const tag = Symbol("narrowIntegersTest/tag");
export const probe = Symbol("narrowIntegersTest/probe");
export const found = Symbol("narrowIntegersTest/found");
export const moved = Symbol("narrowIntegersTest/moved");

declare module "@adobe/ecs" {
    interface Components {
        [small]: { type: { a: U8; b: I8; c: U16; d: I16 } };
        [byte]: { type: U8 };
        [tag]: { type: I16 };
        [probe]: { type: number };
        [found]: { type: number };
        [moved]: { type: true };
    }
}

type Small = { a: number; b: number; c: number; d: number };

/** Each type's bounds, beside values inside them. */
const smalls: readonly Small[] = [
    { a: 0, b: -128, c: 0, d: -32768 },
    { a: 255, b: 127, c: 65535, d: 32767 },
    { a: 1, b: -1, c: 300, d: -300 },
    { a: 128, b: 0, c: 32768, d: 0 },
];

/** Rows enough for lanes of four and a partial group at the end. */
export const rows = 1027;

export const smallOf = (k: number): Small => smalls[k % smalls.length];
export const byteOf = (k: number): number => k % 256;
export const tagOf = (k: number): number => [-32768, 32767, -1, 0][k % 4];
/** A key each row looks up: in range, and past it, which wraps as a stored value does. */
export const probeOf = (k: number): number => [255, 0, 256, -1, 7][k % 5];

export const seed = System.create(({ commands }) => {
    for (let k = 0; k < rows; k++) {
        commands.spawn([small, byte, tag, probe, found])({ [small]: smallOf(k), [byte]: byteOf(k), [tag]: tagOf(k), [probe]: probeOf(k), [found]: 0 });
    }
});

/** Each leaf one step past where it is, which wraps at the bounds. */
export const stepKernel = System.create({ kernel: true, components: { with: [small, byte] } }, row => {
    const { a, b, c, d } = row[small];
    row[small] = { a: a + 1, b: b - 1, c: c + 1, d: d - 1 };
    row[byte] = row[byte] + 1;
});
export const stepAsWritten = System.create({ kernel: false, components: { with: [small, byte] } }, row => {
    const { a, b, c, d } = row[small];
    row[small] = { a: a + 1, b: b - 1, c: c + 1, d: d - 1 };
    row[byte] = row[byte] + 1;
});

/** A step's values, wrapped as typed arrays store them. */
export const stepped = ({ a, b, c, d }: Small): Small => ({
    a: new Uint8Array([a + 1])[0], b: new Int8Array([b - 1])[0], c: new Uint16Array([c + 1])[0], d: new Int16Array([d - 1])[0],
});

export const byByte = Index.create({ key: [byte], with: [tag] });

/** How many rows have the row's probe as their byte, plus their tags' sum. */
export const lookKernel = System.create({ kernel: true, components: { with: [probe, found] }, lookup: { near: { index: byByte } } }, (row, { lookup }) => {
    const near = lookup.near(row[probe]);
    let sum = 0;
    for (let i = 0; i < near.length; i++) sum += near.at(i)[tag];
    row[found] = near.length * 1_000_000 + sum;
});
export const lookAsWritten = System.create({ kernel: false, components: { with: [probe, found] }, lookup: { near: { index: byByte } } }, (row, { lookup }) => {
    const near = lookup.near(row[probe]);
    let sum = 0;
    for (let i = 0; i < near.length; i++) sum += near.at(i)[tag];
    row[found] = near.length * 1_000_000 + sum;
});

/** What a lookup of each probe finds after the seed. */
export const foundOf = (k: number): number => {
    const key = new Uint8Array([probeOf(k)])[0];
    let count = 0;
    let sum = 0;
    for (let j = 0; j < rows; j++) {
        if (byteOf(j) !== key) continue;
        count++;
        sum += tagOf(j);
    }
    return count * 1_000_000 + sum;
};

/** Moves every other row to another archetype, copying its rows' values. */
export const move = System.create({ components: { with: [byte] } }, (row, { commands }) => {
    if (row.entity % 2 === 0) commands.add(row.entity, moved, true);
});

export type Seen = { readonly small: Small; readonly byte: number; readonly tag: number; readonly found: number };
const seen = new Map<number, Seen>();
const readAll = System.create({ kernel: false, components: { with: [small, byte, tag, found] } }, row => {
    seen.set(row.entity, { small: { ...row[small] }, byte: row[byte], tag: row[tag], found: row[found] });
});

/** Every row's values, in the order they spawned. */
export const readRows = async (world: World): Promise<readonly Seen[]> => {
    seen.clear();
    await world.run(readAll);
    return [...seen.entries()].sort(([a], [b]) => a - b).map(([, each]) => each);
};

/** Rows of a byte and a tag only, enough of them for an index to build in phases. */
export const seedMany = System.create({}, ({ commands }, input: { readonly count: number }) => {
    for (let k = 0; k < input.count; k++) commands.spawn([byte, tag])({ [byte]: byteOf(k), [tag]: tagOf(k) });
});

export const byTag = Index.create({ key: [tag], with: [byte] });

export const counted = { bytes: 0, byteTags: 0, tags: 0, tagBytes: 0 };
/** What a lookup of one byte and of one tag finds: how many, and the sum of the other's values. */
export const countKeys = System.create({ lookup: { bytes: { index: byByte }, tags: { index: byTag } } }, ({ lookup }, input: { readonly byte: number; readonly tag: number }) => {
    const bytes = lookup.bytes(input.byte);
    const tags = lookup.tags(input.tag);
    counted.bytes = bytes.length;
    counted.tags = tags.length;
    counted.byteTags = 0;
    counted.tagBytes = 0;
    for (let i = 0; i < bytes.length; i++) counted.byteTags += bytes.at(i)[tag];
    for (let i = 0; i < tags.length; i++) counted.tagBytes += tags.at(i)[byte];
});
