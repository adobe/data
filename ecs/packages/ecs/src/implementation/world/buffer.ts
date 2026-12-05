// © 2026 Adobe. MIT License. See /LICENSE for details.
import { viewsOf, type Layout, type Views } from '../../interface/registry/layout.js';
import type { KernelCommands } from './kernel.js';
import type { Positional, SpawnBatch } from './staging.js';

export const spawnCommand = 0;
export const despawnCommand = 1;
export const addCommand = 2;
export const removeCommand = 3;
/**
 * Names the ids of its query's `with`, then of its `not`, and with a `where`, last, `despawnWhereHolds`, whose value is
 * whether an archetype holds the `where`'s values; its entity is how many are of `with`.
 */
export const despawnWhereCommand = 4;
/** The id a `despawnWhere` names its `where` by, which no component has. */
export const despawnWhereHolds = -1;

/** Rows `start` to `end` of a kernel's spawn batch, committed in its buffer's place in merge order. */
export type Staged = { batch: SpawnBatch; start: number; end: number };

/**
 * Commands as parallel arrays with explicit counts, reused between runs, so issuing a command allocates nothing.
 * Command `c` names components `ids[starts[c]]` up to the next command's start, with `values` alongside (unused for
 * `remove`). A buffer drained from a worker's command ring keeps its structs' values as bytes in the ring, in their
 * storages' layout, at `offsets` into `bytes`. A kernel's spawns are staged in batches instead, and its buffer lists
 * their rows in `staged`, which the sync point commits before any command.
 */
export type CommandBuffer = {
    count: number;
    kinds: Uint8Array;
    /** By command: the list of components a list add or remove names, by its index among the world's lists, or -1. */
    shapes: Int32Array;
    entities: Float64Array;
    starts: Int32Array;
    /** Components named so far, across commands. */
    named: number;
    ids: Int32Array;
    readonly values: unknown[];
    /** Values past this are `undefined`: those up to it are let go of when the buffer is cleared. */
    valued: number;
    /** For a drained buffer, where its values' bytes are; null for a buffer of values alone. */
    bytes: Views | null;
    /** With `bytes`, by component named: its value's first byte there, or -1 for a value in `values`. */
    offsets: Int32Array;
    /** The first `stagedCount` entries are this buffer's; the rest are kept for reuse. */
    readonly staged: Staged[];
    stagedCount: number;
    /**
     * Runs of commands alike but for their entities, as `rows` issues, five numbers each: its first command, the one
     * after its last, the row its first entity was read at in its source, `runSources`' entry, for a source read at
     * stride 1 alone, its kind, and while its commands past the first are yet to be written, the one component it names,
     * or -2 for none, else -1. Their entities are written, and the first's kind, component and where its components start and end;
     * `expandRuns` writes the rest, before anything but planning them as a block reads them.
     */
    readonly runs: number[];
    /** How many runs have commands yet to be written. */
    pending: number;
    /** By run: the array its entities were read from, row by row, or null. */
    readonly runSources: (Float64Array | null)[];
    /**
     * Values a run gives all its commands, not yet written to `values`: each the first component it names, the one
     * after its last, and the value. `writeDeferred` writes them, before anything but an alike block reads `values`.
     */
    readonly deferred: unknown[];
};

export const createBuffer = (capacity = 16): CommandBuffer => ({
    count: 0,
    kinds: new Uint8Array(capacity),
    shapes: new Int32Array(capacity),
    entities: new Float64Array(capacity),
    starts: new Int32Array(capacity),
    named: 0,
    ids: new Int32Array(capacity * 4),
    values: [],
    valued: 0,
    bytes: null,
    offsets: new Int32Array(0),
    staged: [],
    stagedCount: 0,
    runs: [],
    pending: 0,
    runSources: [],
    deferred: [],
});

/** No commands; never written. */
export const emptyBuffer: CommandBuffer = createBuffer(0);

export const clearBuffer = (buffer: CommandBuffer): void => {
    // Releases values for collection; the arrays keep their storage for the next run.
    buffer.values.fill(undefined, 0, buffer.valued);
    buffer.valued = 0;
    buffer.bytes = null;
    buffer.count = 0;
    buffer.named = 0;
    buffer.stagedCount = 0;
    buffer.runs.length = 0;
    buffer.pending = 0;
    buffer.runSources.length = 0;
    buffer.deferred.length = 0;
};

/** Writes the values runs deferred. */
export const writeDeferred = (buffer: CommandBuffer): void => {
    const { deferred, values } = buffer;
    for (let d = 0; d < deferred.length; d += 3) {
        const end = Number(deferred[d + 1]);
        values.fill(deferred[d + 2], Number(deferred[d]), end);
        if (end > buffer.valued) buffer.valued = end;
    }
    deferred.length = 0;
};

/** Component `k`'s value, deferred or written. */
export const deferredValueAt = (buffer: CommandBuffer, k: number): unknown => {
    const { deferred } = buffer;
    for (let d = 0; d < deferred.length; d += 3) if (Number(deferred[d]) <= k && k < Number(deferred[d + 1])) return deferred[d + 2];
    return buffer.values[k];
};

/** Adds rows `start` to `end` of a batch to the buffer's staged spawns. */
export const stage = (buffer: CommandBuffer, batch: SpawnBatch, start: number, end: number): void => {
    const entry = buffer.staged[buffer.stagedCount];
    if (entry === undefined) buffer.staged.push({ batch, start, end });
    else {
        entry.batch = batch;
        entry.start = start;
        entry.end = end;
    }
    buffer.stagedCount++;
};

const grown = <T extends Uint8Array | Float64Array | Int32Array>(array: T, create: (length: number) => T): T => {
    const larger = create(array.length * 2);
    larger.set(array);
    return larger;
};

/** Starts a command; name its components with `pushComponent` right after. */
/** Room for more commands: outlined, so `pushCommand` stays small enough to inline into the systems issuing them. */
const growCommands = (buffer: CommandBuffer): void => {
    buffer.kinds = grown(buffer.kinds, length => new Uint8Array(length));
    buffer.shapes = grown(buffer.shapes, length => new Int32Array(length));
    buffer.entities = grown(buffer.entities, length => new Float64Array(length));
    buffer.starts = grown(buffer.starts, length => new Int32Array(length));
};

export const pushCommand = (buffer: CommandBuffer, kind: number, entity: number): void => {
    if (buffer.count === buffer.kinds.length) growCommands(buffer);
    buffer.kinds[buffer.count] = kind;
    buffer.shapes[buffer.count] = -1;
    buffer.entities[buffer.count] = entity;
    buffer.starts[buffer.count] = buffer.named;
    buffer.count++;
};

/** Room for more component ids, outlined as `growCommands` is. */
const growIds = (buffer: CommandBuffer): void => {
    buffer.ids = grown(buffer.ids, length => new Int32Array(length));
};

export const pushComponent = (buffer: CommandBuffer, id: number, value: unknown): void => {
    if (buffer.named === buffer.ids.length) growIds(buffer);
    buffer.ids[buffer.named] = id;
    buffer.values[buffer.named] = value;
    buffer.named++;
    if (value !== undefined) buffer.valued = buffer.named;
};

/** A component value read out of bytes in a general layout, copied to row 0 here first; grown for larger layouts. */
let scratch = viewsOf(new ArrayBuffer(256), 0, 256);

/** Component `k`'s value: as given, or decoded from its bytes. */
export const valueAt = (buffer: CommandBuffer, k: number, layouts: readonly Layout[]): unknown => {
    const { bytes } = buffer;
    if (bytes === null || buffer.offsets[k] < 0) return buffer.values[k];
    const layout = layouts[buffer.ids[k]];
    if (layout.kind !== "linear") return undefined;
    const { stride } = layout;
    if (stride > scratch.u8.length) scratch = viewsOf(new ArrayBuffer(stride * 2), 0, stride * 2);
    const offset = buffer.offsets[k];
    scratch.u8.set(bytes.u8.subarray(offset, offset + stride));
    return layout.read(scratch, 0);
};

/** Component `k`'s value as a reference, an entity: one f64 in its bytes. */
export const referenceAt = (buffer: CommandBuffer, k: number): number => {
    const { bytes } = buffer;
    return bytes === null || buffer.offsets[k] < 0 ? Number(buffer.values[k]) : bytes.f64[buffer.offsets[k] >> 3];
};

/** Run fields, `CommandBuffer.runs`. */
const runFields = 5;

/** The end of the run of commands alike `command` is in, or -1 outside any. */
export const runEndOf = (buffer: CommandBuffer, command: number): number => {
    const { runs } = buffer;
    for (let r = 0; r < runs.length; r += runFields) if (runs[r] <= command && command < runs[r + 1]) return runs[r + 1];
    return -1;
};

/** Whether `command` is the first of a run whose commands are yet to be written. */
export const pendingRunAt = (buffer: CommandBuffer, command: number): boolean => {
    const { runs } = buffer;
    for (let r = 0; r < runs.length; r += runFields) if (runs[r] === command) return runs[r + 4] !== -1;
    return false;
};

/** The first command after `command` that begins a run whose commands are yet to be written, or the buffer's count. */
export const nextPendingRun = (buffer: CommandBuffer, command: number): number => {
    const { runs } = buffer;
    let next = buffer.count;
    for (let r = 0; r < runs.length; r += runFields) if (runs[r + 4] !== -1 && runs[r] > command && runs[r] < next) next = runs[r];
    return next;
};

/** Writes the commands of runs yet to be written. */
export const expandRuns = (buffer: CommandBuffer): void => {
    const { runs, kinds, shapes, starts, ids } = buffer;
    for (let r = 0; r < runs.length; r += runFields) {
        const id = runs[r + 4];
        if (id === -1) continue;
        const first = runs[r];
        const end = runs[r + 1];
        const named = starts[first];
        kinds.fill(runs[r + 3], first, end);
        shapes.fill(-1, first, end);
        if (id === -2) starts.fill(named, first, end);
        else {
            for (let k = first, at = named; k < end; k++, at++) starts[k] = at;
            ids.fill(id, named, named + end - first);
        }
        runs[r + 4] = -1;
    }
    buffer.pending = 0;
};

/**
 * Whether `command`'s run read its entities from `source` row by row, its entity there at `row`: then its commands
 * name `source`'s rows in order from `row`, which no sync point has moved since.
 */
export const runReadFrom = (buffer: CommandBuffer, command: number, source: Float64Array, row: number): boolean => {
    const { runs } = buffer;
    for (let r = 0; r < runs.length; r += runFields) {
        if (runs[r] <= command && command < runs[r + 1]) return buffer.runSources[r / runFields] === source && runs[r + 2] + command - runs[r] === row;
    }
    return false;
};

export const endOf = (buffer: CommandBuffer, command: number): number =>
    command + 1 < buffer.count ? buffer.starts[command + 1] : buffer.named;

/**
 * Commands for a kernel, writing straight into a buffer: `ids` maps the kernel's key indexes to component ids, and
 * `starts` to what each starts at, written for an `undefined` value. `target.buffer` may be replaced between calls.
 * `spawners` stage the kernel's spawns, by spawn list.
 */
export const createKernelCommands = (target: { readonly buffer: CommandBuffer }, ids: readonly number[], starts: readonly unknown[], spawners: readonly Positional[]): KernelCommands => ({
    spawners,
    // Each writes the buffer itself rather than through pushCommand and pushComponent: a kernel's row loop inlines one
    // call, and a second one left as a call boxes every entity, which ids past 2^32 make a double.
    begin: (kind, entity) => {
        const buffer = target.buffer;
        const count = buffer.count;
        if (count === buffer.kinds.length) growCommands(buffer);
        buffer.kinds[count] = kind;
        buffer.shapes[count] = -1;
        buffer.entities[count] = entity;
        buffer.starts[count] = buffer.named;
        buffer.count = count + 1;
    },
    value: (key, value) => {
        const buffer = target.buffer;
        const named = buffer.named;
        if (named === buffer.ids.length) growIds(buffer);
        buffer.ids[named] = ids[key];
        buffer.values[named] = value === undefined ? starts[key] : value;
        buffer.named = buffer.valued = named + 1;
    },
    component: key => {
        const buffer = target.buffer;
        const named = buffer.named;
        if (named === buffer.ids.length) growIds(buffer);
        buffer.ids[named] = ids[key];
        buffer.values[named] = undefined;
        buffer.named = named + 1;
    },
    rows: (kind, entities, start, end, stride, offset, keys, values) => {
        const buffer = target.buffer;
        const count = end - start;
        if (count <= 0) return;
        const width = keys.length;
        const first = buffer.count;
        const named = buffer.named;
        while (first + count > buffer.kinds.length) growCommands(buffer);
        while (named + count * width > buffer.ids.length) growIds(buffer);
        if (stride === 1) buffer.entities.set(entities.subarray(start + offset, end + offset), first);
        else for (let k = 0; k < count; k++) buffer.entities[first + k] = entities[(start + k) * stride + offset];
        const commandStarts = buffer.starts;
        const bufferIds = buffer.ids;
        const bufferValues = buffer.values;
        let pendingId = -1;
        if (width === 0) {
            buffer.kinds[first] = kind;
            buffer.shapes[first] = -1;
            commandStarts[first] = named;
            if (count > 1) {
                commandStarts[first + 1] = named;
                pendingId = -2;
                buffer.pending++;
            }
        }
        else if (width === 1) {
            const id = ids[keys[0]];
            const value = values[0] === undefined && kind === addCommand ? starts[keys[0]] : values[0];
            // The first command is written, and where its one component ends; the rest wait for `expandRuns`.
            buffer.kinds[first] = kind;
            buffer.shapes[first] = -1;
            commandStarts[first] = named;
            if (count > 1) commandStarts[first + 1] = named + 1;
            bufferIds[named] = id;
            if (count > 1) {
                pendingId = id;
                buffer.pending++;
            }
            // Appended past where the array reaches, so it stays packed. A value is deferred, as most are only read once;
            // undefined is filled only where `valued` says the array may hold something else.
            for (let at = bufferValues.length; at < named + count; at++) bufferValues.push(undefined);
            if (value !== undefined) buffer.deferred.push(named, named + count, value);
            else if (buffer.valued > named) bufferValues.fill(undefined, named, Math.min(buffer.valued, named + count));
        }
        else {
            buffer.kinds.fill(kind, first, first + count);
            buffer.shapes.fill(-1, first, first + count);
            for (let k = first, at = named; k < first + count; k++, at += width) commandStarts[k] = at;
            const given = keys.map((key, i) => values[i] === undefined && kind === addCommand ? starts[key] : values[i]);
            for (let k = 0, at = named; k < count; k++) {
                for (let i = 0; i < width; i++, at++) {
                    bufferIds[at] = ids[keys[i]];
                    bufferValues[at] = given[i];
                }
            }
            buffer.valued = named + count * width;
        }
        buffer.count = first + count;
        buffer.named = named + count * width;
        buffer.runs.push(first, first + count, start + offset, kind, pendingId);
        buffer.runSources.push(stride === 1 ? entities : null);
    },
});
