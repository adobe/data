// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Component } from "../../interface/component/component.js";
import { describe, expect, it } from "vitest";
import { Entity } from "../../interface/entity/entity.js";
import type { Schema } from "../../interface/schema/schema.js";
import type { Commands } from "../../interface/system/commands.js";
import { System } from "../../interface/system/system.js";
import { Query } from "../../interface/query/query-type.js";
import type { World } from "../../interface/world/world.js";
import { workers } from "../../interface/resources/workers.js";
import { Observe } from "../../observe/index.js";
import { count, read, readEntity, select } from "./reads.test-helper.js";
import { createWorld } from "./create.js";
import { runReported } from "./outcomes.test-helper.js";
import { recordDeclaration } from "../../interface/registry/ids.test-helper.js";
import type { F32 } from "../../interface/math/index.js";

type Vec3 = readonly [number, number, number];
const vec3 = { type: "array", items: { type: "number", precision: 1 }, minItems: 3, maxItems: 3 } as const satisfies Schema;
const position = Symbol("commandsTest/position");
const score = Symbol("commandsTest/score");
const health = Symbol("commandsTest/health");
const label = Symbol("commandsTest/label");
const tag = Symbol("commandsTest/tag");
const other = Symbol("commandsTest/other");
// Never declared, so never registered.
const unregistered = Symbol("commandsTest/unregistered");
const level = Symbol("commandsTest/level");
const bit0 = Symbol("commandsTest/bit0");
const bit1 = Symbol("commandsTest/bit1");
const bit2 = Symbol("commandsTest/bit2");
const bit3 = Symbol("commandsTest/bit3");
const bits = [bit0, bit1, bit2, bit3] as const;
declare module "@adobe/ecs" {
    export interface Components {
        [position]: { type: Schema.Type<{ type: "array"; items: { type: "number"; precision: 1 }; minItems: 3; maxItems: 3 }> };
        [score]: { type: F32 };
        [health]: { type: number };
        [label]: { type: string | null };
        [tag]: { type: true };
        [other]: { type: true };
        [bit0]: { type: true };
        [bit1]: { type: true };
        [bit2]: { type: true };
        [bit3]: { type: true };
    }
    export interface Resources {
        [level]: { type: number };
    }
}

const unit = [position, score, tag] as const;
const made = [score, tag] as const;
const marks = [other, label] as const;

/** Every component of these tests an entity has, or `null` if it is dead. */
const components = (world: World, entity: Entity) =>
    Observe.toPromise(Observe.entity(world, entity, Query.create({}), { optional: [position, score, health, label, tag, other, bit0, bit1, bit2, bit3] }));

/** Spawns and adds with literal values, which the plugin passes positionally, from one site over several lists. */
const literals: Entity[] = [];
const spawnLiterals = System.create({}, ({ commands }) => {
    for (let i = 0; i < 6; i++) literals.push(commands.spawn(i % 3 === 0 ? defaulted : i % 3 === 1 ? made : [score, label])({ [score]: i }));
});
const addLiterals = System.create({ components: { with: [score], not: [health] } }, (row, { commands }) => {
    commands.add(row.entity, [health, label], { [label]: "x", [health]: 5 });
});

const spawnFrom = System.create({ kernel: true, components: { with: [score], not: [tag, other] } }, (row, { commands }) => {
    commands.spawn(made)({ [score]: row[score] + 10 });
});
const mark = System.create({ kernel: true, components: { with: [tag], not: [other] } }, (row, { commands }) => {
    commands.add(row.entity, marks, {});
});
const unmark = System.create({ kernel: true, components: { with: [other] } }, (row, { commands }) => {
    commands.remove(row.entity, marks);
});
const defaulted = [score, label, tag] as const;

/** A world, and a function running `body` once in a system with the world's commands, rejecting with what it threw. */
const withCommands = () => {
    const world = createWorld({ [workers]: 0 });
    let body: (commands: Commands) => void = () => {};
    const issue = System.create({}, ({ commands }) => body(commands));
    const run = async (next: (commands: Commands) => void): Promise<void> => {
        body = next;
        const [failure] = (await runReported(world, issue)).failures;
        if (failure !== undefined) throw new Error(failure.message);
    };
    return { world, run };
};

describe("spawn", () => {
    it("gives each spawn the constants of its spawner, however spawns of the same components with others interleave", async () => {
        const { world, run } = withCommands();
        const spawned: [Entity, readonly number[], number][] = [];
        await run(commands => {
            const low = commands.spawn([position, score], { [position]: [1, 1, 1], [score]: 1 });
            const high = commands.spawn([position, score], { [position]: [2, 2, 2] });
            const plain = commands.spawn([position, score]);
            const order = ["low", "low", "high", "low", "plain", "plain", "low", "high", "high", "low"];
            order.forEach((which, i) => {
                if (which === "low") spawned.push([low(), [1, 1, 1], 1]);
                else if (which === "high") spawned.push([high({ [score]: 10 + i }), [2, 2, 2], 10 + i]);
                else spawned.push([plain({ [position]: [3, 3, i], [score]: 20 + i }), [3, 3, i], 20 + i]);
            });
        });
        await run(commands => { spawned.push([commands.spawn([position, score], { [position]: [4, 4, 4], [score]: 4 })(), [4, 4, 4], 4]); });
        for (const [entity, at, value] of spawned) expect(await components(world, entity)).toEqual({ [position]: at, [score]: value });
        await world.dispose();
    });
    it("spawns exactly the components listed, through lists declared as const, made at runtime and inline", async () => {
        const { world, run } = withCommands();
        const plain: readonly Component.Key[] = [score, tag];
        const spawned: Entity[] = [];
        await run(commands => {
            spawned.push(commands.spawn(unit)({ [position]: [1, 2, 3], [score]: 4 }));
            spawned.push(commands.spawn(plain)({ [score]: 5 }));
            spawned.push(commands.spawn([position, score])({ [position]: [6, 6, 6], [score]: 6 }));
        });
        expect(await components(world, spawned[0])).toEqual({ [position]: [1, 2, 3], [score]: 4, [tag]: true });
        expect(await components(world, spawned[1])).toEqual({ [score]: 5, [tag]: true });
        expect(await components(world, spawned[2])).toEqual({ [position]: [6, 6, 6], [score]: 6 });
        await world.dispose();
    });
    it("spawns a list made at runtime as it is at each spawn, though it changed since the last", async () => {
        const { world, run } = withCommands();
        const changing: Component.Key[] = [score];
        const spawned: Entity[] = [];
        await run(commands => { spawned.push(commands.spawn(changing)({ [score]: 1 })); });
        changing.push(tag);
        await run(commands => { spawned.push(commands.spawn(changing)({ [score]: 2 })); });
        expect(await components(world, spawned[0])).toEqual({ [score]: 1 });
        expect(await components(world, spawned[1])).toEqual({ [score]: 2, [tag]: true });
        await world.dispose();
    });
    it("gives lists made at runtime on every call one index per set of components, however many are made", async () => {
        const { world, run } = withCommands();
        const count = (): number => {
            const value: unknown = Reflect.get(globalThis, Symbol.for("@adobe/ecs/archetypes@1"));
            return typeof value === "number" ? value : 0;
        };
        // Fifteen subsets of four bits, more than are kept as recent, each list made afresh at every spawn.
        const spawnAll = (commands: Commands): void => {
            for (let subset = 1; subset < 16; subset++) commands.spawn(bits.filter((_, bit) => (subset & (1 << bit)) !== 0))({});
        };
        await run(spawnAll);
        const before = count();
        for (let round = 0; round < 20; round++) await run(spawnAll);
        expect(count() - before).toBe(0);
        await world.dispose();
    });
    it("fails only the systems using a key whose declaration failed, each time, never another key's", async () => {
        const { world, run } = withCommands();
        await run(() => {});
        // As a module imported after the world exists records it.
        const broken = Symbol("commandsTest/broken");
        recordDeclaration(broken, "component", { type: { type: "number" }, reduce: "+" });
        await run(commands => { commands.spawn([bit0])({}); });
        for (let round = 0; round < 2; round++) {
            // Undeclared to the types, so spawned as an untyped caller would.
            await expect(run(commands => { Reflect.apply(Reflect.apply(commands.spawn, commands, [[broken]]), undefined, [{}]); })).rejects.toThrow("only a resource is reduced");
        }
        await world.dispose();
    });
    it("spawns a list made at runtime in each world that uses it", async () => {
        const first = withCommands();
        const second = withCommands();
        const shared: readonly Component.Key[] = [score, tag];
        const spawned: Entity[] = [];
        for (let round = 0; round < 2; round++) {
            await first.run(commands => { spawned.push(commands.spawn(shared)({ [score]: 1 })); });
            await second.run(commands => { spawned.push(commands.spawn(shared)({ [score]: 2 })); });
        }
        expect(await components(first.world, spawned[2])).toEqual({ [score]: 1, [tag]: true });
        expect(await components(second.world, spawned[3])).toEqual({ [score]: 2, [tag]: true });
        await first.world.dispose();
        await second.world.dispose();
    });
    it("starts a tag or a component whose type allows null, left out or given undefined, at true or null, never leaving it out", async () => {
        const { world, run } = withCommands();
        const spawned: Entity[] = [];
        await run(commands => {
            spawned.push(commands.spawn(defaulted)({ [score]: 1 }));
            spawned.push(commands.spawn(defaulted)({ [score]: 2, [label]: undefined, [tag]: undefined }));
            spawned.push(commands.spawn(defaulted)({ [score]: 3, [label]: "a", [tag]: true }));
        });
        expect(await Promise.all(spawned.map(entity => components(world, entity)))).toEqual([
            { [score]: 1, [label]: null, [tag]: true },
            { [score]: 2, [label]: null, [tag]: true },
            { [score]: 3, [label]: "a", [tag]: true },
        ]);
        await world.dispose();
    });
    it("reads only the listed components' values", async () => {
        const { world, run } = withCommands();
        let spawned = Entity.none;
        await run(commands => {
            spawned = Reflect.apply(commands.spawn([score]), undefined, [{ [score]: 1, [position]: [1, 1, 1], [tag]: true, "commandsTest/score": 2 }]);
        });
        expect(await components(world, spawned)).toEqual({ [score]: 1 });
        await world.dispose();
    });
    it("gives the same spawner for a world and set of components, from any system, for a new list or another order", async () => {
        const { world, run } = withCommands();
        const spawners: unknown[] = [];
        await run(commands => {
            spawners.push(commands.spawn(unit), commands.spawn(unit), commands.spawn([position, score, tag]), commands.spawn([score, tag, position]));
        });
        await run(commands => { spawners.push(commands.spawn(unit)); });
        expect(spawners[1]).toBe(spawners[0]);
        expect(spawners[2]).toBe(spawners[0]);
        expect(spawners[4]).toBe(spawners[0]);
        // A list in another order names the same components.
        expect(spawners[3]).toBe(spawners[0]);
        const another = withCommands();
        await another.run(commands => { spawners.push(commands.spawn(unit)); });
        expect(spawners[5]).not.toBe(spawners[0]);
        await Promise.all([world.dispose(), another.world.dispose()]);
    });
    it("spawns into more archetypes than spawns cache, each with its values", async () => {
        const { world, run } = withCommands();
        const lists = Array.from({ length: 16 }, (_, set): (typeof score | (typeof bits)[number])[] => [score, ...bits.filter((_, bit) => (set & (1 << bit)) !== 0)]);
        const archetypes = lists.map(list => [...list] as const);
        const spawned: Entity[] = [];
        await run(commands => {
            for (let i = 0; i < 64; i++) spawned.push(commands.spawn(i % 2 === 0 ? archetypes[i % 16] : [...lists[i % 16]])({ [score]: i }));
        });
        for (let i = 0; i < 64; i++) {
            expect(Object.getOwnPropertySymbols(await components(world, spawned[i])).length).toBe(1 + bits.filter((_, bit) => ((i % 16) & (1 << bit)) !== 0).length);
            expect(await read(world, spawned[i], score)).toBe(i);
        }
        await world.dispose();
    });
    it("throws at first use for a key that isn't a registered component a command may add, or one listed twice", async () => {
        const { world, run } = withCommands();
        const tried = (list: readonly unknown[]) => run(commands => { Reflect.apply(commands.spawn, commands, [list]); });
        await expect(tried([score, unregistered])).rejects.toThrow(`"commandsTest/unregistered" has no registered schema`);
        await expect(tried([level])).rejects.toThrow(`"commandsTest/level" is a resource, not a component`);
        await expect(tried([score, score])).rejects.toThrow(`lists "commandsTest/score" twice`);
        await expect(tried(["commandsTest/score"])).rejects.toThrow("a component's key is a symbol");
        // Nothing spawned.
        expect(await count(world, Query.create({}))).toBe(0);
        await world.dispose();
    });
});

describe("literal values in a system's body", () => {
    it("spawn and add through one site over several lists, starting what they leave out", async () => {
        const world = createWorld({ [workers]: 0 });
        literals.length = 0;
        await world.run(spawnLiterals);
        expect(await Promise.all(literals.map(entity => components(world, entity)))).toEqual([0, 1, 2, 3, 4, 5].map(i =>
            i % 3 === 0 ? { [score]: i, [label]: null, [tag]: true } : i % 3 === 1 ? { [score]: i, [tag]: true } : { [score]: i, [label]: null }));
        await world.run(addLiterals);
        expect(await Promise.all(literals.map(entity => readEntity(world, entity, [score, health, label])))).toEqual([0, 1, 2, 3, 4, 5].map(i => ({ [score]: i, [health]: 5, [label]: "x" })));
        await world.dispose();
    });
});

/** Three adds of one component to each row, by systems ordered first to third, the second adding twice. */
const first = System.create({ kernel: true, components: { with: [position] } }, (row, { commands }) => {
    commands.add(row.entity, score, 1);
});
const second = System.create({ components: { with: [position] }, after: [first] }, (row, { commands }) => {
    commands.add(row.entity, score, 2);
    commands.add(row.entity, score, 3);
});
const third = System.create({ kernel: true, components: { with: [position] }, after: [second] }, (row, { commands }) => {
    commands.add(row.entity, score, 4);
});

describe("add and remove", () => {
    it("add one component with its value, a tag without one, or a list with its values and defaults", async () => {
        const { world, run } = withCommands();
        let entity = Entity.none;
        await run(commands => { entity = commands.spawn([position])({ [position]: [0, 0, 0] }); });
        await run(commands => {
            commands.add(entity, score, 2);
            commands.add(entity, tag);
            commands.add(entity, [health, label, other], { [health]: 100 });
        });
        expect(await components(world, entity)).toEqual({ [position]: [0, 0, 0], [score]: 2, [tag]: true, [health]: 100, [label]: null, [other]: true });
        await run(commands => { commands.add(entity, [score, health], { [score]: 3, [health]: 4 }); });
        expect(await readEntity(world, entity, [score, health])).toEqual({ [score]: 3, [health]: 4 });
        await world.dispose();
    });
    it("apply in the order issued: of systems in schedule order, and in each by row, so a later add of a component wins", async () => {
        const { world, run } = withCommands();
        let entity = Entity.none;
        await run(commands => { entity = commands.spawn([position, score])({ [position]: [0, 0, 0], [score]: 0 }); });
        await world.run(System.create([third, first, second]));
        expect(await read(world, entity, score)).toBe(4);
        await world.run(System.create([second, first]));
        expect(await read(world, entity, score)).toBe(3);
        await world.dispose();
    });
    it("remove one component or a list", async () => {
        const { world, run } = withCommands();
        let entity = Entity.none;
        await run(commands => { entity = commands.spawn([position, score, tag, other, health])({ [position]: [0, 0, 0], [score]: 1, [health]: 100 }); });
        await run(commands => { commands.remove(entity, tag); });
        expect(await components(world, entity)).toEqual({ [position]: [0, 0, 0], [score]: 1, [other]: true, [health]: 100 });
        await run(commands => { commands.remove(entity, [other, health]); });
        expect(await components(world, entity)).toEqual({ [position]: [0, 0, 0], [score]: 1 });
        await world.dispose();
    });
    it("throw at first use for a key that isn't a component a command may add", async () => {
        const { world, run } = withCommands();
        let entity = Entity.none;
        await run(commands => { entity = commands.spawn([score])({ [score]: 1 }); });
        await expect(run(commands => { Reflect.apply(commands.add, commands, [entity, [score, unregistered], {}]); })).rejects.toThrow("has no registered schema");
        await expect(run(commands => { Reflect.apply(commands.remove, commands, [entity, [level]]); })).rejects.toThrow("is a resource, not a component");
        // A kernel's command names a list declared in another module as if it were one component.
        await expect(run(commands => { Reflect.apply(commands.remove, commands, [entity, [[score]]]); })).rejects.toThrow("A command names a list of components where one component's symbol goes.");
        expect(await components(world, entity)).toEqual({ [score]: 1 });
        await world.dispose();
    });
    it("move rows from several source archetypes in one sync point, keeping values, and stamping only what changed", async () => {
        const { world, run } = withCommands();
        const spawned: Entity[] = [];
        await run(commands => {
            for (let i = 0; i < 40; i++) spawned.push(commands.spawn(i % 2 === 0 ? [position, score] : [position, score, other])({ [position]: [i, i, i], [score]: i }));
        });
        const added: Entity[] = [];
        const changed: Entity[] = [];
        const watchAdded = System.create({ components: { with: [score], added: [tag] } }, row => { added.push(row.entity); });
        const watchChanged = System.create({ components: { with: [score], changed: [position] } }, row => { changed.push(row.entity); });
        const watch = System.create({ systems: [watchAdded, watchChanged] });
        await world.run(watch);
        added.length = changed.length = 0;
        await run(commands => {
            for (let i = 0; i < 40; i++) {
                if (i % 4 < 2) commands.add(spawned[i], tag);
                if (i % 4 === 3) commands.add(spawned[i], position, [-i, -i, -i]);
                if (i % 5 === 0) commands.remove(spawned[i], [score]);
            }
        });
        await world.run(watch);
        const expected = spawned.filter((_, i) => i % 4 < 2 && i % 5 !== 0);
        expect([...added].sort((a, b) => a - b)).toEqual(expected);
        expect([...changed].sort((a, b) => a - b)).toEqual(spawned.filter((_, i) => i % 4 === 3 && i % 5 !== 0));
        for (let i = 0; i < 40; i++) {
            expect(await read(world, spawned[i], position)).toEqual(i % 4 === 3 ? [-i, -i, -i] : [i, i, i]);
            expect(await read(world, spawned[i], score)).toBe(i % 5 === 0 ? null : i);
            expect(await read(world, spawned[i], tag)).toBe(i % 4 < 2 ? true : null);
        }
        expect(await select(world, Query.create({ with: [tag, other] }))).toEqual(expect.arrayContaining(spawned.filter((_, i) => i % 4 === 1)));
        await world.dispose();
    });
});

describe("spawners where code can't be generated", () => {
    it("loop over the values", async () => {
        const generate = globalThis.Function;
        // A content security policy without 'unsafe-eval' makes `new Function` throw.
        globalThis.Function = new Proxy(generate, { construct: () => { throw new EvalError("blocked"); } });
        try {
            const { world, run } = withCommands();
            const spawned: Entity[] = [];
            await run(commands => {
                for (let i = 0; i < 3; i++) spawned.push(commands.spawn([position, score, label, bit3])({ [position]: [i, i, i], [score]: i }));
                const values = { [score]: 9, [label]: "a" };
                spawned.push(commands.spawn([score, label])(values));
            });
            // A spawn with literal values in a system's body, which the plugin passes positionally.
            const literal = System.create({}, ({ commands }) => {
                spawned.push(commands.spawn([score, bit2, label])({ [label]: "b", [score]: 8 }));
            });
            await world.run(literal);
            expect(await Promise.all(spawned.map(entity => components(world, entity)))).toEqual([
                ...[0, 1, 2].map(i => ({ [position]: [i, i, i], [score]: i, [label]: null, [bit3]: true })),
                { [score]: 9, [label]: "a" },
                { [score]: 8, [label]: "b", [bit2]: true },
            ]);
            await world.dispose();
        }
        finally {
            globalThis.Function = generate;
        }
    });
});

describe("kernels", () => {
    it("spawn, add and remove through lists declared as const", async () => {
        const { world, run } = withCommands();
        await run(commands => { for (let i = 0; i < 3; i++) commands.spawn([score])({ [score]: i }); });
        await world.run(spawnFrom);
        const spawned = await select(world, Query.create({ with: [score, tag] }));
        expect(await Promise.all(spawned.map(entity => components(world, entity)))).toEqual([10, 11, 12].map(value => ({ [score]: value, [tag]: true })));
        await world.run(mark);
        expect(await Promise.all(spawned.map(entity => components(world, entity)))).toEqual([10, 11, 12].map(value => ({ [score]: value, [tag]: true, [other]: true, [label]: null })));
        await world.run(unmark);
        expect(await count(world, Query.create({ with: [other] }))).toBe(0);
        expect(await count(world, Query.create({ with: [tag, score] }))).toBe(3);
        await world.dispose();
    });
});
