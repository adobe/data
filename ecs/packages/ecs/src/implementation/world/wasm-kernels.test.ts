// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Component } from "../../interface/component/component.js";
import { Entity } from "../../interface/entity/entity.js";
import type { Schema } from "../../interface/schema/schema.js";
import { System } from "../../interface/system/system.js";
import { Query } from "../../interface/query/query-type.js";
import type { World } from "../../interface/world/world.js";
import { definitionOf } from "../../interface/registry/index.js";
import { kernelOf } from "./attach-kernel.js";
import { readEach, readEntity, select } from "./reads.test-helper.js";
import { createWorld } from "./create.js";
import { bindKernel } from "./kernels.js";
import { createState } from "./state.js";
import { asEntity } from "./entities.js";
import { workers } from "../../interface/resources/workers.js";
import type { F32, I32 } from "../../interface/math/index.js";

type Vec2 = readonly [number, number];
const vec2 = { type: "array", items: { type: "number", precision: 1 }, minItems: 2, maxItems: 2 } as const satisfies Schema;

const position = Symbol("wasmTest/position");
const velocity = Symbol("wasmTest/velocity");
const bounces = Symbol("wasmTest/bounces");
const flipped = Symbol("wasmTest/flipped");
const score = Symbol("wasmTest/score");
const seconds = Symbol("wasmTest/seconds");
const floor = Symbol("wasmTest/floor");
const target = Symbol("wasmTest/target");
const boost = Symbol("wasmTest/boost");

declare module "@adobe/ecs" {
    export interface Components {
        [position]: { type: Schema.Type<{ type: "array"; items: { type: "number"; precision: 1 }; minItems: 2; maxItems: 2; layout: "storage" }> };
        [velocity]: { type: Schema.Type<{ type: "array"; items: { type: "number"; precision: 1 }; minItems: 2; maxItems: 2 }> };
        [bounces]: { type: I32 };
        [flipped]: { type: boolean };
        [score]: { type: number };
        [target]: { type: Entity };
        [boost]: { type: I32 };
    }
    export interface Resources {
        [seconds]: { type: number; default: 0.016666666666666666 };
        [floor]: { type: F32; default: -2.5 };
    }
}


const seed = System.create({}, ({ commands }, input: { readonly count: number }) => {
    let previous = Entity.none;
    for (let i = 0; i < input.count; i++) {
        previous = commands.spawn([position, velocity, bounces, flipped, score, target])({ [position]: [i * 0.37, (i % 13) * 0.71], [velocity]: [Math.sin(i) * 3, Math.cos(i) * 5], [bounces]: 0, [flipped]: false, [score]: 0, [target]: previous });
    }
});

/** Despawns every seventh entity and spawns replacements, so some targets go stale and their indexes are reused. */
const cull = System.create({ components: { with: [position, bounces] } }, (row, { commands }, input: { readonly frame: number }) => {
    if ((row.entity >>> 0) % 7 !== input.frame % 7) return;
    commands.despawn(row.entity);
    commands.spawn([position, velocity, bounces, flipped, score, target])({ [position]: row[position], [velocity]: [1, 1], [bounces]: 0, [flipped]: true, [score]: 0, [target]: row.entity });
});

const halve = (value: number) => value * 0.5;

const integrate = System.create({
    kernel: true,
    components: { with: [position, velocity] },
}, (row, { resources }) => {
    const [x, y] = row[position];
    const [vx, vy] = row[velocity];
    const t = resources[seconds];
    row[velocity] = [vx * 0.999, vy - 9.8 * t];
    row[position] = [x + vx * t, y + halve(vy) * t * 2];
});

const bounce = System.create({
    kernel: true,
    components: { with: [position, velocity, bounces, flipped] },
    after: [integrate],
}, (row, { resources }) => {
    const [x, y] = row[position];
    const [vx, vy] = row[velocity];
    if (y < resources[floor] && vy < 0) {
        row[position] = [x, resources[floor] + Math.abs(y - resources[floor])];
        row[velocity] = [vx, Math.min(-vy * 0.8, 40)];
        row[bounces] = row[bounces] + 1;
        row[flipped] = !row[flipped];
    }
    else if (x % 7 > 6.5) {
        row[flipped] = row[flipped] === true ? false : true;
    }
});

const tally = System.create({
    kernel: true,
    components: { with: [bounces, flipped, position, score] },
    after: [bounce],
}, row => {
    let total = 0;
    for (let i = 0; i < 10; i++) {
        if (i === 7) break;
        if (i % 2 === 1) continue;
        total += i * row[bounces];
    }
    const [x] = row[position];
    row[score] = total + (row[flipped] ? Math.floor(x * 100) / 100 : Math.round(x) | 0) + (x > 3 && x < 9 ? 1 : 0);
});

const scale = System.create({
    kernel: true,
    components: { with: [score] },
}, (row, _context, input: { readonly factor: number }) => {
    row[score] = row[score] * input.factor;
});

/** Component-wise vector math: one f32x4 operation per row. */
const drift = System.create({
    kernel: true,
    components: { with: [velocity, position] },
    after: [tally],
}, (row, { resources }) => {
    const [x, y] = row[position];
    const [vx, vy] = row[velocity];
    const t = resources[seconds];
    row[position] = [x + vx * t, y + vy * t];
});

/** Runs only for rows whose bounces changed since it last ran. */
const react = System.create({
    kernel: true,
    components: { with: [score], changed: [bounces] },
    after: [tally],
}, row => {
    row[score] = row[score] + 1000;
});

/** A lookup per row: found targets pull, missing or stale ones cost a point. */
const chase = System.create({
    kernel: true,
    components: { with: [target, score] },
    lookup: { targets: { with: [position, flipped] } },
    after: [react, drift],
}, (row, { lookup: { targets } }) => {
    const other = targets(row[target]);
    if (other === null) {
        row[score] = row[score] - 1;
        return;
    }
    const [x, y] = other[position];
    row[score] = row[score] + (other[flipped] ? x : y);
});

/** Targets every other one of which holds a boost. */
const seedBoosted = System.create({}, ({ commands }, input: { readonly count: number }) => {
    let previous = Entity.none;
    for (let i = 0; i < input.count; i++) {
        previous = i % 2 === 0
            ? commands.spawn([position, target, score, boost])({ [position]: [i, 0], [target]: previous, [score]: 0, [boost]: i * 10 })
            : commands.spawn([position, target, score])({ [position]: [i, 0], [target]: previous, [score]: 0 });
    }
});

/** A lookup with an optional component: a target's boost where it holds one, 100 where it doesn't. */
const peek = System.create({
    kernel: true,
    components: { with: [target, score] },
    lookup: { targets: { with: [position], optional: [boost] } },
}, (row, { lookup: { targets } }) => {
    const other = targets(row[target]);
    if (other === null) return;
    const extra = other[boost];
    row[score] = other[position][0] + (extra !== undefined ? extra : 100);
});

/** A target's boost tested for truth, which a boost of 0 fails as the entity lacking one does. */
const truthy = System.create({
    kernel: true,
    components: { with: [target, score] },
    lookup: { targets: { with: [position], optional: [boost] } },
}, (row, { lookup: { targets } }) => {
    const other = targets(row[target]);
    if (other === null) return;
    const extra = other[boost];
    row[score] = (other[boost] ? 1 : 2) + (extra ? 10 : 20);
});

/** Targets every other one of which holds a velocity, all of whose leaves are 0. */
const seedMoving = System.create({}, ({ commands }, input: { readonly count: number }) => {
    let previous = Entity.none;
    for (let i = 0; i < input.count; i++) {
        previous = i % 2 === 0
            ? commands.spawn([position, target, score, velocity])({ [position]: [i, 0], [target]: previous, [score]: 0, [velocity]: [0, 0] })
            : commands.spawn([position, target, score])({ [position]: [i, 0], [target]: previous, [score]: 0 });
    }
});

/** A target's velocity tested for truth, which holding one passes whatever its leaves. */
const moving = System.create({
    kernel: true,
    components: { with: [target, score] },
    lookup: { targets: { with: [position], optional: [velocity] } },
}, (row, { lookup: { targets } }) => {
    const other = targets(row[target]);
    if (other === null) return;
    row[score] = other[velocity] ? 1 : 2;
});

/** Probes of a target's position whose targets are all sorts of numbers: the entity, and others near it or not entities. */
const seedOdd = System.create({}, ({ commands }) => {
    const found = commands.spawn([position, score])({ [position]: [7, 0], [score]: 0 });
    const index = found >>> 0;
    const odd = [found, found + 0.5, -found, -0, 0, index + 2 ** 32, index - 2 ** 32, index + 2 ** 52, 2 ** 53, 2 ** 64, 2 ** 70, -(2 ** 70), NaN, Infinity, -Infinity];
    for (const value of odd) commands.spawn([target, score])({ [target]: asEntity(value), [score]: 0 });
});

/** Each probe's target's position, or -1 where its target isn't found. */
const probe = System.create({
    kernel: true,
    components: { with: [target, score] },
    lookup: { targets: { with: [position] } },
}, (row, { lookup: { targets } }) => {
    const other = targets(row[target]);
    row[score] = other === null ? -1 : other[position][0];
});

/** A resource passed to a function the build inlines, so the function's parameter holds it. */
const along = (value: number, by: number) => value + by;
const glide = System.create({
    kernel: true,
    components: { with: [score] },
}, (row, { resources }) => {
    row[score] = along(row[score], resources[seconds]);
});

const main = System.create({ systems: [integrate, bounce, tally, drift, react, chase] });

const snapshotted = [position, velocity, bounces, flipped, score] as const;

/** Each entity's values in `snapshotted` order, as arrays, since JSON leaves out symbol keys. */
const snapshot = async (world: World): Promise<unknown[]> =>
    Promise.all((await select(world, Query.create({ with: [position] }))).map(async entity => {
        const values = await readEntity(world, entity, snapshotted);
        return snapshotted.map(key => values?.[key]);
    }));


const simulate = async (wasm: boolean, simd = false): Promise<unknown[]> => {
    const world = createWorld({ [workers]: 0 }, { wasm, simd });
    await world.run(seed, { count: 300 });
    for (let frame = 0; frame < 120; frame++) {
        await world.run(main);
        if (frame % 30 === 0) await world.run(scale, { factor: 1.5 });
        if (frame % 20 === 10) await world.run(cull, { frame });
    }
    const result = await snapshot(world);
    await world.dispose();
    return result;
};

/** Counts the runs of rows whose score changed. */
const recount = System.create({ kernel: true, components: { with: [bounces], changed: [score] } }, row => {
    row[bounces] += 1;
});
const chosen = new Set<Entity>();
const rescore = System.create({ components: { with: [score] } }, row => {
    if (chosen.has(row.entity)) row[score] += 1;
});

/** Keeps ticks of `score` without observing its changes, so kernels writing it mute their stamps. */
const scoreAdded = System.create({ components: { added: [score] } }, () => {});
const raise = System.create({ kernel: true, components: { with: [score] } }, row => {
    row[score] += 1;
});
let raised = 0;
const countRaised = System.create({ components: { changed: [score] } }, () => { raised++; });

describe("WASM kernels", () => {
    it("stamp what they write once a change filter observes a component that already kept ticks", async () => {
        for (const simd of [true, false]) {
            await using ecs = createWorld({ [workers]: 0 }, { simd });
            await ecs.run(seed, { count: 100 });
            await ecs.run(scoreAdded);
            await ecs.run(raise);
            raised = 0;
            // Observing `score` loads `raise` again with its stamps, while `score`'s columns stay where they were.
            await ecs.run(countRaised);
            await ecs.run(raise);
            await ecs.run(countRaised);
            expect(raised, `simd ${simd}`).toBe(200);
        }
    });

    it("pass exactly the rows a change filter passes, across blocks of rows and their edges", async () => {
        const rows = [0, 3, 7, 8, 15, 16, 40, 41, 42, 43, 44, 45, 46, 47, 63, 64, 98, 99];
        for (const [wasm, simd] of [[true, true], [true, false], [false, false]] as const) {
            await using ecs = createWorld({ [workers]: 0 }, { wasm, simd });
            await ecs.run(seed, { count: 100 });
            await ecs.run(recount);
            const entities = await select(ecs, Query.create({ with: [score] }));
            chosen.clear();
            for (const row of rows) chosen.add(entities[row]);
            await ecs.run(rescore);
            await ecs.run(recount);
            const ran = (await readEach(ecs, entities, bounces)).flatMap((value, row) => value === 2 ? [row] : []);
            expect(ran, `wasm ${wasm}, simd ${simd}`).toEqual(rows);
        }
    });


    it("are generated for every kernel here, with SIMD only where lanes line up", async () => {
        const wasmOf = (system: typeof integrate | typeof bounce | typeof tally | typeof scale | typeof drift | typeof chase) => {
            const definition = definitionOf(system);
            if (definition === undefined || definition.kind === "composite") throw new Error("not a leaf");
            const description = kernelOf(system);
            if (description === undefined) throw new Error("not compiled");
            return bindKernel(createState(), definition, description).generateWasm();
        };
        expect((await Promise.all([integrate, bounce, tally, scale, drift].map(wasmOf))).map(wasm => wasm?.vectorized)).toEqual([false, false, false, true, true]);
        expect(await wasmOf(chase)).not.toBeNull();
    });

    it("look up a component an entity may lack, reading it only where the entity holds it, as the JS kernels do", async () => {
        const definition = definitionOf(peek);
        const description = kernelOf(peek);
        if (definition === undefined || definition.kind === "composite" || description === undefined) throw new Error("not a compiled leaf");
        expect(await bindKernel(createState(), definition, description).generateWasm()).not.toBeNull();
        const scores: (readonly unknown[])[] = [];
        for (const wasm of [false, true]) {
            await using ecs = createWorld({ [workers]: 0 }, { wasm });
            await ecs.run(seedBoosted, { count: 6 });
            await ecs.run(peek);
            scores.push(await readEach(ecs, await select(ecs, Query.create({ with: [score] })), score));
        }
        // Entity i targets entity i - 1, which holds a boost of (i - 1) * 10 when i - 1 is even.
        expect(scores[0]).toEqual([0, 0, 101, 22, 103, 44]);
        expect(scores[1]).toEqual(scores[0]);
    });

    it("find by any number exactly the entities the JS kernels find", async () => {
        const scores: (readonly unknown[])[] = [];
        for (const wasm of [false, true]) {
            await using ecs = createWorld({ [workers]: 0 }, { wasm });
            await ecs.run(seedOdd);
            await ecs.run(probe);
            scores.push(await readEach(ecs, await select(ecs, Query.create({ with: [target] })), score));
        }
        // As `locate`: an index is ToUint32 of the number and its generation the number over 2^32, floored.
        expect(scores[0]).toEqual([7, 7, ...Array.from({ length: 13 }, () => -1)]);
        expect(scores[1]).toEqual(scores[0]);
    });

    it("test a component an entity may lack for its value's truth, as the JS kernels do", async () => {
        const definition = definitionOf(truthy);
        const description = kernelOf(truthy);
        if (definition === undefined || definition.kind === "composite" || description === undefined) throw new Error("not a compiled leaf");
        expect(await bindKernel(createState(), definition, description).generateWasm()).not.toBeNull();
        const scores: (readonly unknown[])[] = [];
        for (const wasm of [false, true]) {
            await using ecs = createWorld({ [workers]: 0 }, { wasm });
            await ecs.run(seedBoosted, { count: 6 });
            await ecs.run(truthy);
            scores.push(await readEach(ecs, await select(ecs, Query.create({ with: [score] })), score));
        }
        // Entity 1 targets entity 0, whose boost is 0.
        expect(scores[0]).toEqual([0, 22, 22, 11, 22, 11]);
        expect(scores[1]).toEqual(scores[0]);
    });

    it("test a struct component an entity may lack for its presence, as the JS kernels do", async () => {
        const definition = definitionOf(moving);
        const description = kernelOf(moving);
        if (definition === undefined || definition.kind === "composite" || description === undefined) throw new Error("not a compiled leaf");
        expect(await bindKernel(createState(), definition, description).generateWasm()).not.toBeNull();
        const scores: (readonly unknown[])[] = [];
        for (const wasm of [false, true]) {
            await using ecs = createWorld({ [workers]: 0 }, { wasm });
            await ecs.run(seedMoving, { count: 6 });
            await ecs.run(moving);
            scores.push(await readEach(ecs, await select(ecs, Query.create({ with: [score] })), score));
        }
        expect(scores[0]).toEqual([0, 1, 2, 1, 2, 1]);
        expect(scores[1]).toEqual(scores[0]);
    });

    it("read a resource passed to a function as its parameter, as the JS kernels do", async () => {
        const definition = definitionOf(glide);
        const description = kernelOf(glide);
        if (definition === undefined || definition.kind === "composite" || description === undefined) throw new Error("not a compiled leaf");
        expect(await bindKernel(createState(), definition, description).generateWasm()).not.toBeNull();
        const scores: (readonly unknown[])[] = [];
        for (const wasm of [false, true]) {
            await using ecs = createWorld({ [workers]: 0, [seconds]: 0.25 }, { wasm });
            await ecs.run(seed, { count: 3 });
            await ecs.run(glide);
            scores.push(await readEach(ecs, await select(ecs, Query.create({ with: [score] })), score));
        }
        expect(scores).toEqual([[0.25, 0.25, 0.25], [0.25, 0.25, 0.25]]);
    });

    it("give bit-identical results with SIMD and without, rounding each step of f32 arithmetic alike", async () => {
        const scalar = await simulate(true);
        expect(scalar.some(values => JSON.stringify(values).includes("true"))).toBe(true);
        expect(await simulate(true, true)).toEqual(scalar);
    });

    it("stay within storage precision of the JS kernels with SIMD", async () => {
        const javascript = await simulate(false);
        const vector = await simulate(true, true);
        expect(vector).toHaveLength(javascript.length);
        const leaves = (value: unknown): number[] => JSON.stringify(value).match(/-?[\d.]+(?:e[-+]?\d+)?/g)?.map(Number) ?? [];
        const relative = leaves(vector).map((value, i) => Math.abs(value - leaves(javascript)[i]) / Math.max(1, Math.abs(leaves(javascript)[i])));
        expect(Math.max(...relative)).toBeLessThan(1e-4);
        expect(vector).not.toEqual(javascript);
    });
});
