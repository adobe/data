// © 2026 Adobe. MIT License. See /LICENSE for details.
import { newer, within } from './ticks.js';
import { advanceTick } from './clamp-ticks.js';
import type { TablesDeclaration } from '../../interface/system/tables.js';
import type { Leaf } from '../../interface/system/leaf.js';
import { stampChanged, type Archetype } from './archetype.js';
import { traitChanges } from './trait-changes.js';
import { groupCovers, groupHeld, groupOnWorkers, groupScalars, joinGroup, runGroup, type FusedGroup, type FusionRole } from './fusion.js';
import { kernelOf } from './attach-kernel.js';
import { readCell } from './cells.js';
import { createCommands } from './commands.js';
import { bindKernel, type BoundKernel } from './kernels.js';
import type { Pool, TaskResult } from './pool.js';
import { maximumScalars, type KernelSetup } from './protocol.js';
import type { Segment } from './command-ring.js';
import { createBuffer, createKernelCommands, emptyBuffer, stage, type CommandBuffer } from './buffer.js';
import { createBatch, positionalSpawner, type SpawnBatch } from './staging.js';
import { createBlock, indexOf, locate, endBlock, entityArchetype, entityRow, reserveFrom } from './entities.js';
import { forEachPassingRange, type Filter } from './ranges.js';
import { resourceArchetype, resourceCell } from './resources.js';
import { createContext, parentBinder, rowBinder } from './rows.js';
import { requiredOf } from './required.js';
import { scalarValue, scalarValues, type WasmKernel, type WasmScalar } from './wasm-runtime.js';
import { idOf, type Key, type State } from './state.js';
import { isThenable, returnedPromise } from './failures.js';
import { accessorsOf } from '../../interface/gpu/accessors.js';
import { recordWords } from './gpu.js';
import { maximumWorkgroups, workgroupSize } from './workgroups.js';
import type { WgslKernel } from './wgsl.js';
import { arrivalsPosition, createDebts, viewOfArrivals, type ArrivalsView } from './arrivals.js';
import { allocateArray, freeArray } from './arrays.js';
import { combine, identityOf, reductionTargets, type ReductionTarget } from './reductions.js';
import { samePath, type TypedArray } from '../../interface/registry/layout.js';
import { inputFor } from './input.js';
import { createUp, type Run } from './up.js';
import { labelOf, lookupWritesOf } from '../../interface/registry/index.js';
import type { RemoteSystem } from './remote-systems.js';
import type { JoinedObserver } from './joined-observer.js';
import { releaseDirectory, type Directory } from './directories.js';
import type { GpuEngine } from './gpu.js';
import { splitOf } from './split.js';
import { acquireLookups, type IndexLookups, type IndexUse } from './indexes.js';
import { createOrdered, type Ordered, type Passing } from './index-order.js';
import { blockBase, type SortedTable } from './index-sorted.js';
import type { Since } from './index-lookups.js';
import { createOrderedRender } from './render-order.js';
import { createWhere } from './where.js';

/**
 * One unit of a system's work for a run: the commands it issued, or for a worker's chunk its segment of the worker's
 * command ring, plus its error if it failed partway.
 */
export type ChunkResult = { readonly commands: CommandBuffer; readonly segment?: Segment; readonly error?: unknown };
/** An `up` system on workers settles as one chunk, once each depth's pieces have, in turn. */
export type Chunk = ChunkResult | Promise<ChunkResult> | Promise<readonly ChunkResult[]>;

/**
 * Where kernels may run. Archetypes with fewer than `minimumChunk` rows run on the main thread.
 * `next` rotates the first worker of each split, so small archetypes don't all queue on one worker.
 */
export type Workers = { readonly pool: Pool; readonly minimumChunk: number; next: number };

/** 16 rows of f32 is a 64-byte line, so chunks of different workers never share one. */
const chunkAlignment = 16;
/**
 * Bytes of a typed array below which a kernel writing its elements runs on one thread: cores writing elements of a
 * small array at once take its cache lines from each other, slower than one core writing it alone (measured: random
 * byte writes run twice as fast on one core as on ten into 75 KiB, and ten scale past 256 KiB).
 */
const contendedBytes = 256 * 1024;

/** Pieces per worker in a claimed split: enough that faster workers can take more of them. */
const claimsPerWorker = 8;

const noPartials = new Float64Array(0);
const noIndexParameters: readonly number[] = [];
const noAddresses: readonly number[] = [];

/** An archetype's change filters for a runner, and the WASM addresses of its columns and filters (`filterCache`). */
type Filtered = { readonly archetype: Archetype; readonly version: number; readonly filters: readonly Filter[]; addresses: readonly number[]; addressed: WasmKernel | null };

/**
 * Runs one leaf system. Each run takes a new tick, which becomes the system's `lastRun`. `start` does main-thread work
 * immediately and posts kernel chunks to workers; the chunks' commands merge in returned order.
 */
export type Runner = {
    readonly kernel: BoundKernel | null;
    /** Where it runs: the CPU, the GPU as a placed kernel, or the GPU as a render system recording its own work. */
    readonly placement: "cpu" | "gpu" | "render";
    /** Component ids it reads or writes in its query, those it writes, and those its lookups read in any archetype. */
    readonly touches: readonly number[];
    readonly writes: readonly number[];
    readonly looks: readonly number[];
    /** Component ids its lookups write, in any archetype. */
    readonly lookupWrites: readonly number[];
    /** Resource ids it writes or reduces into, which a tail reading them waits for (`tails.ts`). */
    readonly resourceWrites: readonly number[];
    /** Resource ids it reads, writes or holds conditions on, whose GPU writes come back before it runs on the CPU. */
    readonly resourceUses: readonly number[];
    /** The archetypes its query matches now. */
    readonly matched: () => readonly Archetype[];
    /** Whether its query matches an archetype now. */
    readonly isMatched: (archetype: Archetype) => boolean;
    /** The indexes its lookups go through, which a run refreshes before its tier. */
    readonly indexes: readonly IndexUse[];
    /** Loads its kernel, and compiles its compute pipeline when it's placed on the GPU; rejects with the reason it can't be. */
    readonly load: () => Promise<void>;
    /** What workers need to load this system's kernel, given its index. */
    readonly setup: (index: number) => KernelSetup | null;
    /** With a role in a fused group (`fusion.ts`), an earlier member leaves the group's archetypes to the last, which runs them. */
    readonly start: (args: unknown, workers: Workers | null, index: number, role?: FusionRole | null) => readonly Chunk[];
    /** The resources it reduces into, in the order `finish` gives their folds. */
    readonly targets: readonly ReductionTarget[];
    /**
     * Once a run's chunks settle: the leaves of its fold into each target, or null when it failed or skipped its rows,
     * so it contributes nothing.
     */
    readonly finish: (failed: boolean) => readonly Float64Array[] | null;
    /** For the registrar to call after each sync point once the runner is registered: sizes its reduction partials. */
    readonly afterSync: (() => void) | null;
    /** What it holds that the world must release once nothing runs it again. */
    readonly holdings: Holdings;
    /** For a system placed on a joined thread, which runs it there (`remote-systems.ts`); null for one that runs here. */
    readonly remote: RemoteSystem | null;
    /** For an observer system on a joined thread, which runs it there after sync points (`joined-observer.ts`); else null. */
    readonly joined: JoinedObserver | null;
    /** What a readonly system's `tables` reads, whose objects joined threads hold are gathered before it runs; else null. */
    readonly tables: TablesDeclaration | null;
    /** The tick it last ran at, which a runner placing it elsewhere starts from. */
    readonly lastRun: () => number;
    /**
     * What its body returned on its last run, for a system without components whose run resolves to it (`State.wanted`),
     * let go as it's taken; else undefined.
     */
    readonly takeResult: () => unknown;
    /**
     * Whether its last run ran its body: its conditions held, and for a system with components its filters passed a
     * row; worked out when asked, for a system reported out of band, from what the filters pass since that run's tick.
     */
    readonly didRun: () => boolean;
    /**
     * For a runner the registrar may keep once its system is removed, to run it again when it's registered again: one
     * here, of an observer system, holding nothing beyond its JS values. Makes it as a new runner from tick `since`.
     */
    readonly restart: ((since: number) => void) | null;
};

/**
 * What a runner holds beyond its own JS values: blocks of the arena, the world's records of it, and its hook after each
 * sync point, held weakly. Plain data that holds nothing of its system, so the registrar can release it once the system
 * is collected or removed, and keep it until then without keeping the system.
 */
export type Holdings = {
    /** Set once its system is removed, so no run calls its body again, its rows' included. */
    removed: boolean;
    released: boolean;
    /** Its kernel's reduction partials, in the arena. */
    partials: Float64Array | null;
    /** Its `up` order, in the arena, and its reading of the journal; or its rows in an index's order, in the arena. */
    readonly up: { readonly release: () => void } | null;
    /** Its kernel's lookup directories, which the world keeps current. */
    readonly directories: readonly Directory[];
    /** The indexes its lookups go through, held while it lives. */
    readonly indexes: IndexLookups | null;
    /** The GPU it last recorded on, and the prefix of its records' keys there. */
    gpu: GpuEngine | null;
    readonly prefix: string;
    readonly afterSync: WeakRef<() => void> | null;
    /** For a system placed on a joined thread: what stops it running there once it's removed. */
    remote: { readonly unplace: () => void } | null;
};

/** Whether holdings hold nothing beyond their runner's JS values, so releasing them frees nothing. */
const holdsNothing = (holdings: Holdings): boolean =>
    holdings.partials === null && holdings.up === null && holdings.directories.length === 0 && (holdings.indexes === null || holdings.indexes.uses.length === 0)
    && holdings.gpu === null && holdings.afterSync === null && holdings.remote === null;

/** Holdings of a runner that holds nothing beyond its JS values. */
export const holdingNothing = (remote: Holdings["remote"] = null): Holdings => ({ removed: false, released: false, partials: null, up: null, directories: [], indexes: null, gpu: null, prefix: "", afterSync: null, remote });

/**
 * Stops a runner at once, as its system is removed: no run calls its body again, and on a joined thread no task runs it
 * once this returns. What it holds is released later, once no run in progress uses it.
 */
export const stopHoldings = (holdings: Holdings): void => {
    holdings.removed = true;
    const { remote } = holdings;
    holdings.remote = null;
    remote?.unplace();
};

/** Releases what a runner holds, once: no run may use it again. */
export const releaseHoldings = (state: State, holdings: Holdings): void => {
    if (holdings.released) return;
    holdings.released = true;
    stopHoldings(holdings);
    if (holdings.partials !== null) freeArray(state.memory, holdings.partials);
    holdings.partials = null;
    holdings.up?.release();
    for (const directory of holdings.directories) releaseDirectory(state, directory);
    holdings.indexes?.release();
    // Records on a GPU the world has since left went with it.
    if (holdings.gpu !== null && holdings.gpu === state.gpu) holdings.gpu.release(holdings.prefix);
    if (holdings.afterSync !== null) state.afterSync.delete(holdings.afterSync);
};

/** The resources a declaration writes or reduces into, by id. */
export const resourceUsesOf = (state: State, declaration: Leaf["declaration"]): readonly number[] => {
    const { resources } = declaration;
    return [...new Set([...resources?.read ?? [], ...resources?.write ?? [], ...resources?.reduce ?? [], ...resources?.changed ?? [], ...resources?.is ?? [], ...resources?.not ?? []].map(key => idOf(state, key)))];
};

export const resourceWritesOf = (state: State, declaration: Leaf["declaration"]): readonly number[] =>
    [...new Set([...declaration.resources?.write ?? [], ...declaration.resources?.reduce ?? []].map(key => idOf(state, key)))];

/** A number for each leaf, so the GPU records of every runner made for it are its own, whatever its name. */
/**
 * Whether a query of these required and excluded components matches an archetype. Made outside a runner, so what holds
 * it, such as the tree its `up` shares, doesn't hold the runner.
 */
const matcherOf = (required: readonly number[], excluded: readonly number[]) => (archetype: Archetype): boolean =>
    !archetype.resource && required.every(id => archetype.storageById[id] !== undefined) && !excluded.some(id => archetype.storageById[id] !== undefined);

const leafNumbers = new WeakMap<Leaf, number>();
let leafCount = 0;
const numberOf = (leaf: Leaf): number => {
    let number = leafNumbers.get(leaf);
    if (number === undefined) leafNumbers.set(leaf, number = leafCount++);
    return number;
};

/** Throws if the leaf is a kernel that wasn't compiled. `since` is the tick it last ran at, wherever it ran. */
export const createRunner = (state: State, leaf: Leaf, since = 0): Runner => {
    const { declaration } = leaf;
    const leafNumber = numberOf(leaf);
    const label = leaf.name;
    // Method parameters are bivariant, so the runtime can see any leaf's body with erased parameter types.
    const system: { body(subject: unknown, context?: unknown, input?: unknown): unknown } = leaf;
    const { components: query, resources } = declaration;
    const required = requiredOf(query).map(key => idOf(state, key));
    const excluded = (query?.not ?? []).map(key => idOf(state, key));
    const addedIds = (query?.added ?? []).map(key => idOf(state, key));
    const changedIds = (query?.changed ?? []).map(key => idOf(state, key));
    const resourceChanged = resources?.changed ?? [];
    const indexLookups = acquireLookups(state, declaration.lookup, declaration.order);
    /** The indexes whose entries changing passes every row, as a changed resource does: its lookups' with `changed: true`. */
    const indexFilters = indexLookups.filters;
    const indexFiltered = indexFilters.length > 0;
    /** For a trait filter, whether something declaring its traits changed since a tick; else null. */
    const traitsChanged = declaration.changed === undefined || declaration.changed.length === 0 ? null : traitChanges(state, declaration.changed);
    const filtered = addedIds.length + changedIds.length + resourceChanged.length + indexFilters.length > 0 || traitsChanged !== null;
    /** Its `lastRun` while it runs, which its lookups' lists and rows compare with. */
    const lookupSince: Since = { value: since };
    let kernel: BoundKernel | null = null;
    const description = kernelOf(leaf);
    if (description === undefined && (declaration.kernel === true || declaration.kernel === "gpu")) {
        indexLookups.release();
        throw new Error(`System "${label}" is a kernel but wasn't compiled; add Compiler.plugin() to the Vite config.`);
    }
    if (description !== undefined) {
        try {
            kernel = bindKernel(state, leaf, description, indexLookups.byName, lookupSince);
        }
        catch (error) {
            indexLookups.release();
            throw error;
        }
    }
    /** A kernel's lookups through indexes' WASM parameters for the current run, as `refreshIndexes` gave them at its start. */
    let indexParameters: readonly number[] = noIndexParameters;
    const indexed = kernel?.indexes.some(found => found !== null) === true;
    const placement = leaf.kind === "render" ? "render" : declaration.kernel === "gpu" && state.gpu !== null ? "gpu" : "cpu";
    const failPlacement = (message: string): never => { throw new Error(`System "${label}" ${message}.`); };
    // Creating the system and registering its kernel checked its placement, reductions and accessors.
    const isMatch = matcherOf(required, excluded);
    const up = declaration.up === undefined ? null : createUp(state, declaration.up, filtered, isMatch);
    /** Its rows in its `order` index's order, run by run. */
    const ordered = indexLookups.ordered === null ? null : createOrdered(state.memory);
    const targets = reductionTargets(state, label, declaration);
    /** For each partial of the kernel, the target and leaf it folds into. */
    const partialLeaves = (kernel?.description.reductions ?? []).map(reduced => {
        const index = targets.findIndex(target => target.key === reduced.resource);
        const leaf = targets[index]?.leaves.findIndex(candidate => samePath(candidate.path, reduced.path)) ?? -1;
        return leaf < 0 ? failPlacement(`contributes to "${labelOf(reduced.resource)}", which it doesn't reduce`) : { target: index, leaf };
    });
    const accessors = declaration.shader === undefined ? [] : accessorsOf(declaration.shader);
    if (typeof accessors === "string") return failPlacement(`can't render: ${accessors}`);
    /** A render system's one table in its `order` index's order. */
    const orderedRender = leaf.kind !== "render" || indexLookups.ordered === null || ordered === null ? null
        : createOrderedRender(indexLookups.ordered, ordered, accessors.map(accessor => idOf(state, accessor.component)), declaration.shader?.group ?? 0, `${leafNumber}:`);
    const touches = [...new Set([...query?.read ?? [], ...query?.write ?? []])].map(key => idOf(state, key));
    /** What its lookups write, in any archetype. */
    const lookupWrites = Object.values(declaration.lookup ?? {}).flatMap(lookupWritesOf).map(key => idOf(state, key));
    const writes = [...new Set([...(query?.write ?? []).map(key => idOf(state, key)), ...lookupWrites])];
    /** Whether its rows may be split across workers. */
    const split = splitOf(leaf);
    /** The typed array resources it writes, whose elements change in place, stamped changed once each run. */
    const arrayWrites = (declaration.resources?.write ?? []).filter(key => {
        const layout = state.layouts[idOf(state, key)];
        return layout?.kind === "linear" && layout.array !== undefined;
    });
    /** Whether it writes a typed array small enough that workers writing it at once contend for its cache lines. */
    const contended = arrayWrites.some(key => {
        const layout = state.layouts[idOf(state, key)];
        return layout?.kind === "linear" && layout.array !== undefined && layout.array.length * layout.array.bytes < contendedBytes;
    });
    const looks = [...new Set([...Object.values(declaration.lookup ?? {}).flatMap(lookup => lookup.read ?? []), ...declaration.up?.read ?? [], ...declaration.tables?.components ?? []])].map(key => idOf(state, key));
    /** Record keys by archetype. */
    const keys = new Map<Archetype, string>();
    const keyOf = (archetype: Archetype): string => {
        let key = keys.get(archetype);
        if (key === undefined) keys.set(archetype, key = `${leafNumber}:${archetype.id}`);
        return key;
    };
    let pipeline: { readonly compute: GPUComputePipeline; readonly kernel: WgslKernel } | null = null;
    /** This system's buffers, reused each run: the sync point clears them. A run starts on the first. */
    const owned: CommandBuffer[] = [createBuffer()];
    const holder: { buffer: CommandBuffer } = { buffer: owned[0] };
    let used = 0;
    const nextBuffer = (): CommandBuffer => owned[used++] ??= createBuffer();
    /** Each owned buffer as a chunk, made once. */
    const ownedChunks: ChunkResult[] = [{ commands: owned[0] }];
    /**
     * The kernel's spawn batches on the main thread, one per set of components its lists name, emptied at the start of
     * each run, and by batch the first row the current buffer hasn't staged yet.
     */
    const spawnBatches: SpawnBatch[] = [];
    const unstaged: number[] = [];
    /** The spawners' entities, reserved in blocks, ended by each run. */
    const block = createBlock(state.entities);
    const spawners = (kernel?.setup.spawns ?? []).map(ids => {
        const key = [...ids].sort((a, b) => a - b).join(",");
        let batch = spawnBatches.find(candidate => candidate.ids.join(",") === key);
        if (batch === undefined) {
            batch = createBatch(state.layouts, ids);
            spawnBatches.push(batch);
            unstaged.push(0);
        }
        return positionalSpawner(block, reserveFrom, batch, ids, ids.map(id => state.starts[id]));
    });
    /** Whether the kernel spawns, so runs of every other system skip staging. */
    const spawns = spawnBatches.length > 0;
    /** Stages in the current buffer the rows spawned since it took over, so they commit in its place in merge order. */
    const stageSpawns = (): void => {
        for (let b = 0; b < spawnBatches.length; b++) {
            const { count } = spawnBatches[b];
            if (count === unstaged[b]) continue;
            stage(holder.buffer, spawnBatches[b], unstaged[b], count);
            unstaged[b] = count;
        }
    };
    /** Moves `holder` to the run's next buffer, returning it as a chunk. */
    const nextChunk = (): ChunkResult => {
        if (spawns) stageSpawns();
        const index = used;
        holder.buffer = nextBuffer();
        return ownedChunks[index] ??= { commands: holder.buffer };
    };
    /** The chunks of the current run, reused by the next once its tier has taken them. */
    const runChunks: Chunk[] = [];
    const noChunks: readonly Chunk[] = [];
    const noValues: readonly unknown[] = [];
    /** Whether a resource a `changed` filter names changed since the system last ran. */
    const resourceChangedIds = resourceChanged.map(key => idOf(state, key));
    /** By typed array resource it writes, its changed tick before the run stamped it. */
    const stampedBefore = arrayWrites.map(() => 0);
    /** By resource a `changed` filter names, the index of the typed array resource it writes there, or -1. */
    const ownStamps = resourceChangedIds.map(id => arrayWrites.findIndex(key => idOf(state, key) === id));
    const resourcesChangedSince = (since: number): boolean => {
        const index = indexOf(state.resourceEntity);
        const archetype = state.archetypes[entityArchetype(state.entities, index)];
        const row = entityRow(state.entities, index);
        for (let k = 0; k < resourceChangedIds.length; k++) {
            const storage = archetype?.storageById[resourceChangedIds[k]];
            const own = ownStamps[k];
            // Throws, as for a resource not in this world.
            if (storage === undefined) resourceCell(state, resourceChanged[k]);
            else if (newer(own < 0 ? storage.changed[row] : stampedBefore[own], since)) return true;
        }
        return false;
    };
    const commands = createCommands(state, holder);
    const kernelCommands = createKernelCommands(holder, kernel?.setup.keys ?? [], kernel?.setup.starts ?? [], spawners);
    // A kernel's reductions fold in its partials, so only a body that runs as written gets reducer functions. Render
    // bodies, GPU kernels and observer systems issue no commands.
    const ownInput = inputFor(leaf);
    /** The current run's input, which the body takes after its context; kept until the next run, as its context is. */
    let runInput: unknown;
    const context = createContext(state, declaration, {
        targets: kernel === null ? targets : [],
        commands: leaf.kind === "render" || declaration.kernel === "gpu" || declaration.readonly === true ? undefined : commands,
        indexes: indexLookups.byName,
        since: lookupSince,
    });
    /** Partials of the kernel's reductions, one slot per kernel call of a run, in the order its rows run. */
    const partialCount = partialLeaves.length;
    let slots = noPartials;
    let slotsUsed = 0;
    /** Whether the current run ran its rows, so its reductions are written. */
    let ran = false;
    /** The tick the last run's rows passed its change filters after, -1 for every row; and whether a target's row ran. */
    let ranSince = -1;
    let targetRan = false;
    /** What its body returned on its last run, for a system without components, until the run takes it. */
    let result: unknown = undefined;
    /**
     * The most kernel calls a run gives an archetype: one on the main thread; across workers a piece of at least
     * `chunkAlignment` rows each, at most `claimsPerWorker` per worker.
     */
    const slotsFor = (count: number): number =>
        count === 0 ? 0 : state.workers > 0 ? Math.min(state.workers * claimsPerWorker, Math.ceil(count / chunkAlignment)) : 1;
    /** Sized when archetypes change, at registration and sync points, so runs don't allocate or grow memory. */
    const sizeSlots = (): void => {
        if (partialCount === 0) return;
        refreshMatches();
        let needed = 0;
        for (let m = 0; m < matches.length; m++) needed += slotsFor(matches[m].count);
        needed = Math.max(1, needed) * partialCount;
        if (slots.length >= needed) return;
        if (slots.length > 0) freeArray(state.memory, slots);
        slots = holdings.partials = allocateArray(state.memory, Float64Array, Math.max(needed, 2 * slots.length));
    };
    /** The first of `count` slots for the next kernel calls, each starting at its operators' identities. */
    const takeSlots = (count: number): number => {
        const first = slotsUsed;
        slotsUsed += count;
        // Archetypes change only at sync points, which size the slots for them.
        if (slotsUsed * partialCount > slots.length) throw new Error(`System "${label}" has no room for its reduction partials.`);
        for (let slot = first; slot < slotsUsed; slot++) {
            partialLeaves.forEach(({ target }, k) => { slots[slot * partialCount + k] = identityOf(targets[target]?.operator ?? "+"); });
        }
        return first;
    };
    /** Each target's leaves, folded from the partials in `finish`. */
    const folded = targets.map(target => new Float64Array(target.leaves.length));
    const partialAddress = (slot: number): number => partialCount === 0 ? -1 : slots.byteOffset + slot * partialCount * 8;
    /** Its matched archetypes: a new list each time membership changes it, so what's cached by the list is found stale. */
    let matches: Archetype[] = [];
    let checked = 0;
    const bindRow = rowBinder(state, query?.read ?? [], query?.write ?? [], query?.optional);
    /** Whether its rows have optional components, so which an archetype has picks its row. */
    const optional = (query?.optional?.length ?? 0) > 0;
    const bindParent = parentBinder(state, declaration.up?.read ?? []);
    let lastRun = since;
    /** Its `where`, which keeps its runs to the matched archetypes whose shared values pass; null without one. */
    const where = query?.where === undefined ? null : createWhere<Archetype>(state, query.where, query.whereReads ?? [], leaf);
    /**
     * With `where` and change filters, each matched archetype's own last run, by match: one `where` skipped keeps its
     * point, so its rows count as changed since the system last ran over it.
     */
    const pointed = where !== null && filtered;
    const points: number[] = [];
    /** By archetype id, its match, or -1. */
    const matchOf: number[] = [];
    /** By match, its archetype's generation as matched (`reclaim.ts`): reused for other values, it's matched anew. */
    const generations: number[] = [];
    /** Its position in the world's membership log, which it follows as archetypes are reclaimed and reused. */
    let followed = state.reshapes;
    /** What archetypes owe for rows moved in from others it last saw longer ago (`arrivals.ts`). */
    const debts = pointed ? createDebts(points, matchOf, arrivalsPosition(state.arrivalRing === null ? null : viewOfArrivals(state.arrivalRing))) : null;
    let arrivals: ArrivalsView | null = null;
    if (pointed) state.arrivals = true;
    /** The archetypes a run goes over, and how many: every match, or with `where` those passing. */
    let runList: readonly Archetype[] = matches;
    let runCount = 0;
    /** By position in `runList`, the tick its rows passed its change filters after in the last run, for `didRun`. */
    const ranSinces: number[] = [];

    function refreshMatches(): void {
        if (followed !== state.reshapes) followMembership();
        if (checked < state.archetypes.length) discover();
    }

    /** Matches the archetypes made since it last looked; apart, so a run's check stays small. */
    const discover = (): void => {
        for (; checked < state.archetypes.length; checked++) {
            const archetype = state.archetypes[checked];
            matchOf[checked] = -1;
            if (archetype.reclaimed || !isMatch(archetype)) continue;
            addMatch(archetype);
        }
    };

    /** Lists a match; rows moved into one appearing since its last run owe what they came with. */
    const addMatch = (archetype: Archetype): void => {
        const m = matches.length;
        points[m] = lastRun;
        generations[m] = archetype.generation;
        matchOf[archetype.id] = m;
        matches.push(archetype);
    };

    /** Moves match `from`'s place and what's kept by it to `to`. */
    const moveMatch = (from: number, to: number): void => {
        const archetype = matches[from];
        matches[to] = archetype;
        points[to] = points[from];
        generations[to] = generations[from];
        matchOf[archetype.id] = to;
        where?.move(from, to);
    };

    /** Swaps matches `a` and `b`, and what's kept by each. */
    const swapMatches = (a: number, b: number): void => {
        if (a === b) return;
        const first = matches[a];
        const point = points[a];
        const generation = generations[a];
        matches[a] = matches[b];
        points[a] = points[b];
        generations[a] = generations[b];
        matchOf[matches[a].id] = a;
        matches[b] = first;
        points[b] = point;
        generations[b] = generation;
        matchOf[first.id] = b;
        where?.swapped(a, b);
    };

    /** Drops match `m`, its last taking its place; with `where`, one evaluated stays among those evaluated. */
    const removeMatch = (m: number): void => {
        filterCache[matches[m].id] = undefined;
        matchOf[matches[m].id] = -1;
        let hole = m;
        if (where !== null && m < where.evaluated) {
            const edge = where.evaluated - 1;
            if (edge !== hole) moveMatch(edge, hole);
            hole = edge;
            where.forgetLast();
        }
        const last = matches.length - 1;
        if (hole !== last) moveMatch(last, hole);
        matches.length = points.length = generations.length = last;
    };

    /** Matches `m` anew, reused for other values: its point is its last run's, and `where` evaluates it again. */
    const renewMatch = (m: number): void => {
        const archetype = matches[m];
        filterCache[archetype.id] = undefined;
        points[m] = lastRun;
        generations[m] = archetype.generation;
        if (where !== null && m < where.evaluated) {
            swapMatches(m, where.evaluated - 1);
            where.forgetLast();
        }
    };

    /**
     * Follows the archetypes reclaimed and reused since it last looked: those it matched and reclaimed leave, those
     * reused it matches anew, and those it doesn't match it matches once reused. Arrivals are read first, so a row that
     * left an archetype before it was reclaimed owes that archetype's point as it was.
     */
    const followMembership = (): void => {
        const { membership } = state;
        if (debts !== null && state.arrivalRing !== null) debts.read(arrivals ??= viewOfArrivals(state.arrivalRing), state.tick, state.archetypes.length, lastRun, oldestPoint);
        const end = state.reshapes;
        // Behind the trimmed log, it looks at every archetype it has seen.
        const changed: readonly Archetype[] = followed < membership.base ? state.archetypes.slice(0, checked) : membership.log.slice(followed - membership.base);
        followed = end;
        matches = [...matches];
        for (const archetype of changed) {
            if (archetype.id >= checked) continue;
            const m = matchOf[archetype.id] ?? -1;
            const { reclaimed } = archetype;
            if (m >= 0) {
                if (reclaimed) removeMatch(m);
                else if (generations[m] !== archetype.generation) renewMatch(m);
            }
            else if (!reclaimed && isMatch(archetype)) addMatch(archetype);
        }
    };

    /** The oldest point of its matched archetypes, or its last run: what a row moving in may last have been seen at. */
    const oldestPoint = (): number => {
        let oldest = lastRun;
        for (let m = 0; m < matches.length; m++) if (points[m] < oldest) oldest = points[m];
        return oldest;
    };
    /** The oldest of its points and what any archetype owes: what any row may pass its change filters after. */
    const oldestOwed = (): number => Math.min(oldestPoint(), debts?.oldest() ?? Infinity);

    /** The tick an archetype's rows pass its change filters after, by its own point: -1 when a filter passes every row. */
    const pointSince = (m: number, archetype: Archetype): number => {
        // Rows moved in since its point count as changed since their old archetype's.
        const point = within(debts === null ? points[m] : debts.sinceOf(archetype.id, points[m]), state.tick);
        const all = (resourceChanged.length > 0 && resourcesChangedSince(point)) || (indexFiltered && indexesChangedSince(point));
        return all ? -1 : point;
    };

    /** Refreshes the matches and the archetypes a run goes over, evaluating `where` as it needs. */
    const refreshRunList = (): void => {
        refreshMatches();
        if (where === null) {
            runList = matches;
            runCount = matches.length;
            return;
        }
        where.refresh(matches);
        runList = where.passing;
        runCount = where.count;
    };

    /** Every row of an archetype passes when a `changed` component's whole column changed since `since`. */
    const sinceFor = (archetype: Archetype, since: number): number => {
        if (since < 0) return since;
        for (const id of changedIds) if ((archetype.storageById[id]?.columnChanged ?? 0) > since) return -1;
        return since;
    };

    /**
     * By archetype: its change filters, `added` then `changed`, rows, chunks and blocks, kept until its arrays are replaced;
     * and the WASM addresses of its columns and filters, for the WASM kernel `addressed` they were taken for, since a
     * kernel loaded again may stamp a tick column the last one muted.
     */
    const filterCache: (Filtered | undefined)[] = [];
    const noFilters: readonly Filter[] = [];

    const filteredOf = (archetype: Archetype) => {
        const cached = filterCache[archetype.id];
        if (cached !== undefined && cached.archetype === archetype && cached.version === archetype.version) return cached;
        const filters = addedIds.length + changedIds.length === 0 ? noFilters : [
            ...addedIds.flatMap(id => {
                const storage = archetype.storageById[id];
                return storage === undefined ? [] : [{ ticks: storage.added, chunks: storage.chunkAdded, blocks: storage.blockAdded }];
            }),
            ...changedIds.flatMap(id => {
                const storage = archetype.storageById[id];
                return storage === undefined ? [] : [{ ticks: storage.changed, chunks: storage.chunkChanged, blocks: storage.blockChanged }];
            }),
        ];
        const entry: Filtered = { archetype, version: archetype.version, filters, addresses: noAddresses, addressed: null };
        filterCache[archetype.id] = entry;
        return entry;
    };

    const filtersOf = (archetype: Archetype): readonly Filter[] => filteredOf(archetype).filters;

    /**
     * Fails the system for a row or render body that returned a thenable, which nothing awaits; called only for a body
     * that returned something, so a row returning nothing pays one comparison.
     */
    const noPromise = (returned: unknown): void => {
        if (isThenable(returned)) throw new Error(returnedPromise);
    };

    const { target } = declaration;
    /** Runs the body on `entity`'s row, when it's alive and its archetype matches. */
    const runTarget = (entity: unknown): void => {
        if (typeof entity !== "number") return;
        const index = locate(state.entities, entity);
        if (index < 0) return;
        const archetype = state.archetypes[entityArchetype(state.entities, index)];
        if (archetype === undefined || !matches.includes(archetype)) return;
        const row = bindRow(archetype);
        row.index = entityRow(state.entities, index);
        targetRan = true;
        const returned = system.body(row.value, context.value, runInput);
        if (returned !== undefined) noPromise(returned);
    };

    const runBody = (archetype: Archetype, since: number): void => {
        const row = bindRow(archetype);
        const { value } = row;
        const values = context.value;
        const input = runInput;
        const { body } = system;
        const filters = filtersOf(archetype);
        // Every row passes, so nothing is filtered.
        // A body may remove its own system, after which no row of it runs.
        if (since < 0 || filters.length === 0) {
            for (let index = 0, count = archetype.count; index < count && !holdings.removed; index++) {
                row.index = index;
                const returned = body(value, values, input);
                if (returned !== undefined) noPromise(returned);
            }
            return;
        }
        forEachPassingRange(filters, since, 0, archetype.count, (start, end) => {
            for (let index = start; index < end && !holdings.removed; index++) {
                row.index = index;
                const returned = body(value, values, input);
                if (returned !== undefined) noPromise(returned);
            }
        });
    };

    /** The kernel applies the change filters itself, chunk by chunk, so a range runs in one call. */
    /** A WASM call's arguments, filled in place for each call, so a call allocates nothing. */
    const wasmArguments: number[] = [];

    const runWasm = (bound: BoundKernel, archetype: Archetype, start: number, end: number, since: number, values: readonly unknown[], args: unknown, tick: number, partials: number): void => {
        const compiled = bound.compiled();
        if (compiled === null || bound.wasm === null) return;
        const entry = filteredOf(archetype);
        // Column and filter addresses: the columns are kept per archetype version and load too.
        if (entry.addressed !== bound.wasm) {
            entry.addresses = [
                ...bound.columnsOf(archetype).map(column => column.byteOffset),
                ...entry.filters.map(filter => filter.ticks.byteOffset),
                ...entry.filters.map(filter => filter.chunks.byteOffset),
                ...entry.filters.map(filter => filter.blocks.byteOffset),
            ];
            entry.addressed = bound.wasm;
        }
        const { addresses } = entry;
        const lookups = bound.lookupParameters();
        const { scalars } = bound.wasm;
        const call = wasmArguments;
        call.length = 4 + addresses.length + lookups.length + indexParameters.length + scalars.length + (partials < 0 ? 0 : 1);
        call[0] = start;
        call[1] = end;
        call[2] = tick;
        call[3] = since;
        let at = 4;
        for (let k = 0; k < addresses.length; k++) call[at++] = addresses[k];
        for (let k = 0; k < lookups.length; k++) call[at++] = lookups[k];
        for (let k = 0; k < indexParameters.length; k++) call[at++] = indexParameters[k];
        const shared = bound.sharedOf(archetype);
        for (let k = 0; k < scalars.length; k++) call[at++] = scalarValue(scalars[k], values, args, shared);
        if (partials >= 0) call[at] = partials;
        Reflect.apply(compiled.run, undefined, call);
    };

    /**
     * A run's own kernel call over an archetype, for a fused group to make: made here rather than in `start`, since a
     * closure there would put its locals in a context `start` allocates on every run.
     */
    const ownRun = (bound: BoundKernel, values: readonly unknown[], args: unknown, tick: number) =>
        (archetype: Archetype): void => runKernelLocally(bound, archetype, -1, values, args, tick);

    const runKernelLocally = (bound: BoundKernel, archetype: Archetype, since: number, values: readonly unknown[], args: unknown, tick: number): void => {
        const slot = partialCount === 0 ? 0 : takeSlots(1);
        if (bound.compiled() !== null && bound.wasm !== null && bound.allPresent(archetype)) return runWasm(bound, archetype, 0, archetype.count, since, values, args, tick, partialAddress(slot));
        const columns = bound.columnsOf(archetype);
        const filters = filtersOf(archetype);
        const run = bound.kernel();
        const shared = bound.sharedOf(archetype);
        forEachPassingRange(filters, since, 0, archetype.count, (start, end) =>
            run(columns, start, end, values, bound.lookups, bound.description.keys, args, kernelCommands, tick, slots, slot * partialCount, undefined, undefined, undefined, undefined, shared));
    };

    const noColumns: readonly TypedArray[] = [];

    /**
     * Runs rows `rows[start]` to `rows[end - 1]` of one archetype, whose parents are rows `parents[n]` of the archetype
     * with id `parentArchetype`, or -1 when they have none with every component `up` reads.
     */
    const runUpRows = (archetype: Archetype, parentArchetype: number, rows: Int32Array, parents: Int32Array, start: number, end: number, values: readonly unknown[], args: unknown, tick: number, slot: number): void => {
        if (kernel !== null && kernel.compiled() !== null && kernel.wasm !== null) {
            const parentColumns = parentArchetype < 0 ? noColumns : kernel.upColumnsOf(state.archetypes[parentArchetype]);
            const ups = kernel.description.upColumns ?? [];
            kernel.compiled()?.run(start, end, tick, -1,
                ...kernel.columnsOf(archetype).map(column => column.byteOffset),
                ...kernel.lookupParameters(),
                ...indexParameters,
                rows.byteOffset, parents.byteOffset, parentArchetype >= 0 ? 1 : 0,
                ...ups.map((_, k) => parentColumns[k]?.byteOffset ?? 0),
                ...scalarValues(kernel.wasm.scalars, values, args, kernel.sharedOf(archetype)),
                ...partialCount === 0 ? [] : [partialAddress(slot)]);
            return;
        }
        if (kernel !== null) {
            const parentColumns = parentArchetype < 0 ? noColumns : kernel.upColumnsOf(state.archetypes[parentArchetype]);
            kernel.kernel()(kernel.columnsOf(archetype), start, end, values, kernel.lookups, kernel.description.keys, args, kernelCommands, tick, slots, slot * partialCount, rows, parents, parentColumns, parentArchetype >= 0, kernel.sharedOf(archetype));
            return;
        }
        if (up === null) return;
        const row = bindRow(archetype);
        // The parent's row is bound after the system's own, for the archetype both may share.
        const parentRow = parentArchetype < 0 ? null : bindParent(state.archetypes[parentArchetype]);
        const upContext = context.value;
        const input = runInput;
        upContext.up = parentRow === null ? null : parentRow.value;
        const { body } = system;
        for (let n = start; n < end && !holdings.removed; n++) {
            row.index = rows[n];
            if (parentRow !== null) parentRow.index = parents[n];
            const returned = body(row.value, upContext, input);
            if (returned !== undefined) noPromise(returned);
        }
    };

    /** The tick rows pass after for `runOrdered`'s filters, as `sinceFor` gives it, and those filters. */
    let orderSince = -1;
    const orderPassing: Passing = { filters: filtersOf, since: archetype => sinceFor(archetype, orderSince) };

    /**
     * Runs the rows the `order` index holds in its order, those that pass the change filters, run by run of one
     * archetype, on this thread: commands and reductions follow the index's order.
     */
    const runOrdered = (order: Ordered, since: number, values: readonly unknown[], args: unknown, tick: number): void => {
        const sorted = indexLookups.ordered?.sorted ?? null;
        if (sorted === null) return;
        if (kernel === null && since < 0) return runBodiesInOrder(order, sorted);
        orderSince = since;
        const runs = order.runs(sorted, matches, since < 0 ? null : orderPassing);
        const slot = partialCount === 0 ? 0 : takeSlots(1);
        const contextValue = context.value;
        const input = runInput;
        for (let k = 0; k < runs.length && !holdings.removed; k++) {
            const run = runs[k];
            const archetype = matches[run.owner];
            if (kernel !== null) {
                runUpRows(archetype, -1, run.rows, run.parents, run.start, run.end, values, args, tick, slot);
                continue;
            }
            const row = bindRow(archetype);
            const { value } = row;
            const { body } = system;
            for (let n = run.start; n < run.end && !holdings.removed; n++) {
                row.index = run.rows[n];
                const returned = body(value, contextValue, input);
                if (returned !== undefined) noPromise(returned);
            }
        }
    };

    /** Every row the `order` index holds of the matches, walking its entries, its body bound again where the archetype changes. */
    const runBodiesInOrder = (order: Ordered, sorted: SortedTable): void => {
        const owners = order.owners(matches);
        const { entries, stride, words, lengths, blocks } = sorted;
        const contextValue = context.value;
        const input = runInput;
        const { body } = system;
        let current = -1;
        let row: ReturnType<typeof bindRow> | null = null;
        let value: object | null = null;
        for (let k = 0; k < blocks && !holdings.removed; k++) {
            const block = sorted.order[k];
            const base = blockBase(sorted, block) + words;
            for (let j = 0, length = lengths[block]; j < length && !holdings.removed; j++) {
                const at = base + j * stride;
                const archetype = entries[at + 1];
                const owner = archetype < owners.length ? owners[archetype] : -1;
                if (owner < 0) continue;
                if (owner !== current || row === null || value === null) {
                    // The row is found once; after, it's bound in place, as often as every row when archetypes interleave,
                    // unless which optional components an archetype has picks another row.
                    if (row === null || optional) row = bindRow(matches[owner]);
                    else row.bind(matches[owner]);
                    value = row.value;
                    current = owner;
                }
                row.index = entries[at + 2];
                const returned = body(value, contextValue, input);
                if (returned !== undefined) noPromise(returned);
            }
        }
    };

    /** Posts listed rows to workers as claimed pieces of a WASM kernel, which takes `up`'s addresses after the lookups. */
    const postUp = (workers: Workers, index: number, run: Run, values: readonly unknown[], args: unknown, tick: number): Promise<TaskResult>[] => {
        if (kernel === null || kernel.wasm === null) return [];
        const parentColumns = run.parent < 0 ? noColumns : kernel.upColumnsOf(state.archetypes[run.parent]);
        const scalars = [
            ...kernel.lookupParameters(),
            ...indexParameters,
            run.rows.byteOffset, run.parents.byteOffset, run.parent >= 0 ? 1 : 0,
            ...(kernel.description.upColumns ?? []).map((_, k) => parentColumns[k]?.byteOffset ?? 0),
            ...scalarValues(kernel.wasm.scalars, values, args, kernel.sharedOf(matches[run.owner])),
        ];
        const count = run.end - run.start;
        const { pool } = workers;
        const participants = Math.min(pool.size, Math.ceil(count / minimumFor(workers)));
        const first = workers.next;
        workers.next = (first + participants) % pool.size;
        const grain = Math.ceil(count / (participants * claimsPerWorker) / chunkAlignment) * chunkAlignment;
        return pool.claimed(first, participants, { kernel: index, archetype: matches[run.owner].id, start: run.start, end: run.end, tick, lastRun: -1, scalars, partials: -1, partialBytes: 0 }, grain);
    };

    /**
     * Runs an `up` system's rows depth by depth from the roots, each depth's groups on the main thread or, for a WASM
     * kernel without reductions, across workers, settling before the next depth starts. With change filters, only the
     * rows `up` marks run: those passing the filters, and those whose parent changed. Returns a chunk when workers run
     * any of it.
     */
    const runUp = (since: number, values: readonly unknown[], args: unknown, tick: number, workers: Workers | null, index: number): Promise<readonly ChunkResult[]> | null => {
        if (up === null) return null;
        const slot = partialCount === 0 ? 0 : takeSlots(1);
        const pass = since < 0 ? up.wholePass(up.levels(matches)) : up.filtered(matches, addedIds, changedIds, since);
        if (pass === null) return null;
        const { next, clear } = pass;
        const runLocally = (run: Run): void => runUpRows(matches[run.owner], run.parent, run.rows, run.parents, run.start, run.end, values, args, tick, slot);
        const parallel = workers !== null && kernel !== null && kernel.wasm !== null && kernel.compiled() !== null && partialCount === 0
            && kernel.lookupParameters().length + indexParameters.length + 3 + (kernel.description.upColumns?.length ?? 0) + kernel.wasm.scalars.length <= maximumScalars;
        if (!parallel || workers === null) {
            try {
                for (let runs = next(); runs !== null; runs = next()) for (const run of runs) runLocally(run);
            }
            finally {
                clear();
            }
            return null;
        }
        return (async (): Promise<readonly ChunkResult[]> => {
            const results: ChunkResult[] = [];
            try {
                for (let runs = next(); runs !== null; runs = next()) {
                    const pending: Promise<TaskResult>[] = [];
                    for (const run of runs) {
                        if (run.end - run.start >= minimumFor(workers)) pending.push(...postUp(workers, index, run, values, args, tick));
                        else runLocally(run);
                    }
                    // A depth run on the main thread alone needs no wait.
                    if (pending.length === 0) continue;
                    const settled = await Promise.all(pending);
                    results.push(...settled);
                    // A failed depth stops the deeper ones, which would read what it didn't write.
                    if (settled.some(result => result.error !== undefined)) return results;
                }
            }
            catch (error) {
                results.push({ commands: emptyBuffer, error });
            }
            finally {
                clear();
            }
            return results;
        })();
    };

    /** WASM kernels with few enough scalars dispatch through shared memory. */
    const isFast = (bound: BoundKernel | null): boolean =>
        bound !== null && bound.wasm !== null && bound.compiled() !== null
        && bound.lookupParameters().length + indexParameters.length + bound.wasm.scalars.length + (partialCount > 0 ? 2 : 0) <= maximumScalars;
    /** Rows below which an archetype runs on the main thread. Shared-memory dispatch is cheap enough that half the size pays off. */
    const minimumFor = (workers: Workers): number => isFast(kernel) ? workers.minimumChunk / 2 : workers.minimumChunk;

    /**
     * Splits an archetype's rows across workers, at least `minimumChunk` rows each. WASM kernels claim pieces, from
     * home ranges and then from each other, so cores of different speeds finish together; others take even shares.
     */
    const postChunks = (workers: Workers, index: number, archetype: Archetype, since: number, values: readonly unknown[], args: unknown, tick: number): Chunk[] => {
        const { count } = archetype;
        const { pool } = workers;
        const bound = kernel;
        const scalars = bound !== null && bound.wasm !== null ? [...bound.lookupParameters(), ...indexParameters, ...scalarValues(bound.wasm.scalars, values, args, bound.sharedOf(archetype))] : [];
        const fast = isFast(bound) && bound !== null && bound.allPresent(archetype);
        const participants = Math.min(pool.size, Math.ceil(count / minimumFor(workers)));
        const aligned = (rows: number): number => Math.ceil(rows / chunkAlignment) * chunkAlignment;
        // WASM chunks go through shared memory. The main thread doesn't take one: measured, it finishes later than an
        // idle worker.
        if (fast) {
            // A split over every worker maps home ranges the same way each run, so each worker gets back the rows it
            // last ran and finds them in its cache; smaller splits rotate, so small archetypes don't queue on one
            // worker.
            const full = participants === pool.size;
            const first = full ? 0 : workers.next;
            if (!full) workers.next = (first + participants) % pool.size;
            const grain = aligned(Math.ceil(count / (participants * claimsPerWorker)));
            // One slot per piece, so the fold's order is the pieces', whichever worker runs each.
            const firstSlot = partialCount === 0 ? 0 : takeSlots(Math.ceil(count / grain));
            return pool.claimed(first, participants, { kernel: index, archetype: archetype.id, start: 0, end: count, tick, lastRun: since, scalars, partials: partialAddress(firstSlot), partialBytes: partialCount * 8 }, grain);
        }
        const size = aligned(Math.ceil(count / participants));
        const chunks: Chunk[] = [];
        for (let start = 0; start < count; start += size) {
            const message = {
                kind: "run", kernel: index, archetype: archetype.id, start, end: Math.min(count, start + size), tick, lastRun: since, resources: values, args,
                partials: partialCount === 0 ? -1 : partialAddress(takeSlots(1)), lookups: bound === null ? noIndexParameters : bound.lookupParameters(), indexes: indexParameters,
                shared: bound === null ? noValues : bound.sharedOf(archetype),
            } as const;
            const worker = workers.next;
            workers.next = (worker + 1) % pool.size;
            chunks.push(pool.request(worker, message));
        }
        return chunks;
    };

    const words = new Uint32Array(recordWords);
    const floats = new Float32Array(words.buffer);
    const integers = new Int32Array(words.buffer);

    /** The word address of a typed array resource's first element in the GPU copy, uploaded first. */
    const arrayAddress = (key: Key | undefined): number => {
        const gpu = state.gpu;
        const archetype = resourceArchetype(state);
        if (gpu === null || key === undefined || archetype === undefined) return 0;
        const { storage, row } = resourceCell(state, key);
        return gpu.rowAddress(archetype, storage, row, state.tick);
    };

    /** Writes a dispatch's scalars from `first`: a shared value's leaf keeps its type, as its column would; the rest are f32. */
    const writeScalars = (bound: BoundKernel, scalars: readonly WasmScalar[], first: number, values: readonly unknown[], args: unknown, archetype: Archetype): void => {
        const shared = bound.sharedOf(archetype);
        for (let s = 0; s < scalars.length; s++) {
            const scalar = scalars[s];
            // A typed array's word address in the GPU copy of the resources' row.
            if (scalar.source === "resource" && scalar.path[0] === "address") {
                words[first + s] = arrayAddress(bound.description.resources[scalar.index]);
                continue;
            }
            const value = scalarValue(scalar, values, args, shared);
            switch (bound.scalarKind(scalar)) {
                case "i32": integers[first + s] = value; break;
                case "u32": case "bool": words[first + s] = value; break;
                default: floats[first + s] = value;
            }
        }
    };

    /** Marks the typed array resources it writes as ahead on the GPU, for the CPU to read back. */
    const markArrayWrites = (gpu: GpuEngine): void => {
        const resources = resourceArchetype(state);
        if (resources !== undefined) for (const key of arrayWrites) gpu.markGpuWrites(resources, resourceCell(state, key).storage);
    };

    /** One dispatch per archetype, each with its record of row count, column addresses and scalars. */
    const runOnGpu = (values: readonly unknown[], args: unknown, tick: number): void => {
        const gpu = state.gpu;
        if (gpu === null || pipeline === null || kernel === null) return failPlacement("isn't loaded on the GPU");
        holdings.gpu = gpu;
        const { sources } = kernel.setup;
        const { scalars } = pipeline.kernel;
        const dispatches: { readonly offset: number; readonly count: number }[] = [];
        for (let k = 0; k < runCount; k++) {
            const archetype = runList[k];
            if (archetype.count === 0) continue;
            words[0] = archetype.count;
            sources.forEach((source, k) => {
                const storage = source.kind === "field" ? archetype.storageById[source.id] : undefined;
                words[1 + k] = storage === undefined ? 0 : gpu.upload(archetype, storage, tick);
            });
            writeScalars(kernel, scalars, 1 + sources.length, values, args, archetype);
            dispatches.push({ offset: gpu.record(keyOf(archetype), words), count: archetype.count });
        }
        if (dispatches.length === 0) return;
        const pass = gpu.encoder().beginComputePass();
        pass.setPipeline(pipeline.compute);
        for (const { offset, count } of dispatches) {
            pass.setBindGroup(0, gpu.computeGroup(), [offset]);
            const groups = Math.ceil(count / workgroupSize);
            const x = Math.min(groups, maximumWorkgroups);
            pass.dispatchWorkgroups(x, Math.ceil(groups / x));
        }
        pass.end();
        for (let k = 0; k < runCount; k++) {
            const archetype = runList[k];
            if (archetype.count === 0) continue;
            for (const id of writes) {
                const storage = archetype.storageById[id];
                if (storage === undefined) continue;
                gpu.markGpuWrites(archetype, storage);
                // Rows a GPU kernel writes are stamped as one, for the whole column.
                if (storage.ticked) storage.columnChanged = tick;
            }
        }
        markArrayWrites(gpu);
    };

    /** The component ids of the parent columns an `up` kernel reads, in order. */
    const upIds = (kernel?.description.upColumns ?? []).map(column => column.kind === "field" ? idOf(state, column.component) : -1);
    /** The order whose row lists the GPU holds. */
    let uploadedOrder: object | null = null;

    /**
     * An `up` kernel on the GPU: a dispatch per group, in order, in one pass, which keeps each depth's writes visible
     * to the next. Each record has the group's row count, its archetype's columns, its rows' and parents' rows'
     * addresses, whether it has a parent, the parent archetype's columns, and the scalars.
     */
    const runUpOnGpu = (values: readonly unknown[], args: unknown, tick: number): void => {
        const gpu = state.gpu;
        if (gpu === null || pipeline === null || kernel === null || up === null) return failPlacement("isn't loaded on the GPU");
        holdings.gpu = gpu;
        const order = up.levels(matches);
        const fresh = order !== uploadedOrder;
        const rowsAddress = gpu.uploadIndexes(`${leafNumber}:rows`, order.rows, order.size, fresh);
        const parentsAddress = gpu.uploadIndexes(`${leafNumber}:parents`, order.parents, order.size, fresh);
        uploadedOrder = order;
        const { sources } = kernel.setup;
        const { scalars } = pipeline.kernel;
        const dispatches: { readonly offset: number; readonly count: number }[] = [];
        for (let group = 0; group < order.groups; group++) {
            const start = order.groupStarts[group];
            const count = order.groupEnds[group] - start;
            if (count === 0) continue;
            const archetype = matches[order.groupOwners[group]];
            const parentId = order.groupParents[group];
            const parent = parentId < 0 ? null : state.archetypes[parentId];
            words[0] = count;
            sources.forEach((source, k) => {
                const storage = source.kind === "field" ? archetype.storageById[source.id] : undefined;
                words[1 + k] = storage === undefined ? 0 : gpu.upload(archetype, storage, tick);
            });
            const base = 1 + sources.length;
            words[base] = rowsAddress + start;
            words[base + 1] = parentsAddress + start;
            words[base + 2] = parent === null ? 0 : 1;
            upIds.forEach((id, k) => {
                const storage = parent?.storageById[id];
                words[base + 3 + k] = parent === null || storage === undefined ? 0 : gpu.upload(parent, storage, tick);
            });
            writeScalars(kernel, scalars, base + 3 + upIds.length, values, args, archetype);
            dispatches.push({ offset: gpu.record(`${leafNumber}:up:${group}`, words), count });
        }
        if (dispatches.length === 0) return;
        const pass = gpu.encoder().beginComputePass();
        pass.setPipeline(pipeline.compute);
        for (const { offset, count } of dispatches) {
            pass.setBindGroup(0, gpu.computeGroup(), [offset]);
            const groups = Math.ceil(count / workgroupSize);
            const x = Math.min(groups, maximumWorkgroups);
            pass.dispatchWorkgroups(x, Math.ceil(groups / x));
        }
        pass.end();
        for (const archetype of matches) {
            if (archetype.count === 0) continue;
            for (const id of writes) {
                const storage = archetype.storageById[id];
                if (storage === undefined) continue;
                gpu.markGpuWrites(archetype, storage);
                if (storage.ticked) storage.columnChanged = tick;
            }
        }
        markArrayWrites(gpu);
    };

    const runRender = (tick: number): void => {
        const gpu = state.gpu;
        // The device may be set to null after the system registered.
        if (gpu === null) return failPlacement("needs a world with a gpu device");
        if (typeof accessors === "string") return;
        holdings.gpu = gpu;
        if (orderedRender !== null) return runOrderedRender(gpu, tick, orderedRender);
        const group = declaration.shader?.group ?? 0;
        // Its query's `where` keeps it to the archetypes passing; without one, every match.
        const tables = runList.slice(0, runCount).filter(archetype => archetype.count > 0).map(archetype => {
            words[0] = archetype.count;
            accessors.forEach((accessor, k) => {
                const storage = archetype.storageById[idOf(state, accessor.component)];
                words[1 + k] = storage === undefined ? 0 : gpu.upload(archetype, storage, tick);
            });
            const offset = gpu.record(keyOf(archetype), words);
            return { count: archetype.count, bind: (pass: GPURenderPassEncoder | GPUComputePassEncoder) => pass.setBindGroup(group, gpu.renderGroup(), [offset]) };
        });
        // Work recorded so far is submitted first, so a body that fails partway loses only its own.
        gpu.submit();
        try {
            const returned = system.body({ device: gpu.device, encoder: gpu.encoder(), tables }, context.value);
            if (returned !== undefined) noPromise(returned);
        }
        catch (error) {
            gpu.discard();
            throw error;
        }
    };

    /** A render system with `order`: one table, nothing allocated while nothing it reads changed. */
    const runOrderedRender = (gpu: GpuEngine, tick: number, render: NonNullable<typeof orderedRender>): void => {
        const failure = render.prepare(gpu, matches, tick);
        if (failure !== null) return failPlacement(`can't render: ${failure}`);
        gpu.submit();
        try {
            const returned = system.body(render.context(gpu), context.value);
            if (returned !== undefined) noPromise(returned);
        }
        catch (error) {
            gpu.discard();
            throw error;
        }
    };

    const holdings: Holdings = {
        removed: false, released: false, partials: null, up: up ?? ordered, directories: kernel?.directories ?? [], indexes: indexLookups, gpu: null, prefix: `${leafNumber}:`,
        afterSync: partialCount > 0 ? new WeakRef(sizeSlots) : null, remote: null,
    };

    const conditionIs = (resources?.is ?? []).map(key => idOf(state, key));
    const conditionNot = (resources?.not ?? []).map(key => idOf(state, key));
    /** Whether a condition's value is neither `null` nor `false`. */
    const holding = (id: number): boolean => {
        const { storage, row } = resourceCell(state, state.keys[id]);
        const value = readCell(storage, row);
        return value !== null && value !== false;
    };
    const holds = (): boolean => conditionIs.every(holding) && !conditionNot.some(holding);
    const conditioned = conditionIs.length + conditionNot.length > 0;
    /** Whether an index of `indexFilters` changed its entries since `since`: refreshed before its tier, so current. */
    const indexesChangedSince = (since: number): boolean => {
        for (let k = 0; k < indexFilters.length; k++) if (indexFilters[k].changed > since) return true;
        return false;
    };
    /** Whether its only change filters are indexes, so a run in which none changed passes no row. */
    const indexesOnly = indexFiltered && addedIds.length + changedIds.length + resourceChanged.length === 0 && up === null;

    /** A GPU kernel that could never run on the GPU is rejected in every world, with or without one. */
    const load = async (): Promise<void> => {
        if (kernel === null) return;
        sizeSlots();
        await kernel.load();
        if (declaration.kernel !== "gpu") return;
        const generated = await kernel.gpu();
        if (typeof generated === "string") return failPlacement(`can't run on the GPU: ${generated}`);
        const upWords = up === null ? 0 : 3 + (kernel.description.upColumns?.length ?? 0);
        if (1 + kernel.setup.sources.length + upWords + generated.scalars.length > recordWords) failPlacement(`can't run on the GPU: it uses more than ${recordWords - 1} columns and values`);
        const gpu = state.gpu;
        if (placement !== "gpu" || gpu === null) return;
        const { device } = gpu;
        const compute = await device.createComputePipelineAsync({
            layout: device.createPipelineLayout({ bindGroupLayouts: [gpu.computeLayout] }),
            compute: { module: device.createShaderModule({ code: generated.code }), entryPoint: "main" },
        });
        pipeline = { compute, kernel: generated };
    };

    /**
     * Runs the archetypes `where` passes, each from its own point with change filters, posting large ones to workers:
     * apart from the loop over every match, which systems without `where` run.
     */
    const runPassing = (passing: NonNullable<typeof where>, since: number, values: readonly unknown[], args: unknown, tick: number, workers: Workers | null, index: number, chunks: Chunk[]): void => {
        passing.refresh(matches);
        if (debts !== null && state.arrivalRing !== null) debts.read(arrivals ??= viewOfArrivals(state.arrivalRing), tick, state.archetypes.length, lastRun, oldestPoint);
        runList = passing.passing;
        runCount = passing.count;
        const { indices } = passing;
        for (let k = 0; k < runCount; k++) {
            const archetype = runList[k];
            const m = indices[k];
            const from = sinceFor(archetype, !pointed || since < 0 ? since : pointSince(m, archetype));
            ranSinces[k] = from;
            if (pointed) {
                points[m] = tick;
                debts?.settle(archetype.id);
            }
            if (archetype.count === 0) continue;
            // Only resource and index filters, none of which changed since this archetype's point: no row passes.
            if (pointed && from >= 0 && addedIds.length + changedIds.length === 0) continue;
            if (kernel === null) runBody(archetype, from);
            else if (workers !== null && archetype.count >= minimumFor(workers)) {
                chunks.push(...postChunks(workers, index, archetype, from, values, args, tick));
                chunks.push(nextChunk());
            }
            else {
                if (archetype.count >= state.poolThreshold) state.poolWanted = true;
                runKernelLocally(kernel, archetype, from, values, args, tick);
            }
        }
    };

    /** Posts a fused group's pass over an archetype to workers, as claimed pieces of its fused kernel. */
    const postGroup = (workers: Workers, group: FusedGroup, archetype: Archetype, values: readonly unknown[], tick: number): Promise<TaskResult>[] => {
        const { count } = archetype;
        const { pool } = workers;
        const participants = Math.min(pool.size, Math.ceil(count / minimumFor(workers)));
        const full = participants === pool.size;
        const first = full ? 0 : workers.next;
        if (!full) workers.next = (first + participants) % pool.size;
        const grain = Math.ceil(Math.ceil(count / (participants * claimsPerWorker)) / chunkAlignment) * chunkAlignment;
        return pool.claimed(first, participants, { kernel: group.index, archetype: archetype.id, start: 0, end: count, tick, lastRun: -1, scalars: groupScalars(group, values), partials: -1, partialBytes: 0 }, grain);
    };

    const start = (input: unknown, offered: Workers | null, index: number, role: FusionRole | null = null): readonly Chunk[] => {
        const workers = contended || !split ? null : offered;
        ran = false;
        result = undefined;
        // A fused group runs while every member lives; its last member runs the archetypes every member matches.
        const group = role !== null && kernel !== null && joinGroup(state, role, workers !== null) ? role.group : null;
        const lastMember = group !== null && role !== null && role.member === group.members.length - 1;
        // Removed during the run it's in: its body isn't called again, and as the group's last member, the members
        // before it run their own.
        if (holdings.removed) {
            if (group !== null && lastMember) {
                refreshMatches();
                for (const archetype of matches) if (archetype.count > 0 && groupCovers(group, archetype)) for (const entry of group.held) entry?.runOwn(archetype);
                group.held.fill(null);
            }
            return noChunks;
        }
        // A system whose conditions don't hold is skipped, successfully, and keeps its `lastRun`.
        if (conditioned && !holds()) return noChunks;
        lastRun = within(lastRun, state.tick);
        // With points, an index changed since the oldest archetype's may pass that archetype's rows.
        const indexesChanged = indexFiltered && indexesChangedSince(pointed ? (refreshMatches(), within(oldestOwed(), state.tick)) : lastRun);
        // One filtered only by indexes, none of which changed, is skipped as when a condition fails.
        if (indexesOnly && !indexesChanged) return noChunks;
        const tick = advanceTick(state);
        for (let k = 0; k < writes.length; k++) state.written[writes[k]] = tick;
        for (let k = 0; k < arrayWrites.length; k++) {
            const { storage, row } = resourceCell(state, arrayWrites[k]);
            stampedBefore[k] = storage.changed[row];
            stampChanged(storage, row, tick);
        }
        lookupSince.value = lastRun;
        const args = ownInput(input);
        slotsUsed = 0;
        // The last run's spawns were committed, or dropped with its sync point.
        if (spawns) for (let b = 0; b < spawnBatches.length; b++) spawnBatches[b].count = unstaged[b] = 0;
        const chunks = runChunks;
        // Truncated to one rather than emptied: emptying an array drops its backing store, which the push would
        // allocate again. Setting the length costs a run more than the check, so it's set only when it differs.
        if (chunks.length !== 1) chunks.length = 1;
        // The first buffer, as `nextChunk` gives it, with nothing staged yet to stage.
        used = 1;
        holder.buffer = owned[0];
        chunks[0] = ownedChunks[0];
        try {
            // With points, resource and index filters pass an archetype's rows by its own point.
            const resourcesChanged = !pointed && (indexesChanged || (resourceChanged.length > 0 && resourcesChangedSince(lastRun)) || (traitsChanged !== null && traitsChanged(lastRun)));
            /** -1 passes every row. */
            const since = !filtered || resourcesChanged ? -1 : lastRun;
            ranSince = since;
            targetRan = false;
            context.bind();
            runInput = args;
            if (indexed && kernel !== null) indexParameters = kernel.refreshIndexes(lastRun);
            if (placement === "render") {
                refreshRunList();
                runRender(tick);
                return chunks;
            }
            if (query === undefined) {
                ran = since < 0;
                if (ran) {
                    const value = system.body(context.value, args);
                    if (isThenable(value)) throw new Error(returnedPromise);
                    // Kept only for the run that resolves to it.
                    if (state.wanted === leaf) result = value;
                }
                return chunks;
            }
            // Only resource and index filters, none of which changed: no row passes, unless its parent changed.
            if (since >= 0 && addedIds.length + changedIds.length === 0 && up === null && !pointed) return chunks;
            ran = true;
            refreshMatches();
            if (target !== undefined) {
                runTarget(Reflect.get(Object(args), target));
                return chunks;
            }
            const values = kernel === null || kernel.description.resources.length === 0 ? noValues : kernel.description.resources.map(key => {
                const { storage, row } = resourceCell(state, key);
                // A typed array is given in place, which its kernel reads and writes.
                const { layout } = storage;
                return layout.kind === "linear" && layout.array !== undefined ? layout.array.live(storage.views, row) : readCell(storage, row);
            });
            if (placement === "gpu") {
                refreshRunList();
                if (up !== null) runUpOnGpu(values, args, tick);
                else runOnGpu(values, args, tick);
                return chunks;
            }
            if (up !== null) {
                if (workers === null && kernel !== null) for (const archetype of matches) if (archetype.count >= state.poolThreshold) state.poolWanted = true;
                const parallel = runUp(since, values, args, tick, workers, index);
                if (parallel !== null) chunks.push(parallel);
                return chunks;
            }
            if (ordered !== null) {
                runOrdered(ordered, since, values, args, tick);
                return chunks;
            }
            if (where !== null) {
                runPassing(where, since, values, args, tick, workers, index, chunks);
                return chunks;
            }
            if (group !== null && role !== null && !lastMember && kernel !== null) {
                group.held[role.member] = { values, tick, runOwn: ownRun(kernel, values, args, tick) };
            }
            for (const archetype of matches) {
                if (archetype.count === 0) continue;
                const from = sinceFor(archetype, since);
                if (kernel === null) runBody(archetype, from);
                else if (group !== null && groupCovers(group, archetype)) {
                    if (!lastMember) continue;
                    if (workers !== null && archetype.count >= minimumFor(workers) && groupOnWorkers(group) && groupHeld(group)) {
                        chunks.push(...postGroup(workers, group, archetype, values, tick));
                        chunks.push(nextChunk());
                    }
                    else {
                        if (archetype.count >= state.poolThreshold) state.poolWanted = true;
                        runGroup(group, archetype, values, tick, ownRun(kernel, values, args, tick));
                    }
                }
                else if (workers !== null && archetype.count >= minimumFor(workers)) {
                    chunks.push(...postChunks(workers, index, archetype, from, values, args, tick));
                    chunks.push(nextChunk());
                }
                else {
                    if (archetype.count >= state.poolThreshold) state.poolWanted = true;
                    runKernelLocally(kernel, archetype, from, values, args, tick);
                }
            }
            if (group !== null && lastMember) group.held.fill(null);
            return chunks;
        }
        catch (error) {
            // Chunks already posted still finish before the sync point.
            chunks.push({ commands: emptyBuffer, error });
            return chunks;
        }
        finally {
            if (spawns) {
                stageSpawns();
                endBlock(block, state.unused);
            }
            lastRun = tick;
        }
    };

    /** Whether the last run ran its body on a row: a target's, one its parent's change passed, or one its filters passed. */
    const bodyRanOnRow = (): boolean => {
        if (target !== undefined) return targetRan;
        if (up !== null) return true;
        const list = where === null ? matches : runList;
        const count = where === null ? matches.length : runCount;
        for (let k = 0; k < count; k++) {
            const archetype = list[k];
            if (archetype.count === 0) continue;
            const from = where === null ? sinceFor(archetype, ranSince) : ranSince < 0 ? -1 : ranSinces[k];
            if (from < 0) return true;
            let passed = false;
            forEachPassingRange(filtersOf(archetype), from, 0, archetype.count, () => { passed = true; });
            if (passed) return true;
        }
        return false;
    };

    const finish = (failed: boolean): readonly Float64Array[] | null => {
        if (!ran || failed || targets.length === 0) return null;
        if (kernel === null) return context.reduced;
        targets.forEach((target, t) => folded[t]?.fill(identityOf(target.operator)));
        partialLeaves.forEach(({ target, leaf }, k) => {
            const operator = targets[target]?.operator ?? "+";
            const values = folded[target];
            if (values === undefined) return;
            for (let slot = 0; slot < slotsUsed; slot++) values[leaf] = combine(operator, values[leaf] ?? NaN, slots[slot * partialCount + k] ?? NaN);
        });
        return folded;
    };

    const setup = (index: number): KernelSetup | null => {
        if (kernel === null) return null;
        const compiled = kernel.compiled();
        return {
            index,
            url: kernel.description.url,
            ...kernel.setup,
            // A worker's commands and spawns leave other components' starts to the world, so only data crosses.
            starts: kernel.setup.starts.map((start, k) => state.layouts[kernel.setup.keys[k]]?.kind === "linear" ? start : null),
            // An `up` kernel is passed only the rows that pass its filters.
            added: up === null ? addedIds : [],
            changed: up === null ? changedIds : [],
            reduces: partialCount > 0,
            wasm: compiled === null || kernel.wasm === null ? null : { module: compiled.module, scalars: kernel.wasm.scalars, imports: kernel.wasm.imports },
        };
    };

    return {
        kernel,
        placement,
        touches,
        writes,
        looks,
        lookupWrites,
        resourceWrites: resourceWritesOf(state, declaration),
        resourceUses: resourceUsesOf(state, declaration),
        matched: () => {
            refreshMatches();
            return matches;
        },
        isMatched: archetype => {
            refreshMatches();
            return (matchOf[archetype.id] ?? -1) >= 0;
        },
        indexes: indexLookups.uses,
        load,
        setup,
        start,
        targets,
        finish,
        afterSync: partialCount > 0 ? sizeSlots : null,
        holdings,
        remote: null,
        joined: null,
        tables: declaration.tables ?? null,
        lastRun: () => lastRun,
        takeResult: () => {
            const taken = result;
            result = undefined;
            return taken;
        },
        didRun: () => ran && (query === undefined || bodyRanOnRow()),
        restart: declaration.readonly !== true || !holdsNothing(holdings) ? null : since => {
            lastRun = since;
            holdings.removed = false;
            holdings.released = false;
        },
    };
};

const nothing: readonly never[] = [];

/** What runs read in place of a runner whose system was removed during them: it runs nothing. */
export const removedRunner: Runner = {
    kernel: null,
    placement: "cpu",
    touches: nothing,
    writes: nothing,
    looks: nothing,
    lookupWrites: nothing,
    resourceWrites: nothing,
    resourceUses: nothing,
    matched: () => nothing,
    isMatched: () => false,
    indexes: nothing,
    load: async () => {},
    setup: () => null,
    start: () => nothing,
    targets: nothing,
    finish: () => null,
    afterSync: null,
    holdings: { ...holdingNothing(), removed: true, released: true },
    remote: null,
    joined: null,
    tables: null,
    lastRun: () => 0,
    takeResult: () => undefined,
    didRun: () => false,
    restart: null,
};
