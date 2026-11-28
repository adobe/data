// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Entity } from "../../interface/entity/entity.js";
import { Query } from "../../interface/query/query-type.js";
import { workers } from "../../interface/resources/workers.js";
import { System } from "../../interface/system/system.js";
import { createWorld, join, type CreatedWorld } from "./create.js";

const size = Symbol("lookupWhereTest/size");
const zone = Symbol("lookupWhereTest/zone");
const target = Symbol("lookupWhereTest/target");
const note = Symbol("lookupWhereTest/note");

declare module "@adobe/ecs" {
    export interface Threads {
        lookupWhereTest: true;
    }
    export interface Components {
        [size]: { type: number };
        [zone]: { type: number; shared: true };
        [target]: { type: Entity };
        [note]: { type: { readonly text: string } | null; thread: "lookupWhereTest"; default: null };
    }
}

const inZone = Query.create({ with: [size], where: { [zone]: 1 } });

/** What each probe found of its target: its size, or null; whether a lookup reading nothing found it; whether one with changed did. */
let seen: (readonly [number | null, boolean, boolean])[] = [];
const probe = System.create({
    components: { query: Query.create({ with: [target] }) },
    lookup: { sized: { query: inZone }, present: { query: inZone }, watched: { query: inZone, changed: [size] } },
}, (row, { lookup }) => {
    const found = lookup.sized(row[target]);
    const watched = lookup.watched(row[target]);
    seen.push([found === null ? null : found[size], lookup.present(row[target]) !== null, watched !== null && watched.changed !== undefined]);
});

/** On the thread "lookupWhereTest", which a joined thread fills, as it reads the probe's note there. */
const threadProbe = System.create({
    components: { query: Query.create({ with: [target, note] }) },
    lookup: { sized: { query: inZone }, present: { query: inZone }, watched: { query: inZone, changed: [size] } },
}, (row, { lookup }) => {
    void row[note];
    const found = lookup.sized(row[target]);
    const watched = lookup.watched(row[target]);
    seen.push([found === null ? null : found[size], lookup.present(row[target]) !== null, watched !== null && watched.changed !== undefined]);
});

let steps: ((commands: System.Commands) => void)[] = [];
const edit = System.create({}, ({ commands }, input: { readonly step: number }) => {
    steps[input.step]?.(commands);
});
const step = (world: CreatedWorld, run: (commands: System.Commands) => void) => {
    steps = [...steps, run];
    return world.run(edit, { step: steps.length - 1 });
};

/** Runs `probes` as the target's zone changes, and as the archetype of zone 1 is reclaimed and reused for zone 3. */
const scenario = async (world: CreatedWorld, probes: System) => {
    seen = [];
    let subject = Entity.none;
    await step(world, commands => {
        subject = commands.spawn([size, zone], { [zone]: 1 })({ [size]: 5 });
        commands.spawn([target, note])({ [target]: subject, [note]: { text: "probe" } });
    });
    await world.run(probes);
    await step(world, commands => { commands.add(subject, zone, 2); });
    await world.run(probes);
    // Emptied, the archetype of zone 1 is reclaimed after some sync points, and reused for the values wanted next.
    for (let k = 0; k < 12; k++) await step(world, () => {});
    let reused = Entity.none;
    await step(world, commands => { reused = commands.spawn([size, zone], { [zone]: 3 })({ [size]: 7 }); });
    await step(world, commands => { commands.add(subject, zone, 3); });
    await world.run(probes);
    await step(world, commands => {
        commands.add(subject, zone, 1);
        commands.despawn(reused);
    });
    await world.run(probes);
    return seen;
};

const expected = [[5, true, true], [null, false, false], [null, false, false], [5, true, true]];

describe("lookups by entity whose query has a where", () => {
    it("find only entities whose archetype holds its values, on the world's thread", async () => {
        const world = createWorld({ [workers]: 0 });
        expect(await scenario(world, probe)).toEqual(expected);
        await world.dispose();
    });
    it("find the same on a joined thread", async () => {
        const world: CreatedWorld = createWorld({ [workers]: 0 });
        const channel = new MessageChannel();
        const shared = world.share(channel.port1);
        const remote = await join(channel.port2, { threads: ["lookupWhereTest"] });
        await shared;
        expect(await scenario(world, threadProbe)).toEqual(expected);
        await remote.dispose();
        await world.dispose();
    });
    it("find the same in exited systems", async () => {
        const world = createWorld({ [workers]: 0 });
        const found: (number | null)[] = [];
        world.add(System.exited({ query: Query.create({ with: [target] }), lookup: { sized: { query: inZone } } }, (row, { lookup }) => {
            found.push(lookup.sized(row[target])?.[size] ?? null);
        }));
        let near = Entity.none;
        let far = Entity.none;
        await step(world, commands => {
            near = commands.spawn([size, zone], { [zone]: 1 })({ [size]: 1 });
            far = commands.spawn([size, zone], { [zone]: 2 })({ [size]: 2 });
            commands.spawn([target])({ [target]: near });
            commands.spawn([target])({ [target]: far });
        });
        await world.dispose();
        expect(found.sort()).toEqual([1, null]);
    });
});
