// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it, vi } from "vitest";
import { Entity } from "../../interface/entity/entity.js";
import { workers } from "../../interface/resources/workers.js";
import { System } from "../../interface/system/system.js";
import { Query } from "../../interface/query/query-type.js";
import type { World } from "../../interface/world/world.js";
import { createWorld, join, type CreatedWorld } from "./create.js";
import { Observe } from "../../observe/index.js";
import { catchOutOfBand } from "./outcomes.test-helper.js";

// The observer factories of `src/observe` on a joined thread's world, with the world and the thread on this one,
// joined through a MessageChannel. Each case waits for the value it expects, so it holds whenever values come.

const point = Symbol("observeJoinedTest/point");
const label = Symbol("observeJoinedTest/label");
const marked = Symbol("observeJoinedTest/marked");
const total = Symbol("observeJoinedTest/total");
const names = Symbol("observeJoinedTest/names");
const place = Symbol("observeJoinedTest/place");
const caption = Symbol("observeJoinedTest/caption");
const widget = Symbol("observeJoinedTest/widget");
const kept = Symbol("observeJoinedTest/kept");
declare module "@adobe/ecs" {
    export interface Threads {
        observeJoinedTest: true;
    }
    export interface Components {
        [point]: { type: readonly [number, number] };
        [label]: { type: string };
        [marked]: { type: true };
        [place]: { type: number };
        [caption]: { type: Caption; thread: "observeJoinedTest" };
        [widget]: { type: { readonly draw: () => string } | null; thread: "observeJoinedTest" };
        [kept]: { type: string };
    }
    export interface Resources {
        [total]: { type: number };
        [names]: { type: readonly string[]; default: [] };
    }
}
/** The caption's start, which a command here gives it by this value. */
const none = { text: "none" } as const;
/** A caption, which starts as `none`, the value commands on other threads give it by identity. */
type Caption = { readonly text: string } | null;
const Caption = { default: none };

const add = System.create({}, ({ resources }, input: { readonly amount: number }) => {
    resources[total] = resources[total] * 10 + input.amount;
});
const spawn = System.create({}, ({ commands }, input: { readonly x: number }) => {
    commands.spawn([point, label, marked])({ [point]: [input.x, -input.x], [label]: `p${input.x}` });
});
const spawnPlaced = System.create({}, ({ commands }, input: { readonly x: number }) => {
    commands.spawn([place, caption, widget, kept])({ [place]: input.x, [widget]: null, [kept]: `k${input.x}` });
});
const nullCaptions = System.create({ components: { query: Query.create({ with: [caption, place] }) } }, (row, { commands }) => { commands.add(row.entity, caption, null); });
const restartCaptions = System.create({ components: { query: Query.create({ with: [caption, place] }) } }, (row, { commands }) => { commands.add(row.entity, caption, none); });
const dropCaptions = System.create({ components: { query: Query.create({ with: [caption] }) } }, (row, { commands }) => { commands.remove(row.entity, caption); });

/** A world shared with a thread joined through a channel claiming `threads`, and the joined world, once it joined. */
const joined = async (threads: readonly "observeJoinedTest"[] = []): Promise<{ readonly world: CreatedWorld; readonly remote: World }> => {
    const world = createWorld({ [workers]: 0 });
    const channel = new MessageChannel();
    const shared = world.share(channel.port1);
    const remote = await join(channel.port2, { threads });
    await shared;
    return { world, remote };
};

/** The next value an observer gives that `accept` takes. */
const until = <T>(observe: (notify: (value: T) => void) => () => void, accept: (value: T) => boolean): Promise<T> => new Promise(resolve => {
    let stop: (() => void) | null = null;
    let done = false;
    stop = observe(value => {
        if (done || !accept(value)) return;
        done = true;
        queueMicrotask(() => stop?.());
        resolve(value);
    });
    if (done) stop();
});

/** Errors thrown out of band while `run` runs, as uncaught errors would be, caught instead. */
const catching = async (run: () => Promise<void>): Promise<unknown[]> => {
    const caught: unknown[] = [];
    const original = globalThis.queueMicrotask;
    vi.spyOn(globalThis, "queueMicrotask").mockImplementation(callback => original(() => {
        try {
            callback();
        }
        catch (error) {
            caught.push(error);
        }
    }));
    try {
        await run();
    }
    finally {
        vi.restoreAllMocks();
    }
    return caught;
};

/** The entity a run of `spawnPlaced` spawned. */
const spawnOne = async (world: World, x: number): Promise<Entity> => {
    await world.run(spawnPlaced, { x });
    const [entity] = await until(Observe.select(world, Query.create({ with: [place], where: { [place]: x } })), entities => entities.length === 1);
    return entity;
};

describe("observer factories on a joined thread", () => {
    it("read the strings the world's thread writes, which live in shared memory", async () => {
        const { world, remote } = await joined();
        await world.run(spawn, { x: 3 });
        const [entity] = await until(Observe.select(remote, Query.create({ with: [point], where: { [point]: [3, -3] } })), entities => entities.length === 1);
        expect(await until(Observe.entity(remote, entity, Query.create({ with: [label] })), value => value !== null)).toEqual({ [label]: "p3" });
        await remote.dispose();
        await world.dispose();
    });
    it("give values of resources, entities, select and count, then each newer one", async () => {
        const { world, remote } = await joined();
        const first: unknown[] = [];
        const stop = Observe.resource(remote, total)(value => first.push(value));
        // Never during the subscribing call: the thread holds nothing yet.
        expect(first).toEqual([]);
        expect(await until(Observe.resource(remote, total), value => value === 0)).toBe(0);
        stop();
        await world.run(add, { amount: 7 });
        expect(await until(Observe.resource(remote, total), value => value === 7)).toBe(7);
        await remote.run(spawn, { x: 1 });
        await remote.run(spawn, { x: 2 });
        const selected = await until(Observe.select(remote, Query.create({ with: [point] }), { order: { [point]: false } }), entities => entities.length === 2);
        expect(await until(Observe.count(remote, Query.create({ with: [point], where: { [point]: [2, -2] } })), count => count === 1)).toBe(1);
        const listed = await until(Observe.entity(remote, selected[0], Query.create({ with: [point] }), { optional: [marked] }), value => value !== null);
        expect(listed).toEqual({ [point]: [2, -2], [marked]: true });
        await remote.dispose();
        await world.dispose();
    });

    it("stop notifying once stopped", async () => {
        const { world, remote } = await joined();
        const seen: number[] = [];
        const stop = Observe.resource(remote, total)(value => seen.push(value));
        await until(Observe.resource(remote, total), value => value === 0);
        stop();
        await world.run(add, { amount: 1 });
        await until(Observe.resource(remote, total), value => value === 1);
        expect(seen).toEqual([0]);
        await remote.dispose();
        await world.dispose();
    });

    it("give one that fell behind the newest value", async () => {
        const { world, remote } = await joined();
        const seen: number[] = [];
        Observe.resource(remote, total)(value => seen.push(value));
        await until(Observe.resource(remote, total), value => value === 0);
        for (let k = 1; k <= 5; k++) await world.run(add, { amount: k });
        await until(Observe.resource(remote, total), value => value === 12345);
        await new Promise(resolve => setTimeout(resolve, 10));
        expect(seen.at(-1)).toBe(12345);
        expect(seen.length).toBeLessThanOrEqual(6);
        await remote.dispose();
        await world.dispose();
    });

    it("throw for one that reads objects of the world's thread, or looks up by its keys of strings", async () => {
        const { world, remote } = await joined();
        const ignore = (): void => {};
        // The factories make nothing until subscribed, so they throw when subscribed.
        const made = <T>(make: () => (notify: (value: T) => void) => () => void) => () => make()(ignore);
        expect(made(() => Observe.resource(remote, names))).toThrow('reads "observeJoinedTest/names", an object, which lives on another thread');
        expect(made(() => Observe.select(remote, Query.create({ with: [label], where: { [label]: "a" } })))).toThrow(/"observeJoinedTest\/label"[^.]*a string, which the world's thread keeps keys of/);
        // What threw holds nothing: observers it could make still work.
        expect(await until(Observe.resource(remote, total), value => value === 0)).toBe(0);
        await remote.dispose();
        await world.dispose();
    });

    it("read the objects of the threads the thread fills, at their starts or null as the world's commands give them", async () => {
        const { world, remote } = await joined(["observeJoinedTest"]);
        const entity = await spawnOne(world, 1);
        const listed = Observe.entity(remote, entity, Query.create({ with: [place, caption] }), { optional: [widget] });
        expect(await until(listed, value => value !== null)).toEqual({ [place]: 1, [caption]: none, [widget]: null });
        await world.run(nullCaptions);
        expect(await until(listed, value => value?.[caption] === null)).toEqual({ [place]: 1, [caption]: null, [widget]: null });
        await world.run(restartCaptions);
        expect(await until(listed, value => value?.[caption]?.text === "none")).toEqual({ [place]: 1, [caption]: none, [widget]: null });
        await world.run(dropCaptions);
        expect(await until(listed, value => value === null)).toBeNull();
        expect(await until(Observe.entity(remote, entity, Query.create({ with: [place] }), { optional: [caption] }), value => value !== null)).toEqual({ [place]: 1 });
        await remote.dispose();
        await world.dispose();
    });

    it("fail on the world's thread for one that reads objects a joined thread fills", async () => {
        const { world, remote } = await joined(["observeJoinedTest"]);
        const entity = await spawnOne(world, 3);
        const values: unknown[] = [];
        const observe = (): void => {
            Observe.entity(world, entity, Query.create({ with: [caption] }))(value => values.push(value));
            Observe.select(world, Query.create({ with: [place, caption], where: { [caption]: none } }))(() => {});
        };
        using outOfBand = catchOutOfBand();
        const caught = await catching(async () => {
            observe();
            for (let k = 4; k < 6; k++) await world.run(spawnPlaced, { x: k });
            await new Promise(resolve => setTimeout(resolve, 10));
        });
        // The observers' systems, added, fail to register, which the world reports out of band; the selection's scan,
        // run, rejects, which the factories rethrow.
        expect([...outOfBand.messages(), ...caught.map(String)]).toEqual([
            expect.stringMatching(/^System "Observe\.entity\(observeJoinedTest\/caption\)" failed: .*runs on thread "observeJoinedTest", which a joined thread fills, and has no id/),
            expect.stringMatching(/^System "Observe\.select\(observeJoinedTest\/place, observeJoinedTest\/caption\)" failed: .*runs on thread "observeJoinedTest", which a joined thread fills, and has no id/),
            expect.stringMatching(/^Error: System "Observe\.select\(observeJoinedTest\/place, observeJoinedTest\/caption\).*runs on thread "observeJoinedTest", which a joined thread fills, and has no id/),
        ]);
        expect(values).toEqual([]);
        await remote.dispose();
        await world.dispose();
    });
});
