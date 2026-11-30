// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ExitedSystem } from '../../interface/system/sync-system.js';
import { labelOf } from '../../interface/registry/index.js';
import { objectLayout, viewsOf, type Layout } from '../../interface/registry/layout.js';
import { writeOf } from './archetype.js';
import { emptyViews } from './arrays.js';
import { readCell } from './cells.js';
import { deliveredTags, logRanThroughWord, logStopsWord, nullTag, ownTag, slotTags, startTag } from './move-log.js';
import { deliveredValue, resourceValueOf, stagedValue, type Mirror, type Previously } from './mirror.js';
import type { WorkerError } from './protocol.js';
import { rowBinderOf, type Row, type RowArchetype, type RowHost, type RowStorage } from './rows.js';
import { holdsTextsOf } from './where.js';
import {
    archetypesAt, blockGroupsWord, blockHeaderBytes, blockNextWord, blockSyncWord, columnBytes, entitiesAt, groupBytesWord, groupCountWord,
    groupIndexWord, resourceOffsetsOf, rowsAt, tagsAt, valuesAt,
} from './stop-lists.js';
import type { Key } from './state.js';
import type { StringStore } from './strings.js';

// A joined thread's exited systems (threads.md, "Exited systems on other threads"): as it replays each sync, before that sync's
// entries apply, it runs them for the sync's stop list, reading the linear structs the world copied there and its own
// objects at the rows the stops name, then stores the sync it ran its stops through.

/** A storage of a joined thread's view, as its exited systems' rows read it. */
type StopStorage = RowStorage & { readonly component: number };
/** An archetype of a joined thread's view, as its systems see it. */
type StopArchetype = RowArchetype & { readonly components: readonly number[]; readonly resource: boolean; readonly storageById: readonly (StopStorage | undefined)[] };

/** What a joined thread gives its exited systems. */
export type ThreadExitedSystemsHost<A extends StopArchetype> = {
    readonly mirror: Mirror;
    /** Views of the memory, again once it grew. */
    readonly refresh: () => ArrayBufferLike;
    readonly rows: RowHost;
    readonly numberOf: (key: Key) => number;
    readonly layoutOf: (key: Key) => Layout | undefined;
    readonly archetypeAt: (id: number) => A | undefined;
    readonly countOf: (archetype: A) => number;
    readonly tableCount: () => number;
    readonly resourceRow: () => { readonly archetype: A; readonly row: number } | null;
    /** The records strings' columns name: a stop list's copies, for its strings. */
    readonly strings: StringStore;
    /** Posts what exited systems threw, by their index here, which the world reports out of band. */
    readonly failed: (errors: readonly (readonly [number, WorkerError])[]) => void;
};

const errorOf = (error: unknown): WorkerError =>
    error instanceof Error ? { name: error.name, message: error.message, stack: error.stack } : { name: "Error", message: String(error) };

const noTicks = new Float64Array(0);
const noTags = new Uint32Array(0);

/** One exited system here: what it matches and reads, its row binder, and its context. */
type ThreadExitedSystem = {
    readonly leaf: ExitedSystem;
    readonly required: readonly number[];
    readonly excluded: readonly number[];
    /** With a `where`: whether an archetype holds its values. */
    readonly holds: ((archetype: RowArchetype) => boolean) | null;
    /** Its reads by component: objects, with their starts, linear structs, with their layouts, and constants. */
    readonly objects: readonly number[];
    readonly starts: readonly unknown[];
    readonly linear: readonly number[];
    readonly layouts: readonly Layout[];
    readonly constants: readonly number[];
    readonly constantLayouts: readonly Layout[];
    readonly bind: (archetype: RowArchetype) => Row;
    /** Its optional components, which a stop's row has only where the entity's archetype did. */
    readonly optional: readonly number[];
    readonly context: object;
    /**
     * Resolves its resources: its thread's objects as it holds them, and the rest from the copies a group holds from
     * byte `copies`, as before its stops' sync point applied, or with -1, once the world is disposed, where they are.
     */
    readonly cells: (copies: number) => void;
    readonly body: (row: object, context: object) => void;
};

/** A storage a stop list's column holds, for a row over its stops. */
const columnStorage = (component: number, layout: Layout, views: RowStorage["views"], values: unknown[], strings: StringStore | null): StopStorage => ({
    component, layout, views, strings: layout.kind === "string" ? strings : null, values, ...writeOf(layout), ticked: false, added: noTicks, changed: noTicks, chunkAdded: noTicks, chunkChanged: noTicks, blockAdded: noTicks, blockChanged: noTicks, tags: noTags,
});

/**
 * The exited systems the world places on this thread, with what they run against: stop lists as the thread replays them,
 * and every row they match once the world is disposed.
 */
export const createThreadExitedSystems = <A extends StopArchetype>(host: ThreadExitedSystemsHost<A>) => {
    const { mirror } = host;
    const syncSystems: (ThreadExitedSystem | null | undefined)[] = [];
    /** The newest block run, which the next block's offset is read from; 0 before the first. */
    let anchor = 0;
    /** The sync whose stops ran through, as stored. */
    let ranThrough = 0;
    let buffer: ArrayBufferLike = new ArrayBuffer(0);
    let u32: Uint32Array<ArrayBufferLike> = new Uint32Array(0);
    let f64: Float64Array<ArrayBufferLike> = new Float64Array(0);
    const errors: [number, WorkerError][] = [];

    const views = (): void => {
        const latest = host.refresh();
        if (latest === buffer && u32.length > 0) return;
        buffer = latest;
        u32 = new Uint32Array(latest);
        f64 = new Float64Array(latest, 0, latest.byteLength >> 3);
    };

    const create = (leaf: ExitedSystem): ThreadExitedSystem => {
        const { components, resources } = leaf.declaration;
        const reads = components.read ?? [];
        const objects: number[] = [];
        const starts: unknown[] = [];
        const linear: number[] = [];
        const layouts: Layout[] = [];
        const constants: number[] = [];
        const constantLayouts: Layout[] = [];
        for (const key of reads) {
            const component = host.numberOf(key);
            const layout = host.layoutOf(key);
            if (layout === undefined) throw new Error(`"${labelOf(key)}" has no layout here.`);
            if (layout.kind === "object") {
                objects.push(component);
                starts.push(mirror.starts.get(component) ?? null);
            }
            // A string's stop column holds handles of records the world copied for it.
            else if (layout.kind === "linear" || layout.kind === "string") {
                linear.push(component);
                layouts.push(layout);
            }
            else {
                constants.push(component);
                constantLayouts.push(layout);
            }
        }
        const value: object = Object.create({});
        const keys = [...new Set<Key>(resources?.read ?? [])];
        const numbers = keys.map(host.numberOf);
        const resolved: { storage: StopStorage | undefined; row: number }[] = keys.map(() => ({ storage: undefined, row: 0 }));
        // Its thread's object resources are read from the mirror, which may be behind the entity table as it replays.
        const own = keys.map(key => host.layoutOf(key)?.kind === "object");
        const resourceStarts = numbers.map(number => mirror.starts.get(number) ?? null);
        const ownValues: unknown[] = keys.map(() => undefined);
        const shared = own.includes(false);
        // The world copies the rest for each group, in this order: by slot, its strings' handles, then its linear
        // values, each with its key's index and layout. A constant needs no copy.
        const stringKeys: number[] = [];
        const stringLayouts: Layout[] = [];
        const linearKeys: number[] = [];
        const linearLayouts: Layout[] = [];
        const linearStrides: number[] = [];
        const constantKeys: number[] = [];
        const constantStorages: StopStorage[] = [];
        keys.forEach((key, k) => {
            const layout = host.layoutOf(key);
            if (layout === undefined || layout.kind === "object") return;
            if (layout.kind === "string") {
                stringKeys.push(k);
                stringLayouts.push(layout);
            }
            else if (layout.kind === "linear") {
                linearKeys.push(k);
                linearLayouts.push(layout);
                linearStrides.push(layout.stride);
            }
            else {
                constantKeys.push(k);
                constantStorages.push(columnStorage(numbers[k], layout, emptyViews, [], null));
            }
        });
        const resourceOffsets = resourceOffsetsOf(stringKeys.length, linearStrides);
        if (keys.length > 0) {
            const values: object = Object.create({});
            keys.forEach((key, k) => {
                Object.defineProperty(values, key, {
                    get: () => {
                        if (own[k]) return ownValues[k];
                        const { storage, row } = resolved[k];
                        if (storage === undefined) throw new Error(`Resource "${labelOf(key)}" isn't in this world.`);
                        return readCell(storage, row);
                    },
                    enumerable: true,
                });
            });
            Object.defineProperty(value, "resources", { value: values, enumerable: true });
        }
        // Method parameters are bivariant, so the runtime can see any exited system's body with erased parameter types.
        const untyped: { body(row: object, context: object): void } = leaf;
        return {
            leaf, objects, starts, linear, layouts, constants, constantLayouts,
            required: [...new Set([...reads, ...components.has ?? []])].filter(key => !(components.optional ?? []).includes(key)).map(host.numberOf),
            excluded: (components.not ?? []).map(host.numberOf),
            holds: components.where === undefined ? null : holdsTextsOf(host.numberOf, components.where),
            optional: (components.optional ?? []).map(host.numberOf),
            bind: rowBinderOf<RowArchetype>(host.rows, host.numberOf, reads, [], components.optional),
            context: value,
            cells: copies => {
                // Before a rebuild too, its old rows are the mirror's, which hold what the rebuild keeps.
                for (let k = 0; k < keys.length; k++) if (own[k]) ownValues[k] = resourceValueOf(mirror, numbers[k], resourceStarts[k]);
                if (!shared) return;
                if (copies < 0) {
                    const found = host.resourceRow();
                    for (let k = 0; k < keys.length; k++) {
                        if (own[k]) continue;
                        resolved[k].storage = found?.archetype.storageById[numbers[k]];
                        resolved[k].row = found?.row ?? 0;
                    }
                    return;
                }
                if (stringKeys.length > 0) {
                    // One view over every handle, a slot each.
                    const views = viewsOf(buffer, copies, 4 * stringKeys.length);
                    for (let slot = 0; slot < stringKeys.length; slot++) {
                        const k = stringKeys[slot];
                        resolved[k].storage = columnStorage(numbers[k], stringLayouts[slot], views, [], host.strings);
                        resolved[k].row = slot;
                    }
                }
                for (let slot = 0; slot < linearKeys.length; slot++) {
                    const k = linearKeys[slot];
                    resolved[k].storage = columnStorage(numbers[k], linearLayouts[slot], viewsOf(buffer, copies + resourceOffsets[slot], linearStrides[slot]), [], null);
                    resolved[k].row = 0;
                }
                for (let slot = 0; slot < constantKeys.length; slot++) {
                    resolved[constantKeys[slot]].storage = constantStorages[slot];
                    resolved[constantKeys[slot]].row = 0;
                }
            },
            body: (row, context) => untyped.body(row, context),
        };
    };

    /** Records the exited systems the world places here; one this thread never imported fails each group of its stops. */
    const setup = (placed: readonly { readonly index: number; readonly leaf: ExitedSystem | null }[]): void => {
        for (const { index, leaf } of placed) syncSystems[index] = leaf === null ? null : create(leaf);
    };

    /** Runs a body, keeping what it throws. */
    const guarded = (index: number, syncSystem: ThreadExitedSystem, row: Row): void => {
        try {
            syncSystem.body(row.value, syncSystem.context);
        }
        catch (error) {
            errors.push([index, errorOf(error)]);
        }
    };

    /** One of an object read's values for a stop: by its tag, else at its row, or after a rebuild as it was. */
    const objectOf = (tag: number, start: unknown, entity: number, archetype: number, row: number, component: number, old: Previously | null): unknown => {
        if (tag === startTag) return start;
        if (tag === nullTag) return null;
        if (old === null) {
            const column = mirror.archetypes[archetype]?.byComponent[component];
            return column === undefined ? start : column.values[row];
        }
        const previous = old(entity, component, start);
        if (tag === ownTag) return previous;
        return tag >= deliveredTags ? deliveredValue(mirror, tag, previous) : stagedValue(mirror, (tag - slotTags) >>> 0, previous);
    };

    /** Whether every exited system a block names was set up here, as null for one this thread never imported. */
    const known = (block: number): boolean => {
        const groups = u32[(block >> 2) + blockGroupsWord];
        let group = block + blockHeaderBytes;
        for (let g = 0; g < groups; g++) {
            if (syncSystems[u32[(group >> 2) + groupIndexWord]] === undefined) return false;
            group += u32[(group >> 2) + groupBytesWord];
        }
        return true;
    };

    /** Runs each group of a block: the bodies of its exited system for its stops, over a row reading the block's columns. */
    const runBlock = (block: number, old: Previously | null): void => {
        const groups = u32[(block >> 2) + blockGroupsWord];
        let group = block + blockHeaderBytes;
        for (let g = 0; g < groups; g++) {
            const index = u32[(group >> 2) + groupIndexWord];
            const count = u32[(group >> 2) + groupCountWord];
            const bytes = u32[(group >> 2) + groupBytesWord];
            const syncSystem = syncSystems[index];
            if (syncSystem === null || syncSystem === undefined) {
                // Set up, as null, for one this thread never imported.
                errors.push([index, errorOf(new Error(`An exited system the world placed on this thread isn't one this thread imported, so ${count === 1 ? "a stop" : `${count} stops`} didn't run.`))]);
                group += bytes;
                continue;
            }
            const storageById: StopStorage[] = [];
            const entityWords = entitiesAt(group) >> 3;
            const archetypeWords = archetypesAt(group, count) >> 2;
            const rowWords = rowsAt(group, count) >> 2;
            const { objects, starts, linear, layouts } = syncSystem;
            for (let k = 0; k < objects.length; k++) {
                const tags = tagsAt(group, count, k) >> 2;
                const values: unknown[] = new Array<unknown>(count);
                for (let i = 0; i < count; i++) {
                    values[i] = objectOf(u32[tags + i], starts[k], f64[entityWords + i], u32[archetypeWords + i], u32[rowWords + i], objects[k], old);
                }
                storageById[objects[k]] = columnStorage(objects[k], objectLayout, emptyViews, values, null);
            }
            let column = valuesAt(group, count, objects.length);
            for (let k = 0; k < linear.length; k++) {
                const layout = layouts[k];
                const stride = layout.kind === "linear" || layout.kind === "string" ? layout.stride : 0;
                storageById[linear[k]] = columnStorage(linear[k], layout, viewsOf(buffer, column, count * stride), [], host.strings);
                column += columnBytes(count, stride);
            }
            // A shared component's value is each stop's archetype's, bound a run of one archetype's stops at a time.
            const shared: number[] = [];
            for (let k = 0; k < syncSystem.constants.length; k++) {
                const component = syncSystem.constants[k];
                const layout = syncSystem.constantLayouts[k];
                if (layout.kind === "constant" && layout.shared === true) shared.push(component);
                else storageById[component] = columnStorage(component, layout, emptyViews, [], null);
            }
            const entities = new Float64Array(buffer, entitiesAt(group), count);
            syncSystem.cells(column);
            if (syncSystem.optional.length === 0 && shared.length === 0) {
                const row = syncSystem.bind({ id: -1, entities, storageById });
                for (let i = 0; i < count; i++) {
                    row.index = i;
                    guarded(index, syncSystem, row);
                }
            }
            else {
                // A stop's row has an optional component only where its archetype did: rows run a run of one
                // archetype's stops at a time, and archetypes with the same ones share their copy of the columns.
                const byPattern = new Map<number, RowArchetype>();
                for (let i = 0; i < count;) {
                    const id = u32[archetypeWords + i];
                    let end = i + 1;
                    while (end < count && u32[archetypeWords + end] === id) end++;
                    const components = host.archetypeAt(id)?.components ?? [];
                    let pattern = 0;
                    syncSystem.optional.forEach((component, k) => { if (components.includes(component)) pattern |= 1 << k; });
                    // With shared components, each archetype has its own copy, holding its values.
                    const key = shared.length === 0 ? pattern : -1 - id;
                    let archetype = byPattern.get(key);
                    if (archetype === undefined) {
                        const storages: (StopStorage | undefined)[] = [...storageById];
                        syncSystem.optional.forEach((component, k) => { if ((pattern & (1 << k)) === 0) storages[component] = undefined; });
                        const viewed = shared.length === 0 ? undefined : host.archetypeAt(id);
                        for (const component of shared) {
                            const layout = viewed?.storageById[component]?.layout;
                            storages[component] = layout === undefined ? undefined : columnStorage(component, layout, emptyViews, [], null);
                        }
                        byPattern.set(key, archetype = { id: -1, entities, storageById: storages });
                    }
                    const row = syncSystem.bind(archetype);
                    for (; i < end; i++) {
                        row.index = i;
                        guarded(index, syncSystem, row);
                    }
                }
            }
            group += bytes;
        }
    };

    const report = (): void => {
        if (errors.length === 0) return;
        host.failed(errors.splice(0));
    };

    /** Stores the sync its stops ran through, once it moved on. */
    const acknowledge = (sync: number): void => {
        if (((sync - ranThrough) | 0) <= 0) return;
        ranThrough = sync >>> 0;
        Atomics.store(mirror.header, logRanThroughWord, ranThrough);
    };

    /**
     * Runs the stop lists of every sync through `sync` not run yet, in order, then stores it as ran through: with
     * `old`, after the log lapped, reading this thread's objects as they were before the rebuild. False, having stopped
     * before it, at a block naming an exited system whose setup hasn't arrived yet.
     */
    const through = (sync: number, old: Previously | null): boolean => {
        views();
        const { header } = mirror;
        let complete = true;
        for (;;) {
            const next = anchor === 0 ? Atomics.load(header, logStopsWord) >>> 0 : Atomics.load(u32, (anchor >> 2) + blockNextWord);
            if (next === 0) break;
            const blockSync = u32[(next >> 2) + blockSyncWord];
            if (((sync - blockSync) | 0) < 0) break;
            if (!known(next)) {
                acknowledge((blockSync - 1) >>> 0);
                complete = false;
                break;
            }
            runBlock(next, old);
            anchor = next;
        }
        if (complete) acknowledge(sync);
        report();
        return complete;
    };

    /** Whether a stop list is linked that this thread hasn't run. */
    const pending = (): boolean => {
        if (anchor === 0) return Atomics.load(mirror.header, logStopsWord) !== 0;
        views();
        return Atomics.load(u32, (anchor >> 2) + blockNextWord) !== 0;
    };

    /** Runs the exited system at `index` for every row it matches, reading this thread's objects there. */
    const everyRow = (index: number): void => {
        const syncSystem = syncSystems[index];
        if (syncSystem === null || syncSystem === undefined) return;
        syncSystem.cells(-1);
        for (let id = 0; id < host.tableCount(); id++) {
            const archetype = host.archetypeAt(id);
            if (archetype === undefined || archetype.resource) continue;
            const { components } = archetype;
            if (!syncSystem.required.every(component => components.includes(component)) || syncSystem.excluded.some(component => components.includes(component))) continue;
            if (syncSystem.holds !== null && !syncSystem.holds(archetype)) continue;
            const count = host.countOf(archetype);
            if (count === 0) continue;
            const row = syncSystem.bind(archetype);
            for (let i = 0; i < count; i++) {
                row.index = i;
                guarded(index, syncSystem, row);
            }
        }
    };

    /** Once the world is disposed: every exited system runs for every row it matches. */
    const all = (): void => {
        views();
        for (let index = 0; index < syncSystems.length; index++) everyRow(index);
        report();
    };

    /** Once the world removed the exited system at `index`, and the stops published before ran: it runs for every row it matches, then is dropped. */
    const release = (index: number): void => {
        views();
        everyRow(index);
        syncSystems[index] = null;
        report();
    };

    return { setup, through, pending, all, release };
};
