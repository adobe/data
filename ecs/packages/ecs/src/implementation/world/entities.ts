// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entity } from '../../interface/entity/entity.js';
import { allocateArray, growArray } from './arrays.js';
import type { Memory } from './memory.js';

/** An entity is `index + generation * 2^32`, so a stale reference to a reused index is detected. */
export const generationScale = 0x100000000;
/** Generations wrap at 2^21 so entities stay safe integers. */
const generationMask = 0x1FFFFF;

export const indexOf = (entity: number): number => entity >>> 0;
export const generationOf = (entity: number): number => Math.floor(entity / generationScale);

/**
 * The entity an id names. Ids passed here come only from the entity table, entity columns and command buffers,
 * which hold nothing but entities.
 */
export const asEntity = (id: number): Entity => id as Entity;

/**
 * Words of an entity index's record in the entity table: the archetype it lives in, -1 for an index that isn't alive,
 * its row there and its generation, so one read of a record finds all three.
 */
export const entityWords = 3;
export const archetypeWord = 0;
export const rowWord = 1;
export const generationWord = 2;

export const entityArchetype = (entities: Pick<Entities, "table">, index: number): number => entities.table[index * entityWords + archetypeWord];
export const entityRow = (entities: Pick<Entities, "table">, index: number): number => entities.table[index * entityWords + rowWord];
export const entityGeneration = (entities: Pick<Entities, "table">, index: number): number => entities.table[index * entityWords + generationWord];

/** Places a live entity index at `row` of `archetype`. */
export const placeEntity = (entities: Pick<Entities, "table">, index: number, archetype: number, row: number): void => {
    const at = index * entityWords;
    entities.table[at + archetypeWord] = archetype;
    entities.table[at + rowWord] = row;
};

/** `cursor` slots. */
const taken = 0;
const freeCount = 1;
export const tableLength = 2;

/** What spawning needs, on the main thread or a worker. All of it lives in shared memory. */
export type Reservations = {
    /** `[reservations since the last sync point, free count, table length]`. */
    readonly cursor: Int32Array;
    readonly free: Int32Array;
    /** Each index's record, `entityWords` words each. */
    readonly table: Int32Array;
};

/**
 * Where each entity index lives, in its record in `table`.
 * Spawning reserves through one atomic cursor: first indexes freed before the last sync point, from the end of `free`,
 * then new indexes past `length`.
 */
export type Entities = Reservations & {
    table: Int32Array;
    free: Int32Array;
    length: number;
    /** Indexes freed during the current sync point, reusable after it. */
    readonly released: Released;
    /** Incremented whenever `free` or `table` is replaced, for the layout directory. */
    version: number;
};

const initialCapacity = 64;

/**
 * Indexes released, the first `count` of `list`: emptied by count, since emptying an array lets its storage go, which a
 * sync point releasing as many would allocate again.
 */
export type Released = { readonly list: number[]; count: number };

export const pushReleased = (released: Released, index: number): void => {
    released.list[released.count++] = index;
};

/** Index 0 is never alive and never freed, so `Entity.none` and zeroed entity values name no entity. */
export const createEntities = (memory: Memory): Entities => {
    const cursor = allocateArray(memory, Int32Array, 4).fill(0);
    cursor[tableLength] = 1;
    const table = allocateArray(memory, Int32Array, initialCapacity * entityWords).fill(0);
    table[archetypeWord] = -1;
    return {
        cursor,
        free: allocateArray(memory, Int32Array, initialCapacity),
        table,
        length: 1,
        released: { list: [], count: 0 },
        version: 0,
    };
};

/** Reserves an entity. Safe to call from any thread between sync points. */
export const reserve = ({ cursor, free, table }: Reservations): Entity => entityAt(cursor, free, table, Atomics.add(cursor, taken, 1));

/** Reserves an entity for each of `into`'s elements, with one atomic add. Safe to call from any thread between sync points. */
export const reserveRun = ({ cursor, free, table }: Reservations, into: Float64Array): void => {
    const first = Atomics.add(cursor, taken, into.length);
    for (let i = 0; i < into.length; i++) into[i] = entityAt(cursor, free, table, first + i);
};

/**
 * Reservations a thread takes in blocks of positions, so threads spawning together don't contend for the cursor.
 * Positions a block leaves unused are reserved entities that never spawn, which the sync point releases.
 */
export type Block = {
    readonly table: Reservations;
    next: number;
    end: number;
    size: number;
    /** The largest block it takes: 1 while its reservations mustn't outlast a sync point in progress. */
    limit: number;
    /** As of its last block, which no sync point changes: positions below it reuse freed indexes, and new ones start at `fresh`. */
    available: number;
    fresh: number;
};

const firstBlock = 8;
const largestBlock = 4096;

export const createBlock = (table: Reservations): Block => ({ table, next: 0, end: 0, size: firstBlock, limit: largestBlock, available: 0, fresh: 0 });

/** Reserves an entity from the block, taking a block twice the last one's size, up to a limit, once it's used up. */
export const reserveFrom = (block: Block): Entity => {
    if (block.next === block.end) {
        block.next = Atomics.add(block.table.cursor, taken, block.size);
        block.end = block.next + block.size;
        block.size = Math.min(block.size * 2, block.limit);
        const { cursor } = block.table;
        block.available = cursor[freeCount];
        block.fresh = cursor[tableLength] - block.available;
    }
    const position = block.next++;
    if (position >= block.available) return asEntity(block.fresh + position);
    const { cursor, free, table } = block.table;
    return entityAt(cursor, free, table, position);
};

/**
 * Ends the block once its thread's task is done, appending the positions it left unused to `unused`, as start and end
 * pairs, for the sync point to `unreserve`; the next block starts at the first size.
 */
export const endBlock = (block: Block, unused: number[]): void => {
    if (block.next < block.end) unused.push(block.next, block.end);
    block.next = block.end = 0;
    block.size = Math.min(firstBlock, block.limit);
};

/**
 * Sets the largest block `block` takes, and starts it over at the first size: 1 while a sync point is in progress, whose
 * reservations its sync systems' spawns take one at a time, so none outlasts it; the default otherwise.
 */
export const limitBlock = (block: Block, limit = largestBlock): void => {
    block.limit = limit;
    block.size = Math.min(firstBlock, limit);
};

/**
 * Returns positions `start` to `end` of the reservations a sync point materialized, which no spawn used, to the free
 * list at its end. Their entities were never handed out, so their generations stay. Returns how many it returned.
 */
export const unreserve = (entities: Entities, { reused, firstNew }: Reserved, start: number, end: number): number => {
    const { length } = reused;
    // Last first, so the free list, taken from its end, hands them out again in order.
    for (let position = end - 1; position >= start; position--) pushReleased(entities.released, position < length ? reused[length - 1 - position] : firstNew + position - length);
    return end - start;
};

/** The entity a reservation position names: first indexes freed before the last sync point, then new ones. */
const entityAt = (cursor: Int32Array, free: Int32Array, table: Int32Array, position: number): Entity => {
    const available = cursor[freeCount];
    if (position < available) {
        const index = free[available - 1 - position];
        return asEntity(index + table[index * entityWords + generationWord] * generationScale);
    }
    return asEntity(cursor[tableLength] + position - available);
};

/** Whether any entity was reserved since the last sync point. */
export const reserved = (entities: Entities): boolean => Atomics.load(entities.cursor, taken) > 0;

/** The index of a live entity, or -1. */
export const locate = (entities: Pick<Entities, "table" | "length">, entity: number): number => {
    const index = indexOf(entity);
    return index < entities.length && entityArchetype(entities, index) >= 0 && entityGeneration(entities, index) === generationOf(entity) ? index : -1;
};

const capacityFor = (current: number, needed: number): number => {
    let capacity = current;
    while (capacity < needed) capacity *= 2;
    return capacity;
};

/** Indexes reserved since the last sync point: the reused ones, and new ones from `firstNew` up to the table's length. */
export type Reserved = { readonly reused: Int32Array; readonly firstNew: number };

/** At the start of a sync point: makes reserved indexes addressable, not yet alive. */
/** What a sync point reusing no index reuses: read only, so one is shared. */
const noneReused = new Int32Array(0);

export const materialize = (memory: Memory, entities: Entities): Reserved => {
    const { cursor } = entities;
    const count = Atomics.exchange(cursor, taken, 0);
    const reusedCount = Math.min(count, cursor[freeCount]);
    // A typed copy, since the sync point recycles freed indexes over these.
    const reused = reusedCount === 0 ? noneReused : entities.free.slice(cursor[freeCount] - reusedCount, cursor[freeCount]);
    cursor[freeCount] -= reusedCount;
    const firstNew = entities.length;
    const length = entities.length + count - reusedCount;
    if (length * entityWords > entities.table.length) {
        const capacity = capacityFor(entities.table.length / entityWords, length);
        entities.table = growArray(memory, entities.table, Int32Array, capacity * entityWords, entities.length * entityWords);
        entities.version++;
    }
    // New records aren't alive, at generation 0: one written, then copied over the rest, doubling each copy.
    if (length > entities.length) {
        const { table } = entities;
        const start = entities.length * entityWords;
        const total = (length - entities.length) * entityWords;
        table.fill(0, start, start + entityWords);
        table[start + archetypeWord] = -1;
        for (let filled = entityWords; filled < total; filled *= 2) table.copyWithin(start + filled, start, start + Math.min(filled, total - filled));
    }
    entities.length = length;
    cursor[tableLength] = length;
    return { reused, firstNew };
};

/** Kills an index, which isn't reusable until it's released: a joined thread's sync systems hold it. */
export const kill = (entities: Entities, index: number): void => {
    const at = index * entityWords;
    entities.table[at + archetypeWord] = -1;
    entities.table[at + generationWord] = (entities.table[at + generationWord] + 1) & generationMask;
};

/** Kills an index; it becomes reusable after the current sync point. */
export const release = (entities: Entities, index: number): void => {
    kill(entities, index);
    pushReleased(entities.released, index);
};

/** Releases the entities of `count` rows of `rows` from `start`, as `release` does each. */
export const releaseRows = (entities: Entities, rows: Float64Array, start: number, count: number): void => {
    const { table, released } = entities;
    const { list } = released;
    let at = released.count;
    for (let k = start; k < start + count; k++) {
        const index = indexOf(rows[k]);
        const word = index * entityWords;
        table[word + archetypeWord] = -1;
        table[word + generationWord] = (table[word + generationWord] + 1) & generationMask;
        list[at++] = index;
    }
    released.count = at;
};

/** At the end of a sync point: freed indexes become reservable. */
export const recycle = (memory: Memory, entities: Entities): void => {
    const { cursor, released } = entities;
    const first = cursor[freeCount];
    const count = first + released.count;
    if (count > entities.free.length) {
        entities.free = growArray(memory, entities.free, Int32Array, capacityFor(entities.free.length, count), first);
        entities.version++;
    }
    const { free } = entities;
    const { list } = released;
    for (let k = 0; k < released.count; k++) free[first + k] = list[k];
    cursor[freeCount] = count;
    released.count = 0;
};
