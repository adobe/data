// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { createBuffer, addCommand, pushCommand, pushComponent, removeCommand, type CommandBuffer } from "./buffer.js";
import { readCell } from "./cells.js";
import { createCommands } from "./commands.js";
import { asEntity, entityArchetype, entityRow, indexOf, locate as locateHere } from "./entities.js";
import { recordCount, structureWord, tableOffsetWord } from "./layout-directory.js";
import { applying, cellOf, createMirror, nameComponent, rebuild, receive, replay, stage, waitStructure, type Mirror } from "./mirror.js";
import { createMoveLog, logSyncWord, ownTag, slotValue, type MoveLog } from "./move-log.js";
import { claimThreads } from "./remote.js";
import { createState, defaultOf, idOf, startTicking, type State } from "./state.js";
import { applySync, prepareSync, synchronize } from "./synchronize.js";
import { createThreadDirectory } from "./thread-directory.js";
import { createThreadSystems } from "./thread-systems.js";
import {
    completionCapacityWord, completionOffsetWord, payloadCapacityWord, payloadCount, payloadInput, payloadOffsetWord, payloadSequence, payloadSync, ringBaseWord,
    ringCapacityWord, taskBlockWords, taskDoneWord, taskPostedWord,
} from "./thread-tasks.js";

// The move log on one thread: a world whose objects of thread "moveLogTest" a mirror fills, against an inline world given
// the same commands, compared after every sync point by each entity's id.

const uid = Symbol("moveLogTest/uid");
const amount = Symbol("moveLogTest/amount");
const flag = Symbol("moveLogTest/flag");
const label = Symbol("moveLogTest/label");
const note = Symbol("moveLogTest/note");
const own = Symbol("moveLogTest/own");
declare module "@adobe/ecs" {
    export interface Threads {
        moveLogTest: true;
    }
    export interface Components {
        [uid]: { type: number };
        [amount]: { type: number };
        [flag]: { type: true };
        [label]: { type: Label; thread: "moveLogTest" };
        [note]: { type: Note | null; thread: "moveLogTest" };
        [own]: { type: string };
    }
}
/** A value that isn't data. */
type Note = { readonly text: string; readonly read: () => string };
/** The label's start, which a command on another thread than its own gives it by this value. */
const none = { text: "none" } as const;
/** A label, which starts as `none`, the value commands on other threads give it by identity. */
type Label = { readonly text: string } | null;
const Label = { default: none };

const remoteKeys = [label, note] as const;

/** A deterministic generator, so a failure replays. */
const random = (seed: number) => {
    let state = seed >>> 0;
    return (): number => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 0x100000000;
    };
};

/** Values the world's thread delivered, posted as messages are, which `arrive` hands the mirror. */
type Delivery = { readonly sync: number; readonly first: number; readonly values: readonly unknown[] };

/**
 * A world whose "moveLogTest" objects a mirror on this thread fills, its log holding at least `minimum` entries; the
 * values it delivers wait in `deliveries` until `arrive`.
 */
const threaded = (minimum: number) => {
    const state = createState(true);
    let mirror: Mirror | null = null;
    const deliveries: Delivery[] = [];
    const log: MoveLog = createMoveLog(state.memory, 1, state.starts, component => {
        const key = state.keys[component];
        if (mirror !== null && typeof key === "symbol") nameComponent(mirror, component, key, defaultOf);
    }, (sync, first, values) => { deliveries.push({ sync, first, values: structuredClone(values) }); }, () => Promise.resolve({ error: "no thread" }), minimum);
    const made = createMirror(state.memory.memory, log.block, 1);
    mirror = made;
    for (const key of [uid, amount, flag, own, ...remoteKeys]) idOf(state, key);
    claimThreads(state, log, ["moveLogTest"]);
    const arrive = (): void => {
        for (const { sync, first, values } of deliveries.splice(0)) receive(made, sync, first, values);
    };
    return { state, mirror: made, log, deliveries, arrive };
};

const inline = (): State => {
    const state = createState(true);
    for (const key of [uid, amount, flag, own, ...remoteKeys]) idOf(state, key);
    // As the threaded world keeps them for the thread's objects.
    startTicking(state, remoteKeys.map(key => idOf(state, key)));
    return state;
};

/** Brings the mirror up to the last sync point, rebuilding when its log lapped it. */
const follow = (mirror: Mirror): void => {
    const replayed = replay(mirror);
    if (replayed === "lapped") expect(rebuild(mirror)).toBe("rebuilt");
    else expect(replayed).toBe("current");
};

/** Every live entity of a world with its archetype and row. */
const liveRows = (state: State): { readonly entity: number; readonly archetype: number; readonly row: number }[] =>
    state.archetypes.flatMap(archetype => archetype.resource ? [] : Array.from({ length: archetype.count }, (_, row) => ({ entity: archetype.entities[row], archetype: archetype.id, row })));

/** The id an entity's row holds. */
const idAt = (state: State, archetype: number, row: number): unknown => {
    const storage = state.archetypes[archetype].storageById[idOf(state, uid)];
    return storage === undefined ? undefined : readCell(storage, row);
};

/** The inline world's objects and ticks against the mirror's, by entity id, and the threaded world's rows against the inline's. */
const compare = (reference: State, world: State, mirror: Mirror): number => {
    let compared = 0;
    for (const { entity, archetype, row } of liveRows(reference)) {
        const index = locateHere(world.entities, entity);
        expect(index).toBeGreaterThanOrEqual(0);
        expect([entityArchetype(world.entities, index), entityRow(world.entities, index)]).toEqual([archetype, row]);
        const storages = reference.archetypes[archetype];
        expect(idAt(world, archetype, row)).toBe(idAt(reference, archetype, row));
        for (const key of remoteKeys) {
            const id = idOf(reference, key);
            const storage = storages.storageById[id];
            const cell = cellOf(mirror, archetype, row, id);
            if (storage === undefined) {
                expect(cell).toBeNull();
                continue;
            }
            expect(cell).toEqual({ value: readCell(storage, row), added: storage.added[row], changed: storage.changed[row] });
            // The world holds only tags of the thread's objects.
            expect(world.archetypes[archetype].storageById[id]?.values.length).toBe(0);
            compared++;
        }
    }
    return compared;
};

/** World commands for both worlds, issued the same way, through the commands systems get. */
const worldCommands = (state: State) => {
    const target = { buffer: createBuffer() };
    return { commands: createCommands(state, target), target };
};

/**
 * Random spawns, despawns, adds and removes, single and list forms, from the world's thread, which give the thread's
 * labels, data, values of their own, delivered, and its notes only their start or null; then the thread's own values for its objects, staged by the mirror, and world
 * commands after those, all applied as one sync point in both worlds.
 */
const property = (seed: number, minimum: number, steps: number): { readonly compared: number; readonly rebuilds: number } => {
    const next = random(seed);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)];
    const { state: world, mirror, deliveries, arrive } = threaded(minimum);
    const reference = inline();
    let nextUid = 1;
    let compared = 0;
    let dead: number[] = [];
    follow(mirror);
    for (let step = 0; step < steps; step++) {
        const before = { here: worldCommands(world), there: worldCommands(reference) };
        const after = { here: worldCommands(world), there: worldCommands(reference) };
        const thread: { here: CommandBuffer; there: CommandBuffer } = { here: createBuffer(), there: createBuffer() };
        const live = liveRows(reference).map(({ entity }) => entity);
        // Now and then one that's dead, whose commands drop.
        const someone = () => asEntity(live.length === 0 || (dead.length > 0 && next() < 0.1) ? pick(dead.length > 0 ? dead : [0]) : pick(live));
        const both = (issue: (commands: ReturnType<typeof createCommands>) => void, phase: typeof before): void => {
            issue(phase.here.commands);
            issue(phase.there.commands);
        };
        const sync = world.tick + 1;
        const operations = 1 + Math.floor(next() * 12);
        for (let o = 0; o < operations; o++) {
            const phase = next() < 0.7 ? before : after;
            const choice = next();
            const id = nextUid;
            if (choice < 0.2) {
                nextUid++;
                const form = Math.floor(next() * 4);
                const value = next() < 0.5 ? undefined : null;
                const given = next() < 0.5 ? value : { text: `w${step}.${o}` };
                both(commands => {
                    if (form === 0) commands.spawn([uid, label])({ [uid]: id, [label]: given });
                    else if (form === 1) commands.spawn([uid, amount, label, note])({ [uid]: id, [amount]: 1, [note]: value });
                    else if (form === 2) commands.spawn([uid, flag])({ [uid]: id });
                    else commands.spawn([uid, note, own])({ [uid]: id, [own]: "o" });
                }, phase);
            }
            else if (choice < 0.3) {
                const entity = someone();
                both(commands => commands.despawn(entity), phase);
            }
            else if (choice < 0.55) {
                const entity = someone();
                const form = Math.floor(next() * 4);
                const given = next() < 0.5 ? none : { text: `a${step}.${o}` };
                both(commands => {
                    if (form === 0) commands.add(entity, label, given);
                    else if (form === 1) commands.add(entity, note, null);
                    else if (form === 2) commands.add(entity, [amount, label], { [amount]: 2 });
                    else commands.add(entity, [flag, note, label], { [label]: null });
                }, phase);
            }
            else if (choice < 0.75) {
                const entity = someone();
                const form = Math.floor(next() * 3);
                both(commands => {
                    if (form === 0) commands.remove(entity, label);
                    else if (form === 1) commands.remove(entity, [note, amount]);
                    else commands.remove(entity, [flag, label, note]);
                }, phase);
            }
            else {
                // The thread's own value for its object, staged there under a slot the world's command names.
                const entity = someone();
                const key = pick(remoteKeys);
                const text = `v${step}.${o}`;
                const value = key === label ? { text } : { text, read: () => text };
                const component = idOf(world, key);
                pushCommand(thread.here, addCommand, entity);
                pushComponent(thread.here, component, slotValue(stage(mirror, entity, component, value, sync)));
                pushCommand(thread.there, addCommand, entity);
                pushComponent(thread.there, idOf(reference, key), value);
                if (next() < 0.2) {
                    // And taken away again in the same sync point, by the thread itself.
                    pushCommand(thread.here, removeCommand, entity);
                    pushComponent(thread.here, component, undefined);
                    pushCommand(thread.there, removeCommand, entity);
                    pushComponent(thread.there, idOf(reference, key), undefined);
                }
            }
        }
        for (const [state, buffers] of [[world, [before.here.target.buffer, thread.here, after.here.target.buffer]], [reference, [before.there.target.buffer, thread.there, after.there.target.buffer]]] as const) {
            for (const buffer of buffers) state.queued.push({ buffer, guarded: true });
            synchronize(state);
        }
        dead = [...dead, ...live.filter(entity => locateHere(reference.entities, entity) < 0)].slice(-20);
        // Now and then the values delivered arrive after the thread tried to replay: it holds before their sync.
        if (deliveries.length > 0 && next() < 0.3) {
            const replayed = replay(mirror);
            if (replayed !== "lapped") expect(replayed).toBe("held");
        }
        arrive();
        follow(mirror);
        compared += compare(reference, world, mirror);
        // Every staged slot and delivered value is settled once its sync point applied.
        expect(mirror.staged.slice(mirror.head).filter(entry => entry.live)).toEqual([]);
        expect(mirror.delivered.size).toBe(0);
    }
    return { compared, rebuilds: mirror.rebuilds };
};

/**
 * A thread's systems over a mirror the log lapped, so its next task rebuilds it: `post` posts a task of no systems,
 * which runs once the mirror is current, its input by message when `input`; `refreshes` counts its tries.
 */
const lapped = () => {
    const { state, mirror, log } = threaded(4);
    const { commands, target } = worldCommands(state);
    const queue = (): void => { state.queued.push({ buffer: target.buffer, guarded: true }); };
    const entity = commands.spawn([uid, label])({ [uid]: 1 });
    queue();
    synchronize(state);
    follow(mirror);
    const { memory } = state;
    const control = new Int32Array(memory.memory.buffer, memory.allocate(taskBlockWords * 4), taskBlockWords);
    const payload = memory.allocate(256);
    Atomics.store(control, payloadOffsetWord, payload);
    Atomics.store(control, payloadCapacityWord, 256);
    Atomics.store(control, completionOffsetWord, memory.allocate(256));
    Atomics.store(control, completionCapacityWord, 256);
    Atomics.store(control, ringBaseWord, memory.allocate(1 << 16));
    Atomics.store(control, ringCapacityWord, 1 << 16);
    const directory = createThreadDirectory(memory.memory, mirror);
    let refreshed = 0;
    const counted = { ...directory, refresh: () => { refreshed++; return directory.refresh(); } };
    const systems = createThreadSystems({
        memory: memory.memory, mirror, directory: counted, control, claims: new Set(["moveLogTest"]),
        worldWaits: true, post: () => {}, keyNumber: () => 0, numbered: () => 0,
    });
    // More entries than the log holds.
    for (let k = 0; k < 8; k++) commands.add(entity, amount, k);
    queue();
    synchronize(state);
    const post = (input: boolean): void => {
        const words = new Float64Array(memory.memory.buffer, payload, 32);
        words[payloadSequence] = 1;
        words[payloadSync] = Atomics.load(log.header, logSyncWord) >>> 0;
        words[payloadCount] = 0;
        words[payloadInput] = input ? 1 : 0;
        Atomics.store(control, taskPostedWord, 1);
    };
    return { state, mirror, entity, commands, queue, systems, post, done: () => Atomics.load(control, taskDoneWord) === 1, refreshes: () => refreshed };
};

describe("the move log", () => {
    it("gives a joined thread's columns the inline world's values and ticks after every sync point, replaying its log", () => {
        for (const seed of [1, 2, 3, 4]) {
            const { compared, rebuilds } = property(seed, 4096, 150);
            expect(compared).toBeGreaterThan(100);
            // Only the first, at the claim.
            expect(rebuilds).toBe(1);
        }
    });
    it("rebuilds to the same values and ticks once the log drops entries a thread didn't replay", () => {
        for (const seed of [5, 6, 7, 8]) {
            const { compared, rebuilds } = property(seed, 4, 150);
            expect(compared).toBeGreaterThan(100);
            expect(rebuilds).toBeGreaterThan(10);
        }
    });
    it("keeps by entity a value the thread's systems wrote, which its row's tag marks, across a rebuild and a move", () => {
        const { state, mirror } = threaded(4);
        follow(mirror);
        const { commands, target } = worldCommands(state);
        const entity = commands.spawn([uid, label])({ [uid]: 1 });
        const other = commands.spawn([uid, label])({ [uid]: 2 });
        state.queued.push({ buffer: target.buffer, guarded: true });
        synchronize(state);
        follow(mirror);
        // A system on the thread writes the entity's label: its value there, its tag the thread's own.
        const id = idOf(state, label);
        const index = indexOf(entity);
        const archetype = state.archetypes[entityArchetype(state.entities, index)];
        const row = entityRow(state.entities, index);
        const column = mirror.archetypes[archetype.id]?.byComponent[id];
        if (column === undefined) throw new Error("The mirror holds no labels.");
        column.values[row] = { text: "written" };
        const storage = archetype.storageById[id];
        if (storage === undefined) throw new Error("The world holds no labels.");
        storage.tags[row] = ownTag;
        // More entries than the log holds, and a move: the thread rebuilds, keeping the value by entity.
        const rebuilds = mirror.rebuilds;
        commands.add(entity, flag);
        for (let k = 0; k < 4; k++) commands.add(other, amount, k);
        commands.despawn(other);
        state.queued.push({ buffer: target.buffer, guarded: true });
        synchronize(state);
        follow(mirror);
        expect(mirror.rebuilds).toBe(rebuilds + 1);
        const moved = indexOf(entity);
        expect(cellOf(mirror, entityArchetype(state.entities, moved), entityRow(state.entities, moved), id)?.value).toEqual({ text: "written" });
    });
    it("drops a staged slot whose command names an entity the sync point despawned, without a value", () => {
        const { state, mirror } = threaded(4096);
        follow(mirror);
        const { commands, target } = worldCommands(state);
        const entity = commands.spawn([uid, label])({ [uid]: 1 });
        synchronize(state);
        commands.despawn(entity);
        const buffer = createBuffer();
        pushCommand(buffer, addCommand, entity);
        pushComponent(buffer, idOf(state, label), slotValue(stage(mirror, entity, idOf(state, label), { text: "dropped" }, state.tick + 1)));
        state.queued.push({ buffer: target.buffer, guarded: true }, { buffer, guarded: true });
        synchronize(state);
        follow(mirror);
        expect(mirror.staged).toEqual([]);
    });
    it("shows the thread a sync point applying through the structure epoch, waiting without blocking until it's applied", async () => {
        const { state, mirror } = threaded(4096);
        const { commands, target } = worldCommands(state);
        const entity = commands.spawn([uid, label])({ [uid]: 1 });
        state.queued.push({ buffer: target.buffer, guarded: true });
        synchronize(state);
        expect(applying(mirror)).toBe(false);
        commands.add(entity, amount, 3);
        state.queued.push({ buffer: target.buffer, guarded: true });
        expect(prepareSync(state)).toBe(true);
        expect(new Int32Array(state.memory.memory.buffer)[structureWord] & 1).toBe(1);
        expect(applying(mirror)).toBe(true);
        let waited = false;
        const waiting = waitStructure(mirror).then(() => { waited = true; });
        await new Promise(resolve => setTimeout(resolve, 5));
        expect(waited).toBe(false);
        applySync(state);
        await waiting;
        expect(applying(mirror)).toBe(false);
    });
    it("keeps the counts of archetypes holding the thread's objects in the layout directory", () => {
        const { state } = threaded(4096);
        const { commands, target } = worldCommands(state);
        for (let k = 0; k < 5; k++) commands.spawn([uid, label])({ [uid]: k });
        state.queued.push({ buffer: target.buffer, guarded: true });
        synchronize(state);
        const archetype = state.archetypes.find(candidate => candidate.count === 5);
        if (archetype === undefined) throw new Error("No archetype holds the spawns.");
        const words = new Uint32Array(state.memory.memory.buffer);
        const record = words[words[tableOffsetWord] / 4 + archetype.id] / 4;
        expect(words[record + recordCount]).toBe(5);
        commands.despawn(asEntity(archetype.entities[0]));
        state.queued.push({ buffer: target.buffer, guarded: true });
        synchronize(state);
        expect(words[record + recordCount]).toBe(4);
    });
    it("runs a thread's task once its rebuild failed for a sync point applied during it, with no wake after", async () => {
        const { state, mirror, entity, commands, queue, systems, post, done } = lapped();
        // A sync point applies while the thread rebuilds, after it read the structure epoch, and none follows it.
        const through = mirror.runStops;
        let applied = false;
        mirror.runStops = (sync, old) => {
            if (!applied) {
                applied = true;
                commands.add(entity, amount, 9);
                queue();
                synchronize(state);
            }
            return through === null || through(sync, old);
        };
        post(false);
        expect(systems.process()).toBe(false);
        expect(applied).toBe(true);
        await new Promise(resolve => setTimeout(resolve, 5));
        expect(done()).toBe(true);
    });
    it("runs a thread's task once the sync point its rebuild found applying is applied", async () => {
        const { state, mirror, entity, commands, queue, systems, post, done, refreshes } = lapped();
        commands.add(entity, amount, 9);
        queue();
        expect(prepareSync(state)).toBe(true);
        expect(rebuild(mirror)).toBe("moved");
        post(false);
        expect(systems.process()).toBe(false);
        const tried = refreshes();
        await new Promise(resolve => setTimeout(resolve, 5));
        expect(done()).toBe(false);
        // It waits on the structure epoch, trying nothing until the sync point is applied.
        expect(refreshes()).toBe(tried);
        applySync(state);
        await new Promise(resolve => setTimeout(resolve, 5));
        expect(done()).toBe(true);
    });
    it("keeps a thread's event loop while its task waits for its input, after a rebuild outside a task found a sync point applying", async () => {
        const { state, mirror, entity, commands, queue, systems, post, done, refreshes } = lapped();
        commands.add(entity, amount, 9);
        queue();
        expect(prepareSync(state)).toBe(true);
        // Its sync systems replay, and the rebuild finds the sync point applying.
        mirror.stagedTransfers = 1;
        systems.runStops();
        applySync(state);
        // A task whose input is posted after it: nothing runs it until the input arrives.
        post(true);
        expect(systems.process()).toBe(false);
        const before = refreshes();
        for (let k = 0; k < 200; k++) await Promise.resolve();
        const tries = refreshes() - before;
        systems.input(1, { given: true });
        expect(done()).toBe(true);
        // None while the thread's event loop goes on, so the input's message can arrive.
        expect(tries).toBe(0);
    });
});
