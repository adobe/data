// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Component } from '../../interface/component/component.js';
import type { Entity } from '../../interface/entity/entity.js';
import type { SyncSystem } from '../../interface/system/sync-system.js';
import type { ChangeSet } from '../../interface/system/sync-system-body.js';
import type { Commands } from '../../interface/system/commands.js';
import type { Archetype } from './archetype.js';
import { createBuffer, valueAt, type CommandBuffer } from './buffer.js';
import { readCell } from './cells.js';
import { createCommands } from './commands.js';
import { asEntity, indexOf, locate, entityArchetype, entityRow } from './entities.js';
import { createContext, rowBinder, type Context } from './rows.js';
import { idOf, type Key, type State } from './state.js';
import type { Queued } from './synchronize.js';
import type { ReadonlyType } from '../../interface/component/value.js';
import type { EnteredSystem, ExitedSystem } from '../../interface/system/sync-system.js';
import { declaredOf, declaresTrait, labelOf, newestKeyOf, threadOf, threadOfDeclaration } from '../../interface/registry/index.js';
import { holdsValuesOf } from './where.js';
import type { ResolvedChanges } from '../../interface/system/sync-system.js';
import type { Layout } from '../../interface/registry/layout.js';
import type { TaskChannel } from './remote-systems.js';
import { resourceOffsetsOf, writeStops, type StopsOf } from './stop-lists.js';
import { acquireLookups, refreshUses, type IndexLookups } from './indexes.js';
import { indexWatchesOf } from './lookup-keys.js';
import { takeResourceChanges, watchResource, type ResourceChange } from './resource-changes.js';
import { takeRowsWritten } from './rows-written.js';
import type { Resource } from '../../interface/resource/resource.js';

/** A registered sync system, resolved for a world: what it matches or watches, its context, and the buffer its commands go to. */
export type SyncSystemRunner = {
    readonly syncSystem: SyncSystem;
    readonly required: readonly number[];
    readonly excluded: readonly number[];
    /** For a changes system: whether it watches a component, by id. */
    readonly watches: (id: number) => boolean;
    /** For a changes system: the resources it watches, by id, which grow as resources declaring a trait it watches register. */
    readonly resourceWatches: number[];
    /** By archetype id: 1 if it matches, 2 if not, 0 until known. */
    readonly matches: number[];
    /** For an exited or entered system whose query has a `where`: whether an archetype holds its values, and by archetype id the generation `matches` is of. */
    readonly holds: ((archetype: Archetype) => boolean) | null;
    readonly generations: number[];
    /** For an entered system: whether it has yet to run for every entity it matches, as it does at the first sync point it's active at. */
    initial: boolean;
    /** For an entered system, while a sync point applies: the entities that start matching, which it runs for once it applied. */
    readonly entering: number[];
    readonly context: Context;
    /** A new buffer each sync point it issues commands in, since the last one is queued for the next. */
    readonly target: { buffer: CommandBuffer };
    readonly commands: Commands;
    readonly reads: readonly Key[];
    /** Its optional components, which its row reads where the entity had them. */
    readonly optional: readonly Key[];
    /** The indexes its lookups go through, held for the world's life. */
    readonly indexes: IndexLookups;
    /** Where a joined thread fills its thread: its stops go to that thread's stop lists, and it runs there. */
    remote: RemoteExitedSystem | null;
};

/** Before a sync point's sync systems run, or every live match's once the world is disposed: refreshes the indexes they look up through. */
export const refreshSyncSystemIndexes = (state: State): void => {
    for (const runner of state.syncSystems) if (runner.remote === null && runner.indexes.uses.length > 0) refreshUses(state, runner.indexes.uses);
};

/** A sync system placed on a joined thread: its channel, and what its stop lists hold. */
export type RemoteExitedSystem = StopsOf & { readonly channel: TaskChannel };

export const isSyncSystem = (value: { readonly kind: string }): value is SyncSystem => value.kind === "exited" || value.kind === "entered" || value.kind === "changes";

export const createSyncSystemRunner = (state: State, syncSystem: SyncSystem): SyncSystemRunner => {
    const { declaration } = syncSystem;
    const query = syncSystem.kind === "changes" ? undefined : syncSystem.declaration.components;
    const reads = query?.read ?? [];
    // By default every component, including ones a world first meets later; never resources, nor
    // the objects a joined thread fills, whose storage here holds only tags.
    const everyComponent = (id: number): boolean => !state.resources.has(id) && state.remote[id] === undefined;
    let watches = everyComponent;
    const resourceWatches: number[] = [];
    if (syncSystem.kind === "changes") {
        const { watch } = syncSystem.declaration;
        followResources(state, watch, resourceWatches);
        if (watch.components !== true) {
            const listed = new Set(watch.components.map(key => idOf(state, key)));
            const traits = watch.componentTraits;
            if (traits.length === 0) watches = id => listed.has(id);
            else {
                /** By id: 1 where its key declares one of the traits, 2 where it doesn't. */
                const declaring: number[] = [];
                watches = id => listed.has(id) || (everyComponent(id) && (declaring[id] ??= declaresTrait(state.keys[id], traits) ? 1 : 2) === 1);
            }
        }
    }
    const target = { buffer: createBuffer() };
    const commands = createCommands(state, target);
    // One on another thread than the world's runs there after the sync point, so it issues none, wherever it runs.
    const thread = syncSystem.kind === "exited" ? threadOf(syncSystem.declaration, "Exited system", syncSystem.name) : null;
    const commanding = thread === null || thread === "world";
    const indexes = acquireLookups(state, declaration.lookup);
    const holds = query?.where === undefined ? null : holdsValuesOf(state, query.where, true);
    if (typeof holds === "symbol") throw new Error(`${syncSystem.kind === "exited" ? "Exited" : "Entered"} system "${syncSystem.name}": its query's where names "${labelOf(holds)}", which isn't a shared component.`);
    // Followed for the world's life, as sync systems are; their ticks start before the next run.
    for (const key of indexWatchesOf(declaration.lookup)) state.watchesPending.push(idOf(state, key));
    return {
        syncSystem,
        required: [...new Set([...reads, ...query?.has ?? []])].filter(key => !(query?.optional ?? []).includes(key)).map(key => idOf(state, key)),
        excluded: (query?.not ?? []).map(key => idOf(state, key)),
        watches,
        resourceWatches,
        matches: [],
        holds,
        generations: [],
        initial: syncSystem.kind === "entered",
        entering: [],
        context: createContext(state, declaration, commanding ? { commands, indexes: indexes.byName } : { indexes: indexes.byName }),
        target,
        commands,
        reads,
        optional: query?.optional ?? [],
        indexes,
        remote: null,
    };
};

/**
 * The resources a changes system watches: those it lists, and those registered so far that declare a trait it
 * watches, but those on another thread than the world's.
 */
export const watchedResourcesOf = (watch: ResolvedChanges["watch"]): readonly Key[] => {
    if (watch.resourceTraits.length === 0) return watch.resources;
    const found: Key[] = [...watch.resources];
    for (const [key, declared] of declaredOf("resource")) {
        const thread = threadOfDeclaration(declared);
        if ((thread === null || thread === "world") && declaresTrait(key, watch.resourceTraits)) found.push(key);
    }
    return found;
};

/** Adds to `ids` each resource a changes system watches that it doesn't hold, following its changes from now. */
export const followResources = (state: State, watch: ResolvedChanges["watch"], ids: number[]): void => {
    for (const key of watchedResourcesOf(watch)) {
        const id = idOf(state, key);
        if (ids.includes(id)) continue;
        ids.push(id);
        watchResource(state, id);
    }
};

/**
 * Places a sync system on a joined thread's channel, posting it there, or back on the world's thread with null. Its reads
 * are listed as the thread reads them: objects by their tags, linear structs by their bytes, strings by handles of
 * copies of their records. Throws if the thread can't name it.
 */
export const placeSyncSystem = (state: State, runner: SyncSystemRunner, channel: TaskChannel | null): void => {
    const { syncSystem } = runner;
    if (channel === null || syncSystem.kind !== "exited") {
        runner.remote = null;
        return;
    }
    const objects: number[] = [];
    const linear: number[] = [];
    const strides: number[] = [];
    const copies: boolean[] = [];
    for (const key of runner.reads) {
        const id = idOf(state, key);
        const layout = state.layouts[id];
        if (layout.kind === "object") objects.push(id);
        // A string's stops hold copies of its records, which the thread may read past their entity's sync point.
        else if (layout.kind === "linear" || layout.kind === "string") {
            linear.push(id);
            strides.push(layout.stride);
            copies.push(layout.kind === "string");
        }
    }
    // Its string and linear resources, in the order the thread's context reads them, copied as of before apply.
    const stringResources: number[] = [];
    const linearResources: number[] = [];
    const resourceStrides: number[] = [];
    const stringStarts: unknown[] = [];
    const linearStarts: unknown[] = [];
    const resourceLayouts: Layout[] = [];
    for (const key of new Set<Key>(syncSystem.declaration.resources?.read ?? [])) {
        const id = idOf(state, key);
        const layout = state.layouts[id];
        if (layout.kind === "string") {
            stringResources.push(id);
            stringStarts.push(state.starts[id]);
        }
        else if (layout.kind === "linear") {
            linearResources.push(id);
            resourceStrides.push(layout.stride);
            linearStarts.push(state.starts[id]);
            resourceLayouts.push(layout);
        }
    }
    const resourceOffsets = resourceOffsetsOf(stringResources.length, resourceStrides);
    const index = channel.placeSyncSystem(state, syncSystem);
    runner.remote = { syncSystem, index, objects, linear, strides, copies, stringResources, linearResources, resourceStrides, resourceOffsets, stringStarts, linearStarts, resourceLayouts, entries: [], channel };
};

const matches = (runner: SyncSystemRunner, archetype: Archetype): boolean => {
    let known = runner.matches[archetype.id] ?? 0;
    // An archetype reclaimed and reused holds other shared values, so a `where` matches it again.
    if (known === 0 || (runner.holds !== null && runner.generations[archetype.id] !== archetype.generation)) {
        const { storageById } = archetype;
        known = !archetype.resource && runner.required.every(id => storageById[id] !== undefined) && runner.excluded.every(id => storageById[id] === undefined)
            && (runner.holds === null || runner.holds(archetype)) ? 1 : 2;
        runner.matches[archetype.id] = known;
        if (runner.holds !== null) runner.generations[archetype.id] = archetype.generation;
    }
    return known === 1;
};

/** Whether the entity at `entry` was alive before this sync point: neither spawned by a command nor committed from a batch here. */
const fromOf = (state: State, entry: number): Archetype | null => {
    const { plan } = state;
    const from = plan.from[entry];
    if (from < 0) return null;
    const first = state.born?.get(from);
    return first !== undefined && entityRow(state.entities, indexOf(plan.entity[entry])) >= first ? null : state.archetypes[from];
};

type Untyped = { body(row: object, context: object): void };

/** What a sync system threw, kept for after the sync point applies; `"thread"` for one whose thread is gone. */
export type Thrown = { readonly syncSystem: SyncSystem; readonly error: unknown; readonly kind?: "thread" };

/** Calls `body`, keeping what it throws, and while sync systems' runs are followed (`State.syncSystemsRan`), that it ran. */
const guarded = (state: State, errors: Thrown[], syncSystem: SyncSystem, body: () => void): void => {
    state.syncSystemsRan?.add(syncSystem);
    try { body(); }
    catch (error) { errors.push({ syncSystem, error }); }
};

/** Whether the entity at `entry` stops matching: it matched before, and is despawned, no longer matches, or had a required component replaced. */
const stops = (state: State, runner: SyncSystemRunner, entry: number): Archetype | null => {
    const { plan, archetypes } = state;
    const fromId = plan.from[entry];
    if (fromId < 0) return null;
    const from = archetypes[fromId];
    if (!matches(runner, from)) return null;
    const { born } = state;
    if (born !== null && born.size > 0) {
        // Committed from a batch here, so it wasn't alive before.
        const first = born.get(fromId);
        if (first !== undefined && entityRow(state.entities, indexOf(plan.entity[entry])) >= first) return null;
    }
    if (plan.despawned[entry] === 1 || !matches(runner, archetypes[plan.to[entry]])) return from;
    return plan.fresh.size > 0 && (plan.fresh.get(entry)?.some(id => runner.required.includes(id)) ?? false) ? from : null;
};

/** A sync system a joined thread runs: its stops, staged for the thread's stop list. */
const stageStops = (state: State, runner: SyncSystemRunner, remote: RemoteExitedSystem): void => {
    for (let entry = 0; entry < state.plan.count; entry++) if (stops(state, runner, entry) !== null) remote.entries.push(entry);
    if (remote.entries.length > 0) remote.channel.stops.staged.push(remote);
};

/** Each entity that stops matching, its body run against its row before apply. */
const runStops = (state: State, runner: SyncSystemRunner, leaf: ExitedSystem, errors: Thrown[]): void => {
    // Rows and contexts are built to each sync system's declaration, so its body accepts them.
    const syncSystem: Untyped = leaf;
    const { plan, entities } = state;
    const byArchetype = new Map<Archetype, number[]>();
    for (let entry = 0; entry < plan.count; entry++) {
        const from = stops(state, runner, entry);
        if (from === null) continue;
        let entries = byArchetype.get(from);
        if (entries === undefined) byArchetype.set(from, entries = []);
        entries.push(entry);
    }
    if (byArchetype.size === 0) return;
    state.syncSystemsRan?.add(leaf);
    const bind = rowBinder(state, runner.reads, [], runner.optional);
    const context = runner.context.value;
    for (const [archetype, stopped] of byArchetype) {
        const row = bind(archetype);
        for (const entry of stopped) {
            row.index = entityRow(entities, indexOf(plan.entity[entry]));
            try { syncSystem.body(row.value, context); }
            catch (error) { errors.push({ syncSystem: leaf, error }); }
        }
    }
};

const missing = Symbol("missing");

/** The last value commands give `id` within an entry's ranges, in issue order, or `missing`. */
export const commandValue = (state: State, queued: readonly Queued[], entry: number, id: number): unknown => {
    const { plan } = state;
    if (plan.start[entry] < 0) return missing;
    const last = (buffer: number, start: number, end: number, found: unknown): unknown => {
        const commands = queued[buffer].buffer;
        const { ids } = commands;
        let at = -1;
        for (let k = start; k < end; k++) if (ids[k] === id) at = k;
        return at < 0 ? found : valueAt(commands, at, state.layouts);
    };
    let value = last(plan.buffer[entry], plan.start[entry], plan.end[entry], missing);
    const more = plan.more.size === 0 ? undefined : plan.more.get(entry);
    if (more !== undefined) for (let r = 0; r < more.length; r += 3) value = last(more[r], more[r + 1], more[r + 2], value);
    return value;
};

export const isMissing = (value: unknown): boolean => value === missing;

/** A watched component's newest key: watched ids are registered components. */
const componentKeyOf = (state: State, id: number): Component.Key => newestKeyOf(state.keys[id]) as Component.Key;

/** A group of a change set, as it's built. */
type Grouped = { from: Component.Key[] | null; to: Component.Key[] | null; added: Component.Key[]; removed: Component.Key[]; replaced: Component.Key[]; entities: Entity[] };

/** No components, shared by every group that replaces none. */
const none: readonly number[] = [];
const noResources: readonly never[] = [];
const noRows: readonly never[] = [];
const noResourceChanges: readonly ResourceChange[] = [];

/**
 * The sync point's structural changes to a changes system's components, grouped by how they changed, and of
 * `written`, the resources it watches, and of `rows`, the components written through rows that it watches.
 */
const changesOf = (state: State, runner: SyncSystemRunner, queued: readonly Queued[], written: readonly ResourceChange[], rows: readonly number[]): ChangeSet<Component.Key, Resource.Key> => {
    const { plan, archetypes, entities } = state;
    const { watches } = runner;
    const names = (archetype: Archetype | null): Component.Key[] | null =>
        archetype === null ? null : archetype.components.filter(watches).map(id => componentKeyOf(state, id));
    const groups = new Map<string, Grouped>();
    /** By `from` and `to` archetype ids: the watched components on each side, and those added and removed. */
    const pairs = new Map<number, { readonly before: Component.Key[] | null; readonly after: Component.Key[] | null; readonly added: Component.Key[]; readonly removed: Component.Key[] }>();
    const pairOf = (from: Archetype | null, to: Archetype | null) => {
        const key = ((from?.id ?? -1) + 1) * 0x200000 + (to?.id ?? -1) + 1;
        let pair = pairs.get(key);
        if (pair === undefined) {
            const before = names(from);
            const after = names(to);
            pair = { before, after, added: (after ?? []).filter(name => !(before ?? []).includes(name)), removed: (before ?? []).filter(name => !(after ?? []).includes(name)) };
            pairs.set(key, pair);
        }
        return pair;
    };
    /** The watched components an entry's adds give a value that it has before and after, in id order, removed meanwhile or not. */
    const scratch: number[] = [];
    const scan = (from: Archetype, to: Archetype, buffer: number, start: number, end: number): void => {
        const { ids } = queued[buffer].buffer;
        for (let k = start; k < end; k++) {
            const id = ids[k];
            if (from.storageById[id] !== undefined && to.storageById[id] !== undefined && watches(id) && !scratch.includes(id)) scratch.push(id);
        }
    };
    const replacedOf = (entry: number, from: Archetype | null, to: Archetype | null): readonly number[] => {
        if (entry < 0 || from === null || to === null || plan.start[entry] < 0) return none;
        scratch.length = 0;
        scan(from, to, plan.buffer[entry], plan.start[entry], plan.end[entry]);
        const more = plan.more.size === 0 ? undefined : plan.more.get(entry);
        if (more !== undefined) for (let r = 0; r < more.length; r += 3) scan(from, to, more[r], more[r + 1], more[r + 2]);
        return scratch.length === 0 ? none : scratch.slice().sort((a, b) => a - b);
    };
    /**
     * The last entry's archetypes, the components its one range of values names, none without one, and its group, null
     * for no change: consecutive entries, as one system's commands over one archetype make, usually share all three.
     */
    let lastFrom: Archetype | null | undefined;
    let lastTo: Archetype | null | undefined;
    const lastIds: number[] = [];
    let lastGroup: Grouped | null = null;
    /** Whether an entry's one range of values, or none, names the components the last one's did. */
    const sameIds = (entry: number): boolean => {
        const start = entry < 0 ? -1 : plan.start[entry];
        if (start < 0) return lastIds.length === 0;
        const { ids } = queued[plan.buffer[entry]].buffer;
        const length = plan.end[entry] - start;
        if (length !== lastIds.length) return false;
        for (let i = 0; i < length; i++) if (ids[start + i] !== lastIds[i]) return false;
        return true;
    };
    const add = (entity: number, from: Archetype | null, to: Archetype | null, entry: number): void => {
        // The resource entity's components are resources, not changes.
        if (from?.resource === true || to?.resource === true) return;
        const single = entry < 0 || plan.more.size === 0 || !plan.more.has(entry);
        if (single && from === lastFrom && to === lastTo && sameIds(entry)) {
            lastGroup?.entities.push(asEntity(entity));
            return;
        }
        const replaced = replacedOf(entry, from, to);
        const { before, after, added, removed } = pairOf(from, to);
        let group: Grouped | null = null;
        if (replaced.length > 0 || added.length > 0 || removed.length > 0) {
            const key = `${from?.id ?? -1}:${to?.id ?? -1}:${replaced.join(",")}`;
            group = groups.get(key) ?? null;
            if (group === null) groups.set(key, group = { from: before, to: after, added, removed, replaced: replaced.map(id => componentKeyOf(state, id)), entities: [] });
            group.entities.push(asEntity(entity));
        }
        lastFrom = undefined;
        if (!single) return;
        lastFrom = from;
        lastTo = to;
        lastGroup = group;
        lastIds.length = 0;
        const start = entry < 0 ? -1 : plan.start[entry];
        if (start < 0) return;
        const { ids } = queued[plan.buffer[entry]].buffer;
        for (let k = start; k < plan.end[entry]; k++) lastIds.push(ids[k]);
    };
    for (let entry = 0; entry < plan.count; entry++) {
        const from = fromOf(state, entry);
        const despawned = plan.despawned[entry] === 1;
        // Spawned and despawned within the sync point: never there before or after.
        if (from === null && despawned) continue;
        add(plan.entity[entry], from, despawned ? null : archetypes[plan.to[entry]], entry);
    }
    // Batch spawns no command touched, which have no entry.
    for (const [id, first] of state.born ?? []) {
        const archetype = archetypes[id];
        for (let row = first; row < archetype.count; row++) {
            const entity = archetype.entities[row];
            if ((plan.slots[indexOf(entity)] ?? -1) < 0) add(entity, null, archetype, -1);
        }
    }
    const live = (entity: Entity, id: number): unknown => {
        const index = locate(entities, entity);
        if (index < 0) return null;
        const storage = archetypes[entityArchetype(entities, index)].storageById[id];
        return storage === undefined ? null : readCell(storage, entityRow(entities, index));
    };
    const bornHere = (entity: Entity): boolean => {
        const index = locate(entities, entity);
        if (index < 0) return true;
        const first = state.born?.get(entityArchetype(entities, index));
        return first !== undefined && entityRow(entities, index) >= first;
    };
    const next = (entity: Entity, id: number): unknown => {
        const entry = plan.slots[indexOf(entity)] ?? -1;
        if (entry < 0 || plan.entity[entry] !== entity) return live(entity, id);
        if (plan.despawned[entry] === 1 || archetypes[plan.to[entry]].storageById[id] === undefined) return null;
        const value = commandValue(state, queued, entry, id);
        return isMissing(value) ? live(entity, id) : value;
    };
    const resources = written.length === 0 || runner.resourceWatches.length === 0 ? noResources
        : written.filter(change => runner.resourceWatches.includes(change.id)).map(({ id, previous, next }) => ({ key: newestKeyOf(state.keys[id]), previous, next }));
    const writtenRows = rows.length === 0 ? noRows : rows.filter(watches).map(id => componentKeyOf(state, id));
    return {
        groups: [...groups.values()],
        written: writtenRows,
        // Stored values match each resource's registered schema, so they have its type.
        resources: resources as ChangeSet<Component.Key, Resource.Key>["resources"],
        // Stored and commanded values match each component's registered schema, so they have its type.
        previous: <K extends Component.Key>(entity: Entity, key: K) => (bornHere(entity) ? null : live(entity, idOf(state, key))) as ReadonlyType<K> | null,
        next: <K extends Component.Key>(entity: Entity, key: K) => next(entity, idOf(state, key)) as ReadonlyType<K> | null,
    };
};

/** Whether a joined thread's sync systems have stops this sync point. */
const staged = (state: State): boolean => {
    for (let k = 0; k < state.channels.length; k++) if (state.channels[k].stops.staged.length > 0) return true;
    return false;
};

/**
 * Runs every sync system against the planned sync point, before it applies, in their order, and writes the stop lists of
 * those joined threads run. Their commands queue for the next sync point. Returns the errors they threw, for after
 * the sync point applies.
 */
export const runSyncSystems = (state: State, queued: readonly Queued[], born: Map<number, number>, tick: number): Thrown[] => {
    const errors: Thrown[] = [];
    state.born = born;
    // Taken before any sync system runs, so what sync systems write is seen at the next sync point.
    const written = state.resourcesSeen.size === 0 ? noResourceChanges : takeResourceChanges(state);
    const rows = state.rowsWatched.length === 0 ? none : takeRowsWritten(state, tick);
    try {
        for (const runner of state.syncSystems) {
            const { syncSystem, remote } = runner;
            if (syncSystem.kind === "entered") continue;
            if (remote !== null) {
                stageStops(state, runner, remote);
                continue;
            }
            runner.context.bind();
            if (syncSystem.kind === "exited") runStops(state, runner, syncSystem, errors);
            else {
                // The context is built to the sync system's declaration, so its body accepts it.
                const changes: { body(changes: ChangeSet<Component.Key, Resource.Key>, context: object): void } = syncSystem;
                guarded(state, errors, syncSystem, () => changes.body(changesOf(state, runner, queued, written, rows), runner.context.value));
            }
            if (runner.target.buffer.count > 0) {
                state.queued.push({ buffer: runner.target.buffer, guarded: true });
                runner.target.buffer = createBuffer();
            }
        }
        if (state.claimed && staged(state)) {
            const { plan } = state;
            const resource = state.resourceEntity < 0 ? -1 : indexOf(state.resourceEntity);
            const source = {
                entity: plan.entity, from: plan.from, despawned: plan.despawned, archetypes: state.archetypes, table: state.entities.table, holds: state.holds,
                resourceArchetype: resource < 0 ? -1 : entityArchetype(state.entities, resource), resourceRow: resource < 0 ? 0 : entityRow(state.entities, resource),
            };
            for (const channel of state.channels) writeStops(channel.stops, tick, source);
        }
    }
    finally {
        state.born = null;
        // Left clean after a throw too, for the next sync point.
        for (const channel of state.channels) {
            for (const stops of channel.stops.staged) stops.entries.length = 0;
            channel.stops.staged.length = 0;
        }
    }
    return errors;
};

/** An exited system on the world's thread runs for every live entity it matches, as at its release or the world's disposal. */
export const runExitedForEvery = (state: State, runner: SyncSystemRunner): Thrown[] => {
    const errors: Thrown[] = [];
    const { syncSystem: leaf } = runner;
    if (leaf.kind === "exited") runEveryMatch(state, runner, leaf, errors);
    return errors;
};

/** Runs an exited or entered system's body for every live entity it matches. */
const runEveryMatch = (state: State, runner: SyncSystemRunner, leaf: ExitedSystem | EnteredSystem, errors: Thrown[]): void => {
    // Rows and contexts are built to each sync system's declaration, so its body accepts them.
    const syncSystem: Untyped = leaf;
    runner.context.bind();
    const bind = rowBinder(state, runner.reads, [], runner.optional);
    const context = runner.context.value;
    for (const archetype of state.archetypes) {
        if (archetype.count === 0 || !matches(runner, archetype)) continue;
        state.syncSystemsRan?.add(leaf);
        const row = bind(archetype);
        for (let index = 0; index < archetype.count; index++) {
            row.index = index;
            try { syncSystem.body(row.value, context); }
            catch (error) { errors.push({ syncSystem: leaf, error }); }
        }
    }
};

/** At disposal: every exited system runs for every live entity it matches, so the handles they release are. */
export const runExitedForAll = (state: State): Thrown[] => {
    const errors: Thrown[] = [];
    // A joined thread runs its own, once it hears the world is disposed.
    for (const runner of state.syncSystems) if (runner.remote === null) errors.push(...runExitedForEvery(state, runner));
    return errors;
};

/** Whether an entry's entity starts matching an entered system: alive after the sync point, and matching then but not before, or with a required component replaced. */
const starts = (state: State, runner: SyncSystemRunner, entry: number): boolean => {
    const { plan, archetypes } = state;
    if (plan.despawned[entry] === 1 || !matches(runner, archetypes[plan.to[entry]])) return false;
    const from = fromOf(state, entry);
    if (from === null || !matches(runner, from)) return true;
    return plan.fresh.size > 0 && (plan.fresh.get(entry)?.some(id => runner.required.includes(id)) ?? false);
};

/**
 * Before a sync point applies, while its plan holds where each entity goes: lists, for each entered system, the entities
 * that start matching it, spawned or moved into a match, and alive after. One yet to run for every entity it matches
 * lists none, since it runs for all of them.
 */
export const stageEntered = (state: State, born: Map<number, number>): void => {
    const { plan, archetypes, entered } = state;
    state.born = born;
    try {
        for (const runner of entered) {
            if (runner.initial) continue;
            const { entering } = runner;
            for (let entry = 0; entry < plan.count; entry++) if (starts(state, runner, entry)) entering.push(plan.entity[entry]);
            // Batch spawns no command touched, which have no entry.
            for (const [id, first] of born) {
                const archetype = archetypes[id];
                if (!matches(runner, archetype)) continue;
                for (let row = first; row < archetype.count; row++) {
                    const entity = archetype.entities[row];
                    if ((plan.slots[indexOf(entity)] ?? -1) < 0) entering.push(entity);
                }
            }
        }
    }
    finally {
        state.born = null;
    }
};

/**
 * Once a sync point applied: each entered system, in order, runs for the entities it listed, or, at the first sync point
 * it's active at, for every entity it matches, against their rows as they are now. Their commands queue for the next
 * sync point. Returns the errors they threw.
 */
export const runEntered = (state: State): Thrown[] => {
    const errors: Thrown[] = [];
    const { entities, archetypes } = state;
    for (const runner of state.entered) {
        const { syncSystem: leaf, entering } = runner;
        if (leaf.kind !== "entered") continue;
        if (runner.indexes.uses.length > 0) refreshUses(state, runner.indexes.uses);
        if (runner.initial) {
            runner.initial = false;
            runEveryMatch(state, runner, leaf, errors);
        }
        else if (entering.length > 0) {
            // Rows and contexts are built to each sync system's declaration, so its body accepts them.
            const syncSystem: Untyped = leaf;
            runner.context.bind();
            state.syncSystemsRan?.add(leaf);
            const context = runner.context.value;
            const bind = rowBinder(state, runner.reads, [], runner.optional);
            let bound = archetypes[entityArchetype(entities, indexOf(entering[0]))];
            let row = bind(bound);
            for (let k = 0; k < entering.length; k++) {
                const index = indexOf(entering[k]);
                const archetype = archetypes[entityArchetype(entities, index)];
                if (archetype !== bound) {
                    row = bind(archetype);
                    bound = archetype;
                }
                row.index = entityRow(entities, index);
                try { syncSystem.body(row.value, context); }
                catch (error) { errors.push({ syncSystem: leaf, error }); }
            }
            entering.length = 0;
        }
        if (runner.target.buffer.count > 0) {
            state.queued.push({ buffer: runner.target.buffer, guarded: true });
            runner.target.buffer = createBuffer();
        }
    }
    return errors;
};

/** Whether an entered system has yet to run for every entity it matches, which makes a sync point due. */
export const enteredPending = (state: State): boolean => {
    for (let k = 0; k < state.entered.length; k++) if (state.entered[k].initial) return true;
    return false;
};

/** Empties every entered system's list, after a sync point that failed before they ran. */
export const clearEntered = (state: State): void => {
    for (const runner of state.entered) runner.entering.length = 0;
};
