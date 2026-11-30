// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Entity } from "../../interface/entity/entity.js";
import type { Commands } from "../../interface/system/commands.js";
import { System } from "../../interface/system/system.js";
import { Query } from "../../interface/query/query-type.js";
import type { World } from "../../interface/world/world.js";
import { workers } from "../../interface/resources/workers.js";
import { Observe } from "../../observe/index.js";
import { createWorld, tickOf } from "./create.js";
import { runReported } from "./outcomes.test-helper.js";
import { count, read, readResource } from "./reads.test-helper.js";

const mark = Symbol("despawnWhereTest/mark");
const kept = Symbol("despawnWhereTest/kept");
const value = Symbol("despawnWhereTest/value");
const extra = Symbol("despawnWhereTest/extra");
const host = Symbol("despawnWhereTest/host");
const slot = Symbol("despawnWhereTest/slot");
const parent = Symbol("despawnWhereTest/parent");
const tracked = Symbol("despawnWhereTest/tracked");
const watched = Symbol("despawnWhereTest/watched");
const trigger = Symbol("despawnWhereTest/trigger");
const level = Symbol("despawnWhereTest/level");
const journal = Symbol("despawnWhereTest/journal");
const chunk = Symbol("despawnWhereTest/chunk");
const stats = Symbol("despawnWhereTest/stats");
const pair = Symbol("despawnWhereTest/pair");
const name = Symbol("despawnWhereTest/name");
const tags = Symbol("despawnWhereTest/tags");
const scores = Symbol("despawnWhereTest/scores");
const region = Symbol("despawnWhereTest/region");
const path = Symbol("despawnWhereTest/path");
// Never declared, so never registered.
const unregistered = Symbol("despawnWhereTest/unregistered");

declare module "@adobe/ecs" {
    export interface Components {
        [mark]: { type: true };
        [kept]: { type: true };
        [value]: { type: number };
        [extra]: { type: true };
        [host]: { type: true };
        [slot]: { type: number; within: typeof host };
        [parent]: { type: Entity; reference: "owner" };
        [tracked]: { type: number };
        [watched]: { type: number };
        [trigger]: { type: true };
        [chunk]: { type: number; shared: true };
        [stats]: { type: { readonly hp: number; readonly alive: boolean } };
        [pair]: { type: readonly [number, number] };
        [name]: { type: string };
        [tags]: { type: ReadonlySet<number> };
        [scores]: { type: { readonly best: ReadonlyMap<string, number> } };
        [region]: { type: { readonly x: number } | { readonly x: number; readonly y: number }; shared: true };
        [path]: { type: readonly number[] };
    }
    export interface Resources {
        [level]: { type: number };
        [journal]: { type: readonly string[]; default: [] };
    }
}

const seen: number[] = [];
const release = System.exited({ query: Query.create({ with: [tracked] }) }, row => { seen.push(row[tracked]); });

const record = System.changes({ watch: [watched, mark] }, (changes, { resources }) => {
    const lines = changes.groups.map(group => `${group.entities.map(entity => changes.previous(entity, watched)).join(",")}: +${group.added.length} -${group.removed.length}`);
    resources[journal] = [...resources[journal], ...lines];
});

/** A world, and a function running `body` once in a system with the world's commands, rejecting with what it threw. */
const withCommands = () => {
    const world = createWorld({ [workers]: 0 });
    world.add(System.create([release, record]));
    let body: (commands: Commands) => void = () => {};
    const issue = System.create({}, ({ commands }) => body(commands));
    const run = async (next: (commands: Commands) => void): Promise<void> => {
        body = next;
        const [failure] = (await runReported(world, issue)).failures;
        if (failure !== undefined) throw new Error(failure.message);
    };
    return { world, run };
};

const alive = async (world: World, entity: Entity): Promise<boolean> =>
    (await Observe.toPromise(Observe.entity(world, entity, Query.create({}), { optional: [mark] }))) !== null;

const aliveEach = (world: World, entities: readonly Entity[]): Promise<boolean[]> => Promise.all(entities.map(entity => alive(world, entity)));

describe("despawnWhere", () => {
    it("despawns every entity with each `with` component and no `not` one, across archetypes", async () => {
        const { world, run } = withCommands();
        const spawned: Entity[] = [];
        await run(commands => {
            for (let i = 0; i < 3; i++) {
                spawned.push(commands.spawn([mark])());
                spawned.push(commands.spawn([mark, value])({ [value]: i }));
                spawned.push(commands.spawn([mark, value, extra])({ [value]: i }));
                spawned.push(commands.spawn([value])({ [value]: i }));
                spawned.push(commands.spawn([mark, kept])());
            }
        });
        await run(commands => commands.despawnWhere(Query.create({ with: [mark], not: [kept] })));
        expect(await aliveEach(world, spawned)).toEqual([0, 1, 2].flatMap(() => [false, false, false, true, true]));
        await run(commands => commands.despawnWhere(Query.create({ with: [value, mark] })));
        expect(await count(world, Query.create({ with: [value] }))).toBe(3);
        await world.dispose();
    });

    it("selects by the commands issued before it at the sync point; later ones to a despawned entity do nothing", async () => {
        const { world, run } = withCommands();
        let gains = Entity.none, loses = Entity.none, gainsAfter = Entity.none, changedAfter = Entity.none;
        await run(commands => {
            gains = commands.spawn([value])({ [value]: 1 });
            loses = commands.spawn([mark, value])({ [value]: 2 });
            gainsAfter = commands.spawn([value])({ [value]: 3 });
            changedAfter = commands.spawn([mark, value])({ [value]: 4 });
        });
        await run(commands => {
            commands.add(gains, mark);
            commands.remove(loses, mark);
            commands.despawnWhere(Query.create({ with: [mark] }));
            commands.add(gainsAfter, mark);
            commands.add(changedAfter, extra);
        });
        expect(await aliveEach(world, [gains, loses, gainsAfter, changedAfter])).toEqual([false, true, true, false]);
        expect(await read(world, gainsAfter, mark)).toBe(true);
        await world.dispose();
    });

    it("keeps what the same sync point spawns, whenever spawned and whatever earlier commands give it", async () => {
        const { world, run } = withCommands();
        let alive = Entity.none;
        await run(commands => { alive = commands.spawn([mark, value])({ [value]: 0 }); });
        const spawned: Entity[] = [];
        await run(commands => {
            spawned.push(commands.spawn([mark, value])({ [value]: 1 }));
            const tagged = commands.spawn([value])({ [value]: 2 });
            commands.add(tagged, mark);
            spawned.push(tagged);
            commands.despawnWhere(Query.create({ with: [mark] }));
            spawned.push(commands.spawn([mark, value])({ [value]: 3 }));
        });
        expect([await aliveEach(world, [alive]), await aliveEach(world, spawned)]).toEqual([[false], [true, true, true]]);
        await world.dispose();
    });

    it("clears the events a frame made before, keeping those it makes, in one system", async () => {
        const { world, run } = withCommands();
        let first = Entity.none, second = Entity.none;
        await run(commands => {
            commands.despawnWhere(Query.create({ with: [mark] }));
            first = commands.spawn([mark, value])({ [value]: 1 });
        });
        expect(await aliveEach(world, [first])).toEqual([true]);
        await run(commands => {
            commands.despawnWhere(Query.create({ with: [mark] }));
            second = commands.spawn([mark, value])({ [value]: 2 });
        });
        expect(await aliveEach(world, [first, second])).toEqual([false, true]);
        await world.dispose();
    });

    it("matches components within a host, by where earlier commands leave an entity once its host is gone", async () => {
        const { world, run } = withCommands();
        let slotted = Entity.none, slotting = Entity.none, unhosted = Entity.none;
        await run(commands => {
            slotted = commands.spawn([host, slot])({ [slot]: 1 });
            slotting = commands.spawn([host])();
            unhosted = commands.spawn([host, slot])({ [slot]: 2 });
        });
        await run(commands => {
            commands.add(slotting, slot, 3);
            commands.remove(unhosted, host);
            commands.despawnWhere(Query.create({ with: [slot] }));
        });
        expect(await aliveEach(world, [slotted, slotting, unhosted])).toEqual([false, false, true]);
        await world.dispose();
    });

    it("runs sync systems for each entity it despawns, reading its values", async () => {
        const { world, run } = withCommands();
        seen.length = 0;
        await run(commands => {
            for (let i = 0; i < 4; i++) commands.spawn(i % 2 === 0 ? [tracked, mark] : [tracked])({ [tracked]: i });
        });
        await run(commands => commands.despawnWhere(Query.create({ with: [mark, tracked] })));
        expect(seen.sort()).toEqual([0, 2]);
        await world.dispose();
        seen.length = 0;
    });

    it("gives a changes system the same changes as a despawn of each", async () => {
        const journals: (readonly string[])[] = [];
        for (const despawn of [
            (commands: Commands, entities: readonly Entity[]) => { for (const entity of entities) commands.despawn(entity); },
            (commands: Commands) => commands.despawnWhere(Query.create({ with: [mark] })),
        ]) {
            const { world, run } = withCommands();
            const entities: Entity[] = [];
            await run(commands => {
                for (let i = 0; i < 3; i++) entities.push(commands.spawn([watched, mark])({ [watched]: i }));
                entities.push(commands.spawn([watched, mark, extra])({ [watched]: 9 }));
                commands.spawn([watched])({ [watched]: 5 });
            });
            await run(commands => despawn(commands, entities));
            journals.push(await readResource(world, journal));
            await world.dispose();
        }
        expect(journals[1]).toEqual(journals[0]);
        expect(journals[1]).toContain("0,1,2: +0 -2");
    });

    it("cascades owner references as a despawn does", async () => {
        const { world, run } = withCommands();
        let root = Entity.none, child = Entity.none, other = Entity.none;
        await run(commands => {
            root = commands.spawn([mark])();
            child = commands.spawn([parent, value])({ [parent]: root, [value]: 1 });
            other = commands.spawn([value])({ [value]: 2 });
        });
        await run(commands => commands.despawnWhere(Query.create({ with: [mark] })));
        expect(await aliveEach(world, [root, child, other])).toEqual([false, false, true]);
        await world.dispose();
    });

    it("never despawns the resource entity", async () => {
        const { world, run } = withCommands();
        const set = System.create({}, ({ resources, commands }) => {
            resources[level] = 3;
            commands.spawn([mark])();
            commands.despawnWhere(Query.create({ with: [mark] }));
        });
        await world.run(set);
        await run(commands => commands.despawnWhere(Query.create({ with: [mark] })));
        expect(await readResource(world, level)).toBe(3);
        expect(await count(world, Query.create({ with: [mark] }))).toBe(0);
        await world.dispose();
    });

    it("throws in the issuing system, queuing nothing, for an empty `with` or a key that isn't a component", async () => {
        const { world, run } = withCommands();
        let entity = Entity.none;
        await run(commands => { entity = commands.spawn([mark])(); });
        // @ts-expect-error the query requires at least one component
        await expect(run(commands => commands.despawnWhere(Query.create({ with: [] })))).rejects.toThrow("commands.despawnWhere's query requires at least one component, in with or where.");
        // @ts-expect-error a query, which Query.create makes
        await expect(run(commands => commands.despawnWhere({ with: [mark] }))).rejects.toThrow("commands.despawnWhere takes a query, a value Query.create or Query.and returned.");
        // @ts-expect-error never registered
        await expect(run(commands => commands.despawnWhere(Query.create({ with: [mark], not: [unregistered] })))).rejects.toThrow(`Query excludes "despawnWhereTest/unregistered", which isn't a registered component`);
        // @ts-expect-error a resource
        await expect(run(commands => commands.despawnWhere(Query.create({ with: [level] })))).rejects.toThrow(`Query has "despawnWhereTest/level", which isn't a registered component`);
        expect(await alive(world, entity)).toBe(true);
        await world.dispose();
    });

    it("runs in a system over rows, which isn't a kernel", async () => {
        const { world, run } = withCommands();
        const clear = System.create({ components: { query: Query.create({ with: [trigger] }) } }, (_row, { commands }) => {
            commands.despawnWhere(Query.create({ with: [mark] }));
        });
        await run(commands => {
            for (let i = 0; i < 5; i++) commands.spawn([mark, value])({ [value]: i });
            commands.spawn([trigger])();
            commands.spawn([trigger])();
        });
        const { failures } = await runReported(world, clear);
        expect(failures).toEqual([]);
        expect(await count(world, Query.create({ with: [mark] }))).toBe(0);
        expect(await count(world, Query.create({ with: [trigger] }))).toBe(2);
        await world.dispose();
    });

    it("keeps to the archetypes holding where's shared values, each required as with requires it", async () => {
        const { world, run } = withCommands();
        const spawned: Entity[] = [];
        await run(commands => {
            spawned.push(commands.spawn([mark, chunk], { [chunk]: 1 })());
            spawned.push(commands.spawn([mark, value, chunk], { [chunk]: 1 })({ [value]: 1 }));
            spawned.push(commands.spawn([mark, chunk], { [chunk]: 2 })());
            spawned.push(commands.spawn([mark])());
            spawned.push(commands.spawn([value, chunk], { [chunk]: 1 })({ [value]: 2 }));
        });
        await run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [chunk]: 1 } })));
        expect(await aliveEach(world, spawned)).toEqual([false, false, true, true, true]);
        await world.dispose();
    });

    it("despawns by where what was alive before the sync point, keeping what it spawns, and none for a value no archetype holds", async () => {
        const { world, run } = withCommands();
        const spawned: Entity[] = [];
        await run(commands => {
            spawned.push(commands.spawn([mark, chunk], { [chunk]: 1 })());
            spawned.push(commands.spawn([mark, chunk], { [chunk]: 2 })());
        });
        await run(commands => {
            spawned.push(commands.spawn([mark, chunk], { [chunk]: 1 })());
            commands.despawnWhere(Query.create({ with: [mark], where: { [chunk]: 1 } }));
            commands.despawnWhere(Query.create({ with: [mark], where: { [chunk]: 3 } }));
        });
        expect(await aliveEach(world, spawned)).toEqual([false, true, true]);
        await run(commands => commands.despawnWhere(Query.create({ with: [mark], where: {} })));
        expect(await aliveEach(world, spawned)).toEqual([false, false, false]);
        await world.dispose();
    });

    it("keeps to the entities whose values match: a value, bounds on a number, or members of a struct or tuple", async () => {
        const { world, run } = withCommands();
        const spawned: Entity[] = [];
        await run(commands => {
            for (let i = 0; i < 6; i++) spawned.push(commands.spawn([mark, value, stats, pair, name])({ [value]: i, [stats]: { hp: i - 2, alive: i % 2 === 0 }, [pair]: [i, 10 - i], [name]: `n${i}` }));
        });
        await run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [value]: 5 } })));
        expect(await aliveEach(world, spawned)).toEqual([true, true, true, true, true, false]);
        await run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [stats]: { hp: { "<=": -1 }, alive: true } } })));
        expect(await aliveEach(world, spawned)).toEqual([false, true, true, true, true, false]);
        await run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [pair]: { 1: { "<": 8, "!=": 6 } }, [name]: "n3" } })));
        expect(await aliveEach(world, spawned)).toEqual([false, true, true, false, true, false]);
        await run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [value]: { ">": 0, "<": 3 }, [chunk]: 1 } })));
        expect(await aliveEach(world, spawned)).toEqual([false, true, true, false, true, false]);
        await run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [stats]: { hp: 0, alive: true }, [pair]: [2, 8] } })));
        expect(await aliveEach(world, spawned)).toEqual([false, true, false, false, true, false]);
        await world.dispose();
    });

    it("compares numbers, strings and booleans with == and !=, and orders strings by code point and booleans false first", async () => {
        const { world, run } = withCommands();
        const spawned: Entity[] = [];
        await run(commands => {
            for (let i = 0; i < 6; i++) spawned.push(commands.spawn([mark, value, stats, name])({ [value]: i, [stats]: { hp: i, alive: i % 2 === 0 }, [name]: ["b", "a", "ab", "\u{1F600}", "\uFFFF", "c"][i] }));
        });
        await run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [value]: { "==": 0 } } })));
        expect(await aliveEach(world, spawned)).toEqual([false, true, true, true, true, true]);
        await run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [name]: { ">=": "a", "<": "b" }, [value]: { "!=": 2 } } })));
        expect(await aliveEach(world, spawned)).toEqual([false, false, true, true, true, true]);
        // A code point above U+FFFF orders after every unit below it, as sorted indexes order strings.
        await run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [name]: { ">": "\uFFFF" } } })));
        expect(await aliveEach(world, spawned)).toEqual([false, false, true, false, true, true]);
        await run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [name]: { "!=": "c", "==": "\uFFFF" } } })));
        expect(await aliveEach(world, spawned)).toEqual([false, false, true, false, false, true]);
        await run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [stats]: { alive: { "<": true } } } })));
        expect(await aliveEach(world, spawned)).toEqual([false, false, true, false, false, false]);
        await world.dispose();
    });

    it("takes a query whose where alone names what it requires", async () => {
        const { world, run } = withCommands();
        const spawned: Entity[] = [];
        await run(commands => {
            spawned.push(commands.spawn([mark, value])({ [value]: 1 }));
            spawned.push(commands.spawn([value])({ [value]: 2 }));
            spawned.push(commands.spawn([mark])());
        });
        await run(commands => commands.despawnWhere(Query.create({ where: { [value]: { ">": 0 } } })));
        expect(await aliveEach(world, spawned)).toEqual([false, false, true]);
        await world.dispose();
    });

    it("matches a shared value given whole by its value, whatever the other shared components' matches", async () => {
        const { world, run } = withCommands();
        const spawned: Entity[] = [];
        await run(commands => {
            spawned.push(commands.spawn([mark, region, chunk], { [region]: { x: 1, y: 2 }, [chunk]: 1 })());
            spawned.push(commands.spawn([mark, region, chunk], { [region]: { x: 1 }, [chunk]: 1 })());
        });
        await run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [region]: { x: 1 }, [chunk]: { ">": 0 } } })));
        expect(await aliveEach(world, spawned)).toEqual([true, false]);
        await world.dispose();
    });

    it("matches an array given whole only by an array of its length, and one given by indexes by those it names", async () => {
        const { world, run } = withCommands();
        const spawned: Entity[] = [];
        await run(commands => {
            for (const items of [[], [1], [1, 2], [2, 2]]) spawned.push(commands.spawn([mark, path])({ [path]: items }));
        });
        await run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [path]: [1] } })));
        expect(await aliveEach(world, spawned)).toEqual([true, false, true, true]);
        await run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [path]: [] } })));
        expect(await aliveEach(world, spawned)).toEqual([false, false, true, true]);
        await run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [path]: { 1: 2 } } })));
        expect(await aliveEach(world, spawned)).toEqual([false, false, false, false]);
        await world.dispose();
    });

    it("tests an array given whole by length among the values the commands before it give", async () => {
        const { world, run } = withCommands();
        let entity = Entity.none;
        await run(commands => { entity = commands.spawn([mark, path])({ [path]: [3] }); });
        await run(commands => {
            commands.add(entity, path, [1, 2]);
            commands.despawnWhere(Query.create({ with: [mark], where: { [path]: [1] } }));
        });
        expect(await alive(world, entity)).toBe(true);
        await world.dispose();
    });

    it("tests the values the commands before it give, as the sync point applies them", async () => {
        const { world, run } = withCommands();
        let lowered = Entity.none, raised = Entity.none, after = Entity.none;
        await run(commands => {
            lowered = commands.spawn([mark, value])({ [value]: 5 });
            raised = commands.spawn([mark, value])({ [value]: 1 });
            after = commands.spawn([mark, value])({ [value]: 5 });
        });
        await run(commands => {
            commands.add(lowered, value, 1);
            commands.add(raised, value, 5);
            commands.despawnWhere(Query.create({ with: [mark], where: { [value]: { "<": 2 } } }));
            commands.add(after, value, 1);
        });
        expect(await aliveEach(world, [lowered, raised, after])).toEqual([false, true, true]);
        await world.dispose();
    });

    it("throws for a where naming what isn't a component, giving a predicate, or a match its type can't make, queuing nothing", async () => {
        const { world, run } = withCommands();
        let entity = Entity.none;
        await run(commands => { entity = commands.spawn([mark, chunk, stats], { [chunk]: 1 })({ [stats]: { hp: 1, alive: true } }); });
        // @ts-expect-error where names components
        await expect(run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [level]: 1 } })))).rejects.toThrow(/Query filters by "despawnWhereTest\/level", which isn't a registered component/);
        // @ts-expect-error where takes values and comparisons, not predicates
        await expect(run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [chunk]: (given: number) => given === 1 } })))).rejects.toThrow(/gives "despawnWhereTest\/chunk" a predicate/);
        // @ts-expect-error a value of the component's type
        await expect(run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [chunk]: "1" } })))).rejects.toThrow(/which isn't one of its type's values/);
        // @ts-expect-error a comparison's operands are of the compared type
        await expect(run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [stats]: { alive: { "<": 1 } } } })))).rejects.toThrow(/which isn't one of its type's values/);
        // @ts-expect-error "!==" isn't an operator: "!=" is
        await expect(run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [value]: { "!==": 1 } } })))).rejects.toThrow(/which isn't one of its type's values/);
        expect(await alive(world, entity)).toBe(true);
        await world.dispose();
    });

    it("throws for a where giving a Set or Map, whose contents it can't match, queuing nothing", async () => {
        const { world, run } = withCommands();
        let entity = Entity.none;
        await run(commands => { entity = commands.spawn([mark, tags, scores])({ [tags]: new Set([2]), [scores]: { best: new Map([["a", 2]]) } }); });
        await expect(run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [tags]: new Set([1]) } })))).rejects.toThrow(/gives "despawnWhereTest\/tags" a Set or Map/);
        await expect(run(commands => commands.despawnWhere(Query.create({ with: [mark], where: { [scores]: { best: new Map([["a", 1]]) } } })))).rejects.toThrow(/gives "despawnWhereTest\/scores" a Set or Map/);
        expect(await alive(world, entity)).toBe(true);
        await world.dispose();
    });

    it("matching nothing leaves its sync points idle, between tiers and at the end of the run", async () => {
        const world = createWorld({ [workers]: 0 });
        let issuing = false;
        let reads = 0;
        const clear = System.create({}, ({ commands }) => { if (issuing) commands.despawnWhere(Query.create({ with: [mark], not: [kept] })); });
        const after = System.create({ after: [clear], components: { query: Query.create({ with: [mark] }) } }, () => { reads++; });
        const both = System.create([clear, after]);
        let keeper = Entity.none;
        await world.run(System.create({}, ({ commands }) => { keeper = commands.spawn([mark, kept])(); }));
        // Its first run adds its systems, which takes sync points of its own.
        await world.run(both);
        // Each system run takes a tick, as each sync point that applies something does.
        const ticksOf = async (): Promise<number> => {
            const before = tickOf(world);
            await world.run(both);
            return tickOf(world) - before;
        };
        const idle = await ticksOf();
        issuing = true;
        expect(await ticksOf()).toBe(idle);
        expect(reads).toBe(3);
        expect(await alive(world, keeper)).toBe(true);
        await world.dispose();
    });

    it("still despawns what commands before it in the sync point move into its query, from its own system or another in its tier", async () => {
        const { world, run } = withCommands();
        let first = Entity.none, second = Entity.none, born = Entity.none;
        await run(commands => {
            first = commands.spawn([value])({ [value]: 1 });
            second = commands.spawn([value])({ [value]: 2 });
        });
        await run(commands => {
            commands.add(first, mark);
            born = commands.spawn([mark])();
            commands.despawnWhere(Query.create({ with: [mark] }));
        });
        expect(await aliveEach(world, [first, second, born])).toEqual([false, true, true]);
        const adds = System.create({}, ({ commands }) => { commands.add(second, mark); });
        const clears = System.create({ after: [adds] }, ({ commands }) => { commands.despawnWhere(Query.create({ with: [mark], not: [kept] })); });
        await world.run(System.create([adds, clears]));
        expect(await aliveEach(world, [second, born])).toEqual([false, false]);
        await world.dispose();
    });
});
