// © 2026 Adobe. MIT License. See /LICENSE for details.
import { workers } from "../interface/resources/workers.js";
import { System } from "../interface/system/system.js";
import { Query } from "../interface/query/query-type.js";
import { createWorld } from "../implementation/index.js";
import type { Benchmark } from "./benchmark.js";
import { runReported } from "../implementation/world/outcomes.test-helper.js";
import type { Vec3 } from "../interface/math/index.js";

// Entities starting to match an entered system at a sync point: spawned into a match, or shown by removing the component
// its query excludes. The entered system runs on the world's thread once the sync point applied, reading a vec3 of
// each, as acquiring a GPU buffer or a DOM node for what an entity names would.

const place = Symbol("entered/place");
const hidden = Symbol("entered/hidden");
declare module "@adobe/ecs" {
    export interface Components {
        [place]: { type: Vec3 };
        [hidden]: { type: true };
    }
}

/** Entities each timed sync point makes start matching. */
export const enteredEntities = 10_000;

const counted = { count: 0 };
const acquire = System.entered({ query: Query.create({ with: [place], not: [hidden] }) }, row => {
    if (row[place][0] >= 0) counted.count++;
});

const spawn = System.create({}, ({ commands }) => {
    for (let k = 0; k < enteredEntities; k++) commands.spawn([place])({ [place]: [k, 0, 0] });
});
const spawnHidden = System.create({}, ({ commands }) => {
    for (let k = 0; k < enteredEntities; k++) commands.spawn([place, hidden])({ [place]: [k, 0, 0] });
});
const show = System.create({ kernel: false, components: { query: Query.create({ with: [place, hidden] }) } }, (row, { commands }) => {
    commands.remove(row.entity, hidden);
});
const despawn = System.create({ kernel: false, components: { query: Query.create({ with: [place] }) } }, (row, { commands }) => {
    commands.despawn(row.entity);
});

/**
 * The fastest of `rounds` sync points making `enteredEntities` entities start matching, timed from the run issuing them
 * to its sync point applied and the entered system run; `prepare` runs before each, and every entity is despawned after.
 */
const enter = async (entering: typeof spawn, prepare: typeof spawn | null, rounds = 30): Promise<number> => {
    const world = createWorld({ [workers]: 0 });
    world.add(acquire);
    let best = Infinity;
    try {
        for (let round = 0; round < rounds; round++) {
            if (prepare !== null) await world.run(prepare);
            counted.count = 0;
            const start = performance.now();
            const report = await runReported(world, entering);
            const time = performance.now() - start;
            if (report.failures.length > 0) throw new Error(`enter: ${report.failures[0].message}`);
            if (counted.count !== enteredEntities) throw new Error(`enter: the entered system ran ${counted.count} times, not ${enteredEntities}`);
            if (round > 1) best = Math.min(best, time);
            await world.run(despawn);
        }
    }
    finally {
        await world.dispose();
    }
    return best;
};

export const enteredBenchmarks: readonly Benchmark[] = [
    {
        name: "spawn entered 10K",
        operation: "A sync point spawning 10K entities into an entered system's query, which runs for each once it applied, reading a vec3: acquiring GPU buffers or DOM nodes for what entities name.",
        per: "spawns",
        n: enteredEntities,
        typical: [1, 10_000],
        best: { bytes: 48, basis: "Each spawn writes its 8-byte location and entity and its 12-byte vec3, and the entered system lists its 8-byte entity and reads its location and vec3 back." },
        run: () => enter(spawn, null),
    },
    {
        name: "show entered 10K",
        operation: "A sync point removing the component an entered system's query excludes from 10K entities, moving them into a match, for each of which it runs once it applied, reading a vec3: an entity shown, acquiring what it names.",
        per: "moves",
        n: enteredEntities,
        typical: [1, 10_000],
        best: { bytes: 56, basis: "Each move reads and writes its 12-byte vec3 and updates its 8-byte location, and the entered system lists its 8-byte entity and reads its location and vec3 back." },
        run: () => enter(show, spawnHidden),
    },
];
