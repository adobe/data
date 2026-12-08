// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { SyncSystem } from '../../interface/system/sync-system.js';
import { viewsOf, type Layout } from '../../interface/registry/layout.js';
import { pushReleased, type Released } from './entities.js';
import type { Memory } from './memory.js';
import type { StringStore } from './strings.js';
import { logRanThroughWord, logStopsWord, type MoveLog } from './move-log.js';
import { entityWords, rowWord } from './entities.js';

// Stop lists (threads.md, "Exited systems on other threads"): what a joined thread's exited systems need of the entities a sync
// point stops, written by the world's thread before it applies, one block per sync point with stops, which the thread
// reads as it replays that sync and acknowledges by the sync it ran its stops through.
//
// A block's words: its sync, modulo 2^32; the next block's offset, stored once it's written, 0 until then; its groups;
// its bytes. Then a group per exited system with stops, in the world's exited system order: its index on the thread, its stops,
// its bytes; then as columns, each on 8 bytes, every stop's entity (f64), its archetype and row before apply (u32), the
// tag of each object it reads (u32), and the value of each linear struct it reads in that component's layout, or for a
// string, the handle of a copy of its record; then its resources as they were before apply: the handle of a copy of
// each string resource it reads (u32), then each linear resource it reads in its layout, each on 8 bytes. Copies of
// records are freed with the block, since the thread may read them sync points later.

export const blockSyncWord = 0;
export const blockNextWord = 1;
export const blockGroupsWord = 2;
export const blockBytesWord = 3;
export const blockHeaderBytes = 16;
export const groupIndexWord = 0;
export const groupCountWord = 1;
export const groupBytesWord = 2;
export const groupHeaderBytes = 16;

const align = (bytes: number): number => (bytes + 7) & ~7;

/** Where a group of `count` stops keeps its entities, archetypes and rows, past its header. */
export const entitiesAt = (group: number): number => group + groupHeaderBytes;
export const archetypesAt = (group: number, count: number): number => group + groupHeaderBytes + 8 * count;
export const rowsAt = (group: number, count: number): number => group + groupHeaderBytes + 12 * count;
/** Where a group's tags of its `object`th object read start. */
export const tagsAt = (group: number, count: number, object: number): number => group + groupHeaderBytes + 16 * count + object * align(4 * count);
/** Where a group's linear values start, after the tags of its `objects` object reads. */
export const valuesAt = (group: number, count: number, objects: number): number => tagsAt(group, count, objects);
/** Bytes of one linear read's column of `count` values of `stride` bytes. */
export const columnBytes = (count: number, stride: number): number => align(count * stride);

/**
 * Where each linear resource's copy starts past a group's columns, after the handles of `strings` string resources,
 * for linear resources of `strides` bytes; then the bytes of them all.
 */
export const resourceOffsetsOf = (strings: number, strides: readonly number[]): number[] => {
    const offsets: number[] = [];
    let at = align(4 * strings);
    for (const stride of strides) {
        offsets.push(at);
        at += align(stride);
    }
    offsets.push(at);
    return offsets;
};

/**
 * Bytes of a group of `count` stops of an exited system reading `objects` objects, linear values of `strides` bytes and
 * `resources` bytes of resources.
 */
const groupBytes = (count: number, objects: number, strides: readonly number[], resources: number): number => {
    let bytes = valuesAt(0, count, objects);
    for (const stride of strides) bytes += columnBytes(count, stride);
    return bytes + resources;
};

/** One of a joined thread's exited systems, as the world writes its stops. */
export type StopsOf = {
    readonly syncSystem: SyncSystem;
    /** Its index on the thread. */
    readonly index: number;
    /** The components of its object reads, then of its linear reads with their strides, in its `read` order. */
    readonly objects: readonly number[];
    readonly linear: readonly number[];
    readonly strides: readonly number[];
    /** By linear read: whether it's a string's handles, whose records the block holds copies of. */
    readonly copies: readonly boolean[];
    /**
     * The string resources it reads, then its linear resources with their strides, in its context's order, which each
     * group holds copies of; and where each linear one's copy starts past the group's columns, then their bytes.
     */
    readonly stringResources: readonly number[];
    readonly linearResources: readonly number[];
    readonly resourceStrides: readonly number[];
    readonly resourceOffsets: readonly number[];
    /** What its string and linear resources start at, with the linear ones' layouts, for one the world doesn't hold. */
    readonly stringStarts: readonly unknown[];
    readonly linearStarts: readonly unknown[];
    readonly resourceLayouts: readonly Layout[];
    /** This sync point's stops, as plan entries, reused by every sync point. */
    readonly entries: number[];
};

/** A block the thread hasn't acknowledged, or the newest it has, which it still reads the next block's offset from. */
type Written = {
    readonly offset: number;
    readonly bytes: number;
    readonly sync: number;
    /** Indexes of despawned entities, held until the thread acknowledges. */
    readonly held: number[];
    /** Its exited systems and their stops, reported if the thread is gone before it acknowledges. */
    readonly stopped: readonly (readonly [SyncSystem, number])[];
    /** The copies of strings' records its stops hold, let go once the thread acknowledges. */
    readonly strings: number[];
    acknowledged: boolean;
};

/** The world's end of a joined thread's stop lists. */
export type StopWriter = {
    readonly memory: Memory;
    readonly log: MoveLog;
    /** The world's records of strings, which stops copy. */
    readonly strings: StringStore | null;
    /** Exited systems with stops this sync point, in order, whose block is written once every exited system ran. */
    readonly staged: StopsOf[];
    readonly written: Written[];
    /** Whether a block was written since the thread was last woken. */
    unwoken: boolean;
};

export const createStopWriter = (memory: Memory, log: MoveLog, strings: StringStore | null): StopWriter => ({ memory, log, strings, staged: [], written: [], unwoken: false });

/**
 * Indexes of entities despawned with stops of joined threads' exited systems: by index, how many threads haven't
 * acknowledged the stop, so the sync point kills them without releasing them; and how many are held.
 */
export type Holds = { counts: Int32Array; size: number };

export const createHolds = (): Holds => ({ counts: new Int32Array(0), size: 0 });

const hold = (holds: Holds, index: number): void => {
    if (index >= holds.counts.length) {
        const counts = new Int32Array(Math.max(index + 1, 2 * holds.counts.length, 1024));
        counts.set(holds.counts);
        holds.counts = counts;
    }
    if (holds.counts[index]++ === 0) holds.size++;
};

/**
 * Writes the handles of copies of a string's records at word `at`, for a group's `count` stops at the archetypes and
 * rows its words there name, keeping each copy in `copied`. Copying may grow the memory, which leaves `u32` over the
 * block as it was: it's shared.
 */
const copyStrings = (strings: StringStore, copied: number[], u32: Uint32Array, at: number, count: number, archetypeWords: number, rowWords: number, id: number, archetypes: StopSource["archetypes"]): void => {
    let archetype = -1;
    let handles: Uint32Array | undefined;
    for (let i = 0; i < count; i++) {
        if (u32[archetypeWords + i] !== archetype) {
            archetype = u32[archetypeWords + i];
            handles = archetypes[archetype].storageById[id]?.views.u32;
        }
        if (handles === undefined) continue;
        const copy = strings.copy(handles[u32[rowWords + i]]);
        copied.push(copy);
        u32[at + i] = copy;
    }
};

/** A storage as stops are copied from it: its tags, or its linear values. */
type Copied = { readonly tags: Uint32Array; readonly views: { readonly u8: Uint8Array; readonly u32: Uint32Array } };

/**
 * What a sync point's stops come from: entries' entities and archetypes before apply, the entity table's rows, and the
 * resource entity's archetype and row, -1 without one.
 */
export type StopSource = {
    readonly entity: Float64Array;
    readonly from: Int32Array;
    readonly despawned: Uint8Array;
    readonly archetypes: readonly { readonly storageById: readonly (Copied | undefined)[] }[];
    /** The entity table, `entityWords` words a record. */
    readonly table: Int32Array;
    readonly holds: Holds;
    readonly resourceArchetype: number;
    readonly resourceRow: number;
};

/**
 * Writes the block of a sync point's staged stops, before it applies: entities, archetypes and rows, tags and linear
 * values, copied from the rows they're at, a column at a time; despawned entities' indexes held. Links it after the
 * last block.
 */
export const writeStops = (writer: StopWriter, sync: number, source: StopSource): void => {
    const { staged, memory } = writer;
    if (staged.length === 0) return;
    let bytes = blockHeaderBytes;
    for (const stops of staged) bytes += groupBytes(stops.entries.length, stops.objects.length, stops.strides, stops.resourceOffsets[stops.linearResources.length]);
    const offset = memory.allocate(bytes);
    const buffer = memory.memory.buffer;
    const u8 = new Uint8Array(buffer);
    const u32 = new Uint32Array(buffer);
    const f64 = new Float64Array(buffer);
    const held: number[] = [];
    const stopped: (readonly [SyncSystem, number])[] = [];
    const copied: number[] = [];
    u32[(offset >> 2) + blockSyncWord] = sync >>> 0;
    u32[(offset >> 2) + blockNextWord] = 0;
    u32[(offset >> 2) + blockGroupsWord] = staged.length;
    u32[(offset >> 2) + blockBytesWord] = bytes;
    let group = offset + blockHeaderBytes;
    const { entity, from, despawned, archetypes, table, holds } = source;
    for (const stops of staged) {
        const { entries, objects, linear, strides, copies, stringResources, linearResources, resourceStrides, resourceOffsets } = stops;
        const count = entries.length;
        const size = groupBytes(count, objects.length, strides, resourceOffsets[linearResources.length]);
        u32[(group >> 2) + groupIndexWord] = stops.index;
        u32[(group >> 2) + groupCountWord] = count;
        u32[(group >> 2) + groupBytesWord] = size;
        const entityAt = entitiesAt(group) >> 3;
        const archetypeWords = archetypesAt(group, count) >> 2;
        const rowWords = rowsAt(group, count) >> 2;
        for (let i = 0; i < count; i++) {
            const entry = entries[i];
            const stoppedEntity = entity[entry];
            const index = stoppedEntity >>> 0;
            f64[entityAt + i] = stoppedEntity;
            u32[archetypeWords + i] = from[entry];
            u32[rowWords + i] = table[index * entityWords + rowWord];
            if (despawned[entry] === 1) {
                hold(holds, index);
                held.push(index);
            }
        }
        for (let k = 0; k < objects.length; k++) {
            const tagWords = tagsAt(group, count, k) >> 2;
            const id = objects[k];
            let archetype = -1;
            let tags: Uint32Array | undefined;
            for (let i = 0; i < count; i++) {
                if (u32[archetypeWords + i] !== archetype) {
                    archetype = u32[archetypeWords + i];
                    tags = archetypes[archetype].storageById[id]?.tags;
                }
                u32[tagWords + i] = tags?.[u32[rowWords + i]] ?? 0;
            }
        }
        let column = valuesAt(group, count, objects.length);
        for (let k = 0; k < linear.length; k++) {
            const stride = strides[k];
            const id = linear[k];
            const words = (stride & 3) === 0 ? stride >> 2 : 0;
            let archetype = -1;
            let values: Copied["views"] | undefined;
            if (copies[k] && writer.strings !== null) {
                copyStrings(writer.strings, copied, u32, column >> 2, count, archetypeWords, rowWords, id, archetypes);
                column += columnBytes(count, stride);
                continue;
            }
            for (let i = 0; i < count; i++) {
                if (u32[archetypeWords + i] !== archetype) {
                    archetype = u32[archetypeWords + i];
                    values = archetypes[archetype].storageById[id]?.views;
                }
                if (values === undefined) continue;
                const row = u32[rowWords + i];
                if (words > 0) {
                    const source = values.u32;
                    const target = (column >> 2) + i * words;
                    for (let w = 0; w < words; w++) u32[target + w] = source[row * words + w];
                }
                else {
                    const source = values.u8;
                    const target = column + i * stride;
                    for (let b = 0; b < stride; b++) u8[target + b] = source[row * stride + b];
                }
            }
            column += columnBytes(count, stride);
        }
        // As before apply, as its components are: the thread may read them after the resources are written again.
        if (stringResources.length > 0 || linearResources.length > 0) {
            const { strings } = writer;
            const { resourceRow } = source;
            const storageById = source.resourceArchetype < 0 ? undefined : archetypes[source.resourceArchetype].storageById;
            for (let k = 0; k < stringResources.length; k++) {
                const handles = storageById?.[stringResources[k]]?.views.u32;
                // Without the resource, unreachable while an exited system activates only once its resources exist: its start.
                const start = stops.stringStarts[k];
                const copy = strings === null ? 0 : handles !== undefined ? strings.copy(handles[resourceRow]) : typeof start === "string" ? strings.write(start) : 0;
                if (copy !== 0) copied.push(copy);
                u32[(column >> 2) + k] = copy;
            }
            for (let k = 0; k < linearResources.length; k++) {
                const values = storageById?.[linearResources[k]]?.views;
                const stride = resourceStrides[k];
                const target = column + resourceOffsets[k];
                if (values === undefined) {
                    // Unreachable while an exited system activates only once its resources exist: its start.
                    const layout = stops.resourceLayouts[k];
                    if (layout.kind === "linear") layout.write(viewsOf(buffer, target, stride), 0, stops.linearStarts[k]);
                    continue;
                }
                if ((stride & 3) === 0) {
                    const words = stride >> 2;
                    for (let w = 0; w < words; w++) u32[(target >> 2) + w] = values.u32[resourceRow * words + w];
                }
                else for (let b = 0; b < stride; b++) u8[target + b] = values.u8[resourceRow * stride + b];
            }
        }
        stopped.push([stops.syncSystem, count]);
        group += size;
        entries.length = 0;
    }
    staged.length = 0;
    const last = writer.written.at(-1);
    // Stored last, so the thread reads the block only once it's whole.
    if (last === undefined) Atomics.store(writer.log.header, logStopsWord, offset);
    else Atomics.store(u32, (last.offset >> 2) + blockNextWord, offset);
    writer.written.push({ offset, bytes, sync: sync >>> 0, held, stopped, strings: copied, acknowledged: false });
    writer.unwoken = true;
};

/** Lets go of the copies of strings' records a block's stops hold. */
const letGo = (writer: StopWriter, block: Written): void => {
    const { strings } = writer;
    if (strings !== null) for (let k = 0; k < block.strings.length; k++) strings.retire(block.strings[k]);
    block.strings.length = 0;
};

/** Returns a held index once no thread will run its stop any more: it's reusable after the sync point. */
const unhold = (holds: Holds, released: Released, held: readonly number[]): void => {
    const { counts } = holds;
    for (const index of held) {
        if (--counts[index] !== 0) continue;
        holds.size--;
        pushReleased(released, index);
    }
};

/**
 * Takes up what the thread acknowledged: blocks through the sync it ran its stops through return their held indexes, and
 * all but the newest of them are freed, since the thread reads the next block's offset from that one.
 */
export const settleStops = (writer: StopWriter, holds: Holds, released: Released): void => {
    const { written, memory } = writer;
    if (written.length === 0) return;
    const ranThrough = Atomics.load(writer.log.header, logRanThroughWord) >>> 0;
    let newest = -1;
    for (let k = 0; k < written.length; k++) {
        const block = written[k];
        if (((ranThrough - block.sync) | 0) < 0) break;
        if (!block.acknowledged) {
            block.acknowledged = true;
            unhold(holds, released, block.held);
            letGo(writer, block);
        }
        newest = k;
    }
    for (let k = 0; k < newest; k++) memory.free(written[k].offset, written[k].bytes);
    if (newest > 0) written.splice(0, newest);
};

/**
 * Once the thread is gone: every held index returns, and each exited system with stops it never acknowledged is a `"thread"`
 * failure of the next sync point's run.
 */
export const endStops = (writer: StopWriter, holds: Holds, released: Released, label: string): { readonly syncSystem: SyncSystem; readonly error: Error; readonly kind: "thread" }[] => {
    settleStops(writer, holds, released);
    const missed = new Map<SyncSystem, number>();
    for (const block of writer.written) {
        if (block.acknowledged) continue;
        block.acknowledged = true;
        unhold(holds, released, block.held);
        letGo(writer, block);
        for (const [syncSystem, count] of block.stopped) missed.set(syncSystem, (missed.get(syncSystem) ?? 0) + count);
    }
    return [...missed].map(([syncSystem, count]) => ({
        syncSystem, kind: "thread",
        error: new Error(`Thread "${label}" is gone, so ${count === 1 ? "a stop" : `${count} stops`} of exited system "${syncSystem.name}" didn't run there.`),
    }));
};

/** Frees every block once the thread left: one that died may still be reading them. */
export const freeStops = (writer: StopWriter): void => {
    for (const block of writer.written) writer.memory.free(block.offset, block.bytes);
    writer.written.length = 0;
};
