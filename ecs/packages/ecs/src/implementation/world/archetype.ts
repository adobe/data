// © 2026 Adobe. MIT License. See /LICENSE for details.
import { newer } from './ticks.js';
import type { Entity } from '../../interface/entity/entity.js';
import type { Layout, Views } from '../../interface/registry/layout.js';
import { allocateArray, allocateViews, emptyViews, freeArray, growArray, type ArrayConstructor } from './arrays.js';
import { blockShift, chunkShift } from './kernel.js';
import type { Memory } from './memory.js';
import { nullTag, startTag, type MoveLog } from './move-log.js';
import type { StringStore } from './strings.js';

/** One component's storage in one archetype. Its views and ticks are replaced when the archetype grows. */
export type Storage = {
    readonly component: number;
    /** A shared component's is replaced as its archetype is reused for other values (`reclaim.ts`). */
    layout: Layout;
    /**
     * Views of the interleaved column, for a linear layout: row `r` is `layout.stride` bytes at `r * stride`. For a
     * string, each row's handle of its record while records are kept, else 0, as in rows past the archetype's count.
     */
    views: Views;
    /** For a string, the records its handles name; null otherwise. */
    readonly strings: StringStore | null;
    /** Values, for an object layout the world's thread fills, and a string's on the world's thread. */
    readonly values: unknown[];
    /** For an object layout a joined thread fills, its log, and each row's tag (`move-log.ts`) in place of its value. */
    remote: MoveLog | null;
    tags: Uint32Array;
    /** How the sync point writes a value without a closure call: one of the `write` kinds, with its leaves' placement. */
    readonly write: number;
    readonly unitStride: number;
    readonly unitOffset: number;
    readonly lanes: number;
    /** 32-bit words per element of a linear layout whose stride is a multiple of 4, which every GPU layout is; else 0. */
    readonly words: number;
    /**
     * Whether this component keeps ticks: only once some system filters on its `added` or `changed`, and always for
     * resources. Without them the tick arrays are empty and nothing stamps.
     */
    ticked: boolean;
    added: Uint32Array;
    changed: Uint32Array;
    /** The newest `added` and `changed` tick in each chunk of `2 ** chunkShift` rows, so change filters skip unchanged chunks. */
    chunkAdded: Uint32Array;
    chunkChanged: Uint32Array;
    /**
     * The newest `added` and `changed` tick in each block of `2 ** blockShift` rows, so change filters skip the
     * unchanged blocks of a chunk that changed: a filter's scan costs what changed, not the chunk.
     */
    blockAdded: Uint32Array;
    blockChanged: Uint32Array;
    /**
     * The newest tick at which every row may have changed, as a GPU kernel's writes do, so stamping them costs
     * nothing per row: change filters pass the whole column when it's newer than their `lastRun`.
     */
    columnChanged: number;
};

/** Bytes after a column's last row, so a WASM kernel's 16-byte load of a row's leaves never reads past the column. */
export const columnSlack = 16;

/** Write kinds: a scalar of one view, or a tuple of `lanes` consecutive f32s, like a vec3; anything else uses `layout.write`. */
export const writeF32 = 1;
export const writeU32 = 2;
export const writeI32 = 3;
export const writeF64 = 4;
export const writeF32Lanes = 5;
export const writeGeneral = 0;

export const writeOf = (layout: Layout): { readonly write: number; readonly unitStride: number; readonly unitOffset: number; readonly lanes: number } => {
    const general = { write: writeGeneral, unitStride: 0, unitOffset: 0, lanes: 0 };
    if (layout.kind !== "linear") return general;
    const [first] = layout.leaves;
    if (first === undefined || layout.leaves.some(leaf => leaf.scalar === "boolean")) return general;
    if (layout.leaves.length === 1 && first.path.length === 0) {
        const kinds: { readonly [view: string]: number } = { f32: writeF32, u32: writeU32, i32: writeI32, f64: writeF64 };
        return { write: kinds[first.view] ?? writeGeneral, unitStride: first.unitStride, unitOffset: first.unitOffset, lanes: 1 };
    }
    const lanes = layout.leaves.every((leaf, i) => leaf.view === "f32" && leaf.path.length === 1 && leaf.path[0] === i && leaf.unitStride === first.unitStride && leaf.unitOffset === first.unitOffset + i);
    return lanes ? { write: writeF32Lanes, unitStride: first.unitStride, unitOffset: first.unitOffset, lanes: layout.leaves.length } : general;
};

/** Chunks covering `capacity` rows. */
const chunksFor = (capacity: number): number => Math.max(1, Math.ceil(capacity / 2 ** chunkShift));
/** Blocks covering those chunks, so every row of a chunk has a block. */
const blocksFor = (capacity: number): number => chunksFor(capacity) << (chunkShift - blockShift);

/** What stamping a row's ticks writes: a storage's, or a joined thread's view of one. */
export type Stamped = Pick<Storage, "ticked" | "added" | "changed" | "chunkAdded" | "chunkChanged" | "blockAdded" | "blockChanged">;

/**
 * Stamps a row's `changed` tick, its block's and its chunk's. Ticks only increase, so theirs are the newest. Every
 * writer stores the row, then the block, then the chunk, the reverse of the order filters read them, so a filter on
 * another thread that finds a chunk newer finds its block and row newer too.
 */
export const stampChanged = (storage: Stamped, row: number, tick: number): void => {
    if (!storage.ticked) return;
    storage.changed[row] = tick;
    storage.blockChanged[row >> blockShift] = tick;
    storage.chunkChanged[row >> chunkShift] = tick;
};

/**
 * Raises the block and chunk ticks over rows `start` to `end - 1` to at least `tick`: for ticks written to those rows
 * in bulk, or copied in from rows of other chunks.
 */
export const raiseRange = (chunks: Uint32Array, blocks: Uint32Array, start: number, end: number, tick: number): void => {
    if (start >= end) return;
    for (let block = start >> blockShift, last = (end - 1) >> blockShift; block <= last; block++) if (newer(tick, blocks[block])) blocks[block] = tick;
    for (let chunk = start >> chunkShift, last = (end - 1) >> chunkShift; chunk <= last; chunk++) if (newer(tick, chunks[chunk])) chunks[chunk] = tick;
};

/** A table of the entities that have exactly `components`, with exactly its shared values. Rows are dense: `0` to `count`. */
export type Archetype = {
    readonly id: number;
    /** Sorted component ids. */
    readonly components: readonly number[];
    /**
     * By component id, the number of the value it holds of each shared component (`shared.ts`), once for every row: its
     * storage's layout holds the value. Empty without shared components.
     */
    shared: readonly (number | undefined)[];
    /** By component id, the canonical text of each shared value it holds, which the layout directory carries to joined threads. */
    texts: readonly (string | undefined)[];
    /**
     * Of one with shared values, reclaimed once empty and reused for others (`reclaim.ts`): its key in the world's
     * lookup; whether it's reclaimed, waiting in its component set's pool; how many times it was reused; the sync point
     * it was found empty at, by count, -1 while it isn't, and by tick; and the cached edges that lead to or from it, each
     * cleared as it's reclaimed, null for none. Kept in place, not apart, so archetypes stay compact for runs.
     */
    key: string;
    reclaimed: boolean;
    generation: number;
    emptiedAt: number;
    emptiedTick: number;
    edges: Edge[] | null;
    /**
     * By shared component id, then value number: the archetype with that value in place of its own, cached as moves
     * first take it. A map by number, since an array would hold a slot for every value below those it caches.
     */
    readonly sharing: (Map<number, Archetype> | undefined)[];
    readonly storages: readonly Storage[];
    /** Storages by component id. */
    readonly storageById: readonly (Storage | undefined)[];
    /** The archetype with one more or one fewer component, by component id, cached as edges are first taken. */
    readonly adding: (Archetype | undefined)[];
    readonly removing: (Archetype | undefined)[];
    /** The archetypes several components added at once lead to, each with this one's components and more (`withComponents`). */
    readonly jumps: (Archetype | undefined)[];
    /**
     * By target archetype id: the storages they share, as source and target pairs, flattened; null before its first
     * move. A map, since an array by id would hold a slot for every archetype below its targets'.
     */
    moves: Map<number, readonly Storage[]> | null;
    entities: Float64Array;
    count: number;
    capacity: number;
    /** Holds the resource entity, so queries and systems never see it. */
    readonly resource: boolean;
    /** Whether a storage holds values as objects or strings, which a removed row must release. */
    readonly objects: boolean;
    /** Its storages of strings, whose records a removed row lets go. */
    readonly strings: readonly Storage[];
    /** The logs of the joined threads whose objects it holds, which its moves are appended to; null for none. */
    logs: MoveLog[] | null;
    /** Whether it's listed for the layout directory's next flush of counts. */
    counted: boolean;
    /** Incremented whenever arrays are replaced, so cached views can be refreshed. */
    version: number;
    /** How many times any of the world's archetypes' arrays were replaced, shared by them all. */
    readonly replaced: { count: number };
    /** The world's archetypes created or bumped since the layout directory's last flush (`layout-directory.ts`). */
    readonly bumped: Archetype[];
    /** Whether this archetype is in `bumped`. */
    listed: boolean;
};

/**
 * A cached edge between two archetypes, one with shared values: `holder[key]` names its target, or the map `holder`'s
 * entry for `key`, and holds `cleared`, or is deleted, once either end is reclaimed. Kept in each end's `edges` holding
 * it.
 */
export type Edge = { readonly holder: object; readonly key: PropertyKey; readonly cleared: unknown; readonly ends: readonly Archetype[] };

/** Moves the version on once arrays are replaced, and lists the archetype for the layout directory's next flush. */
export const bump = (archetype: Archetype): void => {
    archetype.version++;
    archetype.replaced.count++;
    if (archetype.listed) return;
    archetype.listed = true;
    archetype.bumped.push(archetype);
};

const initialCapacity = 16;

/**
 * The rows an archetype's arrays first hold, made as its first row arrives: the resource entity's archetypes hold its
 * one row. Until then, and once released, it holds none, so one only passed through or left holds no memory.
 */
const startingCapacity = (resource: boolean): number => resource ? 1 : initialCapacity;

/** An archetype's entities while it has no rows. */
const noEntities = new Float64Array(0);

/** An archetype without shared components holds no values: one empty list for them all. */
export const noShared: readonly (number | undefined)[] = [];
const noLayouts: readonly (Layout | undefined)[] = [];
const noTexts: readonly (string | undefined)[] = [];

/** The tick arrays of a storage without ticks. */
const noTicks = new Uint32Array(0);
/** The tags of a storage whose values the world's thread holds. */
const noTags = new Uint32Array(0);

/** Whether a storage's `changed` ticks are its `added` ticks: a constant's, whose value can't change, but a shared one's. */
export const alias = (layout: Layout): boolean => layout.kind === "constant" && layout.shared !== true;

/**
 * Gives a storage tick arrays for `capacity` rows, every tick set to `tick`. A constant's value can't change, so its
 * `changed` ticks are its `added` ticks: tags cost one tick per row. A shared component's value changes as its entity
 * moves, so it keeps both.
 */
const allocateTicks = (memory: Memory, storage: Storage, capacity: number, tick: number): void => {
    storage.ticked = true;
    if (capacity === 0) return;
    storage.added = allocateArray(memory, Uint32Array, capacity).fill(tick);
    const aliased = alias(storage.layout);
    storage.changed = aliased ? storage.added : allocateArray(memory, Uint32Array, capacity).fill(tick);
    storage.chunkAdded = allocateArray(memory, Uint32Array, chunksFor(capacity)).fill(tick);
    storage.chunkChanged = aliased ? storage.chunkAdded : allocateArray(memory, Uint32Array, chunksFor(capacity)).fill(tick);
    storage.blockAdded = allocateArray(memory, Uint32Array, blocksFor(capacity)).fill(tick);
    storage.blockChanged = aliased ? storage.blockAdded : allocateArray(memory, Uint32Array, blocksFor(capacity)).fill(tick);
};

/** Views of a new column, for a linear layout's or a string's `capacity` rows; a string's handles start at 0. */
const columnOf = (memory: Memory, layout: Layout, capacity: number): Views => {
    if (capacity === 0) return emptyViews;
    if (layout.kind === "linear") return allocateViews(memory, capacity * layout.stride + columnSlack);
    if (layout.kind !== "string") return emptyViews;
    const views = allocateViews(memory, capacity * layout.stride + columnSlack);
    views.u32.fill(0);
    return views;
};

const createStorage = (memory: Memory, strings: StringStore | null, component: number, layout: Layout, capacity: number, ticked: boolean): Storage => {
    const storage: Storage = {
        component,
        layout,
        views: columnOf(memory, layout, capacity),
        strings: layout.kind === "string" ? strings : null,
        values: [],
        ...writeOf(layout),
        words: layout.kind === "linear" && (layout.stride & 3) === 0 ? layout.stride >> 2 : 0,
        ticked: false,
        added: noTicks,
        changed: noTicks,
        chunkAdded: noTicks,
        chunkChanged: noTicks,
        blockAdded: noTicks,
        blockChanged: noTicks,
        columnChanged: 0,
        remote: null,
        tags: noTags,
    };
    if (ticked) allocateTicks(memory, storage, capacity, 0);
    return storage;
};

/**
 * Starts keeping ticks for a storage, as if every row was added and changed at `tick`, so a system registered now sees
 * every row on its first run, as it would had the ticks always been kept.
 */
export const startTicks = (memory: Memory, archetype: Archetype, storage: Storage, tick: number): void => {
    if (storage.ticked) return;
    allocateTicks(memory, storage, archetype.capacity, tick);
    bump(archetype);
};

/**
 * Creates an archetype, listed in `bumped` for the layout directory's next flush; storages of components a joined
 * thread fills, by `remote`, hold their tags.
 */
export const createArchetype = (memory: Memory, strings: StringStore | null, id: number, components: readonly number[], layouts: readonly Layout[], resource: boolean, ticked: ReadonlySet<number>, bumped: Archetype[], replaced: { count: number }, remote: readonly (MoveLog | undefined)[], shared: readonly (number | undefined)[] = noShared, sharedLayouts: readonly (Layout | undefined)[] = noLayouts, texts: readonly (string | undefined)[] = noTexts, key = ""): Archetype => {
    const storages = components.map(component => createStorage(memory, strings, component, sharedLayouts[component] ?? layouts[component], 0, resource || ticked.has(component)));
    const storageById: (Storage | undefined)[] = [];
    for (const storage of storages) storageById[storage.component] = storage;
    const archetype: Archetype = {
        id,
        components,
        shared,
        texts,
        key,
        reclaimed: false,
        generation: 0,
        emptiedAt: -1,
        emptiedTick: -1,
        edges: null,
        sharing: [],
        storages,
        storageById,
        adding: [],
        removing: [],
        jumps: [],
        moves: null,
        entities: noEntities,
        count: 0,
        capacity: 0,
        resource,
        objects: storages.some(storage => storage.layout.kind === "object" || storage.layout.kind === "string"),
        strings: storages.filter(storage => storage.layout.kind === "string"),
        version: 0,
        replaced,
        bumped,
        listed: true,
        logs: null,
        counted: false,
    };
    bumped.push(archetype);
    for (const storage of storages) {
        const log = remote[storage.component];
        if (log !== undefined) makeRemote(memory, archetype, storage, log);
    }
    return archetype;
};

/** Frees an archetype's array unless it's one of the empty ones it holds while it has no rows, which aren't the arena's. */
const freeHeld = (memory: Memory, array: { readonly byteOffset: number; readonly byteLength: number }): void => {
    if (array.byteLength > 0) freeArray(memory, array);
};

/** Moves an array's first `used` elements into a new one of `length`, freeing the old one: `growArray` from an empty one too. */
const regrow = <T extends Float64Array | Uint32Array>(memory: Memory, array: T, constructor: ArrayConstructor<T>, length: number, used: number): T => {
    if (array.length > 0) return growArray(memory, array, constructor, length, used);
    return allocateArray(memory, constructor, length);
};

const growViews = (memory: Memory, storage: Storage, capacity: number, count: number): void => {
    const { layout } = storage;
    if (layout.kind !== "linear" && layout.kind !== "string") return;
    const grown = allocateViews(memory, capacity * layout.stride + columnSlack);
    grown.u8.set(storage.views.u8.subarray(0, count * layout.stride));
    if (layout.kind === "string") grown.u32.fill(0, count);
    freeHeld(memory, storage.views.u8);
    storage.views = grown;
};

const grow = (memory: Memory, archetype: Archetype, capacity = Math.max(archetype.capacity * 2, startingCapacity(archetype.resource))): void => {
    const { count } = archetype;
    for (const storage of archetype.storages) {
        growViews(memory, storage, capacity, count);
        if (storage.remote !== null) {
            const used = storage.tags.length;
            storage.tags = regrow(memory, storage.tags, Uint32Array, capacity, count);
            if (used === 0) storage.tags.fill(startTag);
        }
        if (!storage.ticked) continue;
        const aliased = alias(storage.layout);
        storage.added = regrow(memory, storage.added, Uint32Array, capacity, count);
        storage.changed = aliased ? storage.added : regrow(memory, storage.changed, Uint32Array, capacity, count);
        const chunks = chunksFor(capacity);
        if (chunks > storage.chunkAdded.length) {
            const used = storage.chunkAdded.length;
            storage.chunkAdded = regrow(memory, storage.chunkAdded, Uint32Array, chunks, used).fill(memory.oldestTick, used);
            storage.chunkChanged = aliased ? storage.chunkAdded : regrow(memory, storage.chunkChanged, Uint32Array, chunks, used).fill(memory.oldestTick, used);
            const blocks = blocksFor(capacity);
            const usedBlocks = storage.blockAdded.length;
            storage.blockAdded = regrow(memory, storage.blockAdded, Uint32Array, blocks, usedBlocks).fill(memory.oldestTick, usedBlocks);
            storage.blockChanged = aliased ? storage.blockAdded : regrow(memory, storage.blockChanged, Uint32Array, blocks, usedBlocks).fill(memory.oldestTick, usedBlocks);
        }
    }
    archetype.entities = regrow(memory, archetype.entities, Float64Array, capacity, count);
    archetype.capacity = capacity;
    bump(archetype);
};

/** Gives a storage's arrays for `capacity` rows: a reclaimed archetype's, as when its first row arrived, or none. */
const reset = (memory: Memory, storage: Storage, capacity: number): void => {
    const { layout } = storage;
    if (layout.kind === "linear" || layout.kind === "string") {
        freeHeld(memory, storage.views.u8);
        storage.views = columnOf(memory, layout, capacity);
    }
    if (storage.remote !== null) {
        freeHeld(memory, storage.tags);
        storage.tags = capacity === 0 ? noTags : allocateArray(memory, Uint32Array, capacity).fill(startTag);
    }
    storage.values.length = 0;
    if (!storage.ticked) return;
    const aliased = alias(storage.layout);
    freeHeld(memory, storage.added);
    if (!aliased) freeHeld(memory, storage.changed);
    freeHeld(memory, storage.chunkAdded);
    if (!aliased) freeHeld(memory, storage.chunkChanged);
    freeHeld(memory, storage.blockAdded);
    if (!aliased) freeHeld(memory, storage.blockChanged);
    storage.columnChanged = 0;
    if (capacity === 0) {
        storage.added = storage.changed = storage.chunkAdded = storage.chunkChanged = storage.blockAdded = storage.blockChanged = noTicks;
        return;
    }
    // As it starts: new rows' ticks are written as they arrive.
    const { oldestTick } = memory;
    storage.added = allocateArray(memory, Uint32Array, capacity).fill(oldestTick);
    storage.changed = aliased ? storage.added : allocateArray(memory, Uint32Array, capacity).fill(oldestTick);
    storage.chunkAdded = allocateArray(memory, Uint32Array, chunksFor(capacity)).fill(oldestTick);
    storage.chunkChanged = aliased ? storage.chunkAdded : allocateArray(memory, Uint32Array, chunksFor(capacity)).fill(oldestTick);
    storage.blockAdded = allocateArray(memory, Uint32Array, blocksFor(capacity)).fill(oldestTick);
    storage.blockChanged = aliased ? storage.blockAdded : allocateArray(memory, Uint32Array, blocksFor(capacity)).fill(oldestTick);
};

/**
 * Lets go of an empty archetype's arrays: past its first capacity, for one reclaimed, whose next rows likely come soon,
 * as an entity crossing cells brings them; or all of them, `whole`, for one the resource entity left. Its storages
 * stay, so the edges that name them do.
 */
export const release = (memory: Memory, archetype: Archetype, whole = false): void => {
    const capacity = whole ? 0 : Math.min(archetype.capacity, startingCapacity(archetype.resource));
    if (archetype.capacity === capacity) return;
    for (const storage of archetype.storages) reset(memory, storage, capacity);
    freeHeld(memory, archetype.entities);
    archetype.entities = capacity === 0 ? noEntities : allocateArray(memory, Float64Array, capacity);
    archetype.capacity = capacity;
    bump(archetype);
};

/** Grows once to fit `needed` rows, so a sync point adding many doesn't double over and over. */
export const ensureCapacity = (memory: Memory, archetype: Archetype, needed: number): void => {
    if (needed <= archetype.capacity) return;
    let capacity = Math.max(archetype.capacity, startingCapacity(archetype.resource));
    while (capacity < needed) capacity *= 2;
    grow(memory, archetype, capacity);
};

/** Appends a row for `entity`, growing if full. Component values and ticks are left for the caller to write. */
export const insertRow = (memory: Memory, archetype: Archetype, entity: number): number => {
    if (archetype.count === archetype.capacity) grow(memory, archetype);
    const row = archetype.count++;
    archetype.entities[row] = entity;
    return row;
};

/** Copies one element of `stride` bytes: by 32-bit words when it's a multiple of 4, which every GPU layout is. */
const copyElement = (from: Views, fromRow: number, to: Views, toRow: number, stride: number): void => {
    if ((stride & 3) === 0) {
        const words = stride >> 2;
        const source = fromRow * words;
        const target = toRow * words;
        for (let i = 0; i < words; i++) to.u32[target + i] = from.u32[source + i];
        return;
    }
    const source = fromRow * stride;
    const target = toRow * stride;
    for (let i = 0; i < stride; i++) to.u8[target + i] = from.u8[source + i];
};

/** Copies one component's value, not its ticks, between rows of storages with the same layout. */
export const copyValue = (from: Storage, fromRow: number, to: Storage, toRow: number): void => {
    const { layout, words } = from;
    if (words > 0) {
        const source = from.views.u32;
        const target = to.views.u32;
        const s = fromRow * words;
        const t = toRow * words;
        for (let i = 0; i < words; i++) target[t + i] = source[s + i];
    }
    else if (layout.kind === "linear") copyElement(from.views, fromRow, to.views, toRow, layout.stride);
    // A string's record goes with its value: its handle moves, and isn't let go.
    else if (layout.kind === "string") {
        to.views.u32[toRow] = from.views.u32[fromRow];
        to.values[toRow] = from.values[fromRow];
    }
    else if (layout.kind === "object") {
        if (to.remote === null) to.values[toRow] = from.values[fromRow];
        else to.tags[toRow] = from.tags[fromRow];
    }
};

/** Copies one component's value and ticks between rows of storages with the same layout. */
export const copyCell = (from: Storage, fromRow: number, to: Storage, toRow: number): void => {
    copyValue(from, fromRow, to, toRow);
    // A component keeps ticks in every archetype or in none.
    if (!to.ticked) return;
    const added = from.added[fromRow];
    const changed = from.changed[fromRow];
    to.added[toRow] = added;
    to.changed[toRow] = changed;
    // A block's and a chunk's tick are the newest of their rows, so a row moving in can raise them.
    const block = toRow >> blockShift;
    if (newer(added, to.blockAdded[block])) to.blockAdded[block] = added;
    if (newer(changed, to.blockChanged[block])) to.blockChanged[block] = changed;
    const chunk = toRow >> chunkShift;
    if (newer(added, to.chunkAdded[chunk])) to.chunkAdded[chunk] = added;
    if (newer(changed, to.chunkChanged[chunk])) to.chunkChanged[chunk] = changed;
};

/** Removes a row by moving the last row into it. Returns the moved entity, or -1 if the removed row was last. */
export const swapRemove = (archetype: Archetype, row: number): number => {
    const last = --archetype.count;
    if (row === last && !archetype.objects) return -1;
    const moved = row === last ? -1 : archetype.entities[last];
    for (const storage of archetype.storages) {
        if (moved !== -1) copyCell(storage, last, storage, row);
        if (storage.layout.kind === "object" && storage.remote === null) storage.values[last] = undefined;
        // A string's record went with the row's entity or was let go; the row past the count holds none.
        else if (storage.layout.kind === "string") {
            storage.values[last] = undefined;
            storage.views.u32[last] = 0;
        }
    }
    if (moved !== -1) archetype.entities[row] = moved;
    return moved;
};

/**
 * Gives a storage's objects to the joined thread `log` is for: its values are released, every row starting there at
 * its start, and its tags are kept in their place. Allocates, so it runs only between runs.
 */
export const makeRemote = (memory: Memory, archetype: Archetype, storage: Storage, log: MoveLog): void => {
    storage.remote = log;
    storage.tags = archetype.capacity === 0 ? noTags : allocateArray(memory, Uint32Array, archetype.capacity).fill(startTag);
    storage.values.length = 0;
    if (archetype.logs === null) archetype.logs = [log];
    else if (!archetype.logs.includes(log)) archetype.logs.push(log);
    if (!log.archetypes.includes(archetype)) log.archetypes.push(archetype);
    bump(archetype);
};

/**
 * Takes a storage's objects back from a joined thread that's gone: each row at the value its tag names, `null` or its
 * start, since a slot's value was the thread's. Allocates, so it runs only between runs.
 */
export const makeLocal = (memory: Memory, archetype: Archetype, storage: Storage, start: unknown): void => {
    const log = storage.remote;
    if (log === null) return;
    for (let row = 0; row < archetype.count; row++) storage.values[row] = storage.tags[row] === nullTag ? null : start;
    freeHeld(memory, storage.tags);
    storage.tags = noTags;
    storage.remote = null;
    if (!archetype.storages.some(other => other.remote === log)) {
        const logs = (archetype.logs ?? []).filter(other => other !== log);
        archetype.logs = logs.length === 0 ? null : logs;
        log.archetypes.splice(log.archetypes.indexOf(archetype), 1);
    }
    bump(archetype);
};
