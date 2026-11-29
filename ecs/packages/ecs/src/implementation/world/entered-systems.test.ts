// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Entity } from "../../interface/entity/entity.js";
import { System } from "../../interface/system/system.js";
import { Query } from "../../interface/query/query-type.js";
import { workers } from "../../interface/resources/workers.js";
import { createWorld, recorderOf } from "./create.js";
import { read } from "./reads.test-helper.js";
import { outcomeOf } from "./outcomes.test-helper.js";
import type { F32 } from "../../interface/math/index.js";

const size = Symbol("enteredSystemsTest/size");
const hidden = Symbol("enteredSystemsTest/hidden");
const marked = Symbol("enteredSystemsTest/marked");
const other = Symbol("enteredSystemsTest/other");
const zone = Symbol("enteredSystemsTest/zone");
const note = Symbol("enteredSystemsTest/note");
const amount = Symbol("enteredSystemsTest/amount");
const made = Symbol("enteredSystemsTest/made");
const host = Symbol("enteredSystemsTest/host");
const held = Symbol("enteredSystemsTest/held");

declare module "@adobe/ecs" {
    export interface Components {
        [size]: { type: number };
        [hidden]: { type: true };
        [marked]: { type: true };
        [other]: { type: number };
        [zone]: { type: number; shared: true };
        [amount]: { type: F32 };
        [made]: { type: F32 };
        [host]: { type: true };
        [held]: { type: true; within: typeof host };
    }
    export interface Resources {
        [note]: { type: string; default: "" };
    }
}

const inZone = Query.create({ with: [size], where: { [zone]: 1 } });

/** One spawn per row, from a kernel, staged and committed at the sync point. */
const spawnMade = System.create({ kernel: true, components: { query: Query.create({ with: [amount] }) } }, (row, { commands }) => {
    commands.spawn([made])({ [made]: row[amount] * 2 });
});

let steps: ((commands: System.Commands) => void)[] = [];
const edit = System.create({}, ({ commands }, input: { readonly step: number }) => {
    steps[input.step]?.(commands);
});
const step = (world: ReturnType<typeof createWorld>) => (run: (commands: System.Commands) => void) => {
    steps = [...steps, run];
    return world.run(edit, { step: steps.length - 1 });
};

/** A world with an entered system over sizes that aren't hidden, recording each entity and size it runs for. */
const watched = () => {
    const world = createWorld({ [workers]: 0 });
    const seen: [Entity, number][] = [];
    const arrive = System.entered({ query: Query.create({ with: [size], not: [hidden] }) }, row => { seen.push([row.entity, row[size]]); });
    world.add(arrive);
    return { world, seen, edit: step(world) };
};

describe("entered systems", () => {
    it("run for an entity spawned into a match, against its row as the sync point leaves it", async () => {
        const { world, seen, edit } = watched();
        let spawned = Entity.none;
        await edit(commands => {
            spawned = commands.spawn([size])({ [size]: 1 });
            commands.add(spawned, size, 5);
            commands.spawn([size, hidden])({ [size]: 2 });
        });
        expect(seen).toEqual([[spawned, 5]]);
        await world.dispose();
    });

    it("run for an entity moved into a match: its not component removed, or its with component added", async () => {
        const { world, seen, edit } = watched();
        let shown = Entity.none;
        let sized = Entity.none;
        await edit(commands => {
            shown = commands.spawn([size, hidden])({ [size]: 1 });
            sized = commands.spawn([other])({ [other]: 0 });
        });
        expect(seen).toEqual([]);
        await edit(commands => {
            commands.remove(shown, hidden);
            commands.add(sized, size, 2);
        });
        expect(seen).toEqual([[shown, 1], [sized, 2]]);
        await world.dispose();
    });

    it("don't run for a matching entity whose other components change, nor for one despawned, or spawned and despawned at once", async () => {
        const { world, seen, edit } = watched();
        let entity = Entity.none;
        await edit(commands => { entity = commands.spawn([size])({ [size]: 1 }); });
        seen.length = 0;
        await edit(commands => {
            commands.add(entity, other, 3);
            commands.add(entity, marked);
            const brief = commands.spawn([size])({ [size]: 4 });
            commands.despawn(brief);
        });
        await edit(commands => { commands.despawn(entity); });
        expect(seen).toEqual([]);
        await world.dispose();
    });

    it("run, as exited systems do, for a required component removed and added again within a sync point, not for one only given a value", async () => {
        const { world, seen, edit } = watched();
        const left: number[] = [];
        world.add(System.exited({ query: Query.create({ with: [size], not: [hidden] }) }, row => { left.push(row[size]); }));
        let entity = Entity.none;
        await edit(commands => { entity = commands.spawn([size])({ [size]: 1 }); });
        await edit(commands => { commands.add(entity, size, 2); });
        expect([seen, left]).toEqual([[[entity, 1]], []]);
        await edit(commands => {
            commands.remove(entity, size);
            commands.add(entity, size, 3);
        });
        expect([seen, left]).toEqual([[[entity, 1], [entity, 3]], [2]]);
        await world.dispose();
    });

    it("run once for every entity already matching when added, at the next sync point", async () => {
        const world = createWorld({ [workers]: 0 });
        const entities: Entity[] = [];
        await step(world)(commands => {
            for (const value of [1, 2]) entities.push(commands.spawn([size])({ [size]: value }));
            commands.spawn([size, hidden])({ [size]: 3 });
        });
        const seen: number[] = [];
        world.add(System.entered({ query: Query.create({ with: [size], not: [hidden] }) }, row => { seen.push(row[size]); }));
        await step(world)(() => {});
        expect(seen.sort()).toEqual([1, 2]);
        await step(world)(commands => { entities.push(commands.spawn([size])({ [size]: 4 })); });
        expect(seen.sort()).toEqual([1, 2, 4]);
        await world.dispose();
    });

    it("issue commands that apply at the next sync point", async () => {
        const world = createWorld({ [workers]: 0 });
        const mark = System.entered({ query: Query.create({ with: [size], not: [marked] }) }, (row, { commands }) => { commands.add(row.entity, marked); });
        const runs: Entity[] = [];
        world.add(mark);
        world.add(System.entered({ query: Query.create({ with: [marked] }) }, row => { runs.push(row.entity); }));
        let entity = Entity.none;
        const steps = step(world);
        await steps(commands => { entity = commands.spawn([size])({ [size]: 1 }); });
        expect(runs).toEqual([]);
        await steps(() => {});
        expect(await read(world, entity, marked)).toBe(true);
        expect(runs).toEqual([entity]);
        await world.dispose();
    });

    it("run in the order before and after give, among each other", async () => {
        const world = createWorld({ [workers]: 0 });
        const order: string[] = [];
        const last = System.entered({ query: Query.create({ with: [size] }) }, () => { order.push("last"); });
        const first = System.entered({ query: Query.create({ with: [size] }), before: [last] }, () => { order.push("first"); });
        const middle = System.entered({ query: Query.create({ with: [size] }), after: [first], before: [last] }, () => { order.push("middle"); });
        world.add(last);
        world.add(middle);
        world.add(first);
        await step(world)(commands => { commands.spawn([size])({ [size]: 1 }); });
        expect(order).toEqual(["first", "middle", "last"]);
        await world.dispose();
    });

    it("with where, run as an entity's shared value comes to match, and exited systems as it stops matching", async () => {
        const world = createWorld({ [workers]: 0 });
        const entered: number[] = [];
        const exited: number[] = [];
        world.add(System.entered({ query: inZone }, row => { entered.push(row[size] * 10 + row[zone]); }));
        world.add(System.exited({ query: inZone }, row => { exited.push(row[size] * 10 + row[zone]); }));
        let near = Entity.none;
        let far = Entity.none;
        await step(world)(commands => {
            near = commands.spawn([size, zone], { [zone]: 1 })({ [size]: 1 });
            far = commands.spawn([size, zone], { [zone]: 2 })({ [size]: 2 });
        });
        expect([entered, exited]).toEqual([[11], []]);
        await step(world)(commands => {
            commands.add(near, zone, 2);
            commands.add(far, zone, 1);
        });
        expect([entered, exited]).toEqual([[11, 21], [11]]);
        await step(world)(commands => { commands.add(far, other, 0); });
        expect([entered, exited]).toEqual([[11, 21], [11]]);
        await world.dispose();
        expect(exited).toEqual([11, 21]);
    });

    it("write resources that changes systems see, also after an exited system wrote them at the same sync point", async () => {
        const world = createWorld({ [workers]: 0 });
        const notes: string[] = [];
        const exit = System.exited({ query: Query.create({ with: [hidden] }) }, (_, { resources }) => { resources[note] = "exited"; });
        const record = System.changes({ watch: [note], after: [exit] }, changes => { for (const change of changes.resources) notes.push(change.next); });
        world.add(exit);
        world.add(record);
        world.add(System.entered({ query: Query.create({ with: [marked] }), after: [record] }, (_, { resources }) => { resources[note] = "entered"; }));
        let leaving = Entity.none;
        await step(world)(commands => { leaving = commands.spawn([hidden])({}); });
        await step(world)(commands => {
            commands.despawn(leaving);
            commands.spawn([marked])({});
        });
        await step(world)(() => {});
        expect(notes).toEqual(["entered"]);
        await world.dispose();
    });

    for (const wasm of [false, true]) {
        it(`run for entities a ${wasm ? "WASM" : "JS"} kernel spawns`, async () => {
            const world = createWorld({ [workers]: 0 }, { wasm });
            const seen: number[] = [];
            world.add(System.entered({ query: Query.create({ with: [made] }) }, row => { seen.push(row[made]); }));
            await step(world)(commands => { for (const value of [1, 2, 3]) commands.spawn([amount])({ [amount]: value }); });
            await world.run(spawnMade);
            expect(seen.sort()).toEqual([2, 4, 6]);
            await world.dispose();
        });
    }

    it("with where, run for an archetype emptied and made again, and not for one of another value", async () => {
        const world = createWorld({ [workers]: 0 });
        const seen: number[] = [];
        world.add(System.entered({ query: inZone }, row => { seen.push(row[size]); }));
        let first = Entity.none;
        await step(world)(commands => { first = commands.spawn([size, zone], { [zone]: 1 })({ [size]: 1 }); });
        await step(world)(commands => { commands.despawn(first); });
        await step(world)(() => {});
        await step(world)(commands => {
            commands.spawn([size, zone], { [zone]: 2 })({ [size]: 2 });
            commands.spawn([size, zone], { [zone]: 1 })({ [size]: 3 });
        });
        expect(seen).toEqual([1, 3]);
        await world.dispose();
    });

    it("run as a component within a host is dropped with it, as exited systems do for what it was in", async () => {
        const world = createWorld({ [workers]: 0 });
        const entered: Entity[] = [];
        const exited: Entity[] = [];
        world.add(System.entered({ query: Query.create({ with: [size], not: [held] }) }, row => { entered.push(row.entity); }));
        world.add(System.exited({ query: Query.create({ with: [held] }) }, row => { exited.push(row.entity); }));
        let entity = Entity.none;
        await step(world)(commands => { entity = commands.spawn([size, host, held])({ [size]: 1 }); });
        expect([entered, exited]).toEqual([[], []]);
        await step(world)(commands => { commands.remove(entity, host); });
        expect([entered, exited]).toEqual([[entity], [entity]]);
        await world.dispose();
    });

    it("look up other entities as the sync point left them", async () => {
        const world = createWorld({ [workers]: 0 });
        let other = Entity.none;
        await step(world)(commands => { other = commands.spawn([marked])({}); });
        const found: (number | null)[] = [];
        world.add(System.entered({ query: Query.create({ with: [hidden] }), lookup: { sized: { query: Query.create({ with: [size] }) } } }, (_, { lookup }) => {
            found.push(lookup.sized(other)?.[size] ?? null);
        }));
        await step(world)(commands => {
            commands.add(other, size, 7);
            commands.spawn([hidden])({});
        });
        expect(found).toEqual([7]);
        await world.dispose();
    });

    it("report a body that throws, and still run the others", async () => {
        const world = createWorld({ [workers]: 0 });
        recorderOf(world);
        const seen: number[] = [];
        const throwing = System.entered({ query: Query.create({ with: [size] }) }, () => { throw new Error("entered system failed"); });
        world.add(throwing);
        world.add(System.entered({ query: Query.create({ with: [size] }), after: [throwing] }, row => { seen.push(row[size]); }));
        const { outcome } = await outcomeOf(world, step(world)(commands => { commands.spawn([size])({ [size]: 1 }); }));
        expect(outcome.failures.map(({ kind, name, message }) => ({ kind, name, message }))).toEqual([{ kind: "sync system", name: "throwing", message: "entered system failed" }]);
        expect(seen).toEqual([1]);
        await world.dispose();
    });

    it("don't run, removed before the sync point they'd first run at", async () => {
        const world = createWorld({ [workers]: 0 });
        await step(world)(commands => { commands.spawn([size])({ [size]: 1 }); });
        const seen: number[] = [];
        const arrive = System.entered({ query: Query.create({ with: [size] }) }, row => { seen.push(row[size]); });
        world.add(arrive);
        world.remove(arrive);
        await step(world)(commands => { commands.spawn([size])({ [size]: 2 }); });
        expect(seen).toEqual([]);
        await world.dispose();
    });

    it("with where, run when added only for entities whose shared value matches", async () => {
        const world = createWorld({ [workers]: 0 });
        await step(world)(commands => {
            commands.spawn([size, zone], { [zone]: 1 })({ [size]: 1 });
            commands.spawn([size, zone], { [zone]: 2 })({ [size]: 2 });
            commands.spawn([size])({ [size]: 3 });
        });
        const seen: number[] = [];
        world.add(System.entered({ query: inZone }, row => { seen.push(row[size]); }));
        await step(world)(() => {});
        expect(seen).toEqual([1]);
        await world.dispose();
    });
});
