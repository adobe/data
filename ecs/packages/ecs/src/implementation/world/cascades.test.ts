// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import type { Component } from "../../interface/component/component.js";
import { Entity } from "../../interface/entity/entity.js";
import { System } from "../../interface/system/system.js";
import { Query } from "../../interface/query/query-type.js";
import { createWorld } from "./create.js";
import { read } from "./reads.test-helper.js";
import { workers } from "../../interface/resources/workers.js";
import { registerComponent } from "../../interface/registry/declarations.js";

const source = Symbol("cascadesTest/source");
const sprite = Symbol("cascadesTest/sprite");
const slot = Symbol("cascadesTest/slot");
const ready = Symbol("cascadesTest/ready");
const glow = Symbol("cascadesTest/glow");
const owned = Symbol("cascadesTest/owned");
const follows = Symbol("cascadesTest/follows");
const mark = Symbol("cascadesTest/mark");
// Within each other, so never declared: the second to register closes a cycle.
const left = Symbol("cascadesTest/left");
const right = Symbol("cascadesTest/right");

declare module "@adobe/ecs" {
    export interface Components {
        [source]: { type: number };
        [sprite]: { type: true };
        [slot]: { type: number };
        [ready]: { type: number; within: typeof slot };
        [glow]: { type: true; within: typeof ready };
        [owned]: { type: Entity; reference: "owner" };
        [follows]: { type: Entity; reference: "weak" };
        [mark]: { type: number };
    }
}

/** Runs `edit` with commands once, as its own run. */
const edit = System.create({}, ({ commands }, input: { readonly step: number }) => {
    for (const step of steps[input.step] ?? []) step(commands);
});
let steps: ((commands: System.Commands) => void)[][] = [];
const at = (world: ReturnType<typeof createWorld>) => async (...run: ((commands: System.Commands) => void)[]) => {
    steps = [...steps, run];
    await world.run(edit, { step: steps.length - 1 });
};

const all: readonly Component.Key[] = [source, sprite, slot, ready, glow, owned, follows, mark];
const components = async (world: ReturnType<typeof createWorld>, entity: Entity) => {
    const values = await Promise.all(all.map(key => read(world, entity, key)));
    return all.filter((_, i) => values[i] !== null);
};

describe("within", () => {
    it("removes a dependent with its host, by any cause, transitively, and in command order", async () => {
        const world = createWorld({ [workers]: 0 });
        const step = at(world);
        let a = Entity.none, b = Entity.none, c = Entity.none;
        await step(commands => {
            a = commands.spawn([source, slot, ready, glow])({ [source]: 1, [slot]: 1, [ready]: 1, [glow]: true });
            b = commands.spawn([source, slot, ready])({ [source]: 2, [slot]: 2, [ready]: 2 });
            c = commands.spawn([mark, ready])({ [mark]: 3, [ready]: 3 });
        });
        expect(await components(world, a)).toEqual([source, slot, ready, glow]);
        // Dropped: c has no slot, so its ready can't be.
        expect(await components(world, c)).toEqual([mark]);
        await step(commands => commands.remove(a, slot));
        expect(await components(world, a)).toEqual([source]);
        // Removing a host and adding it back still ends its dependents, as each removal does.
        await step(commands => { commands.add(b, glow, true); });
        expect(await components(world, b)).toEqual([source, slot, ready, glow]);
        await step(commands => { commands.remove(b, ready); commands.add(b, ready, 5); });
        expect(await components(world, b)).toEqual([source, slot, ready]);
        await step(commands => { commands.remove(b, slot); commands.add(b, slot, 5); });
        expect(await components(world, b)).toEqual([source, slot]);
        await world.dispose();
    });

    it("is rejected in a cycle, and a reference is written only through commands", () => {
        // @ts-expect-error a reference changes only through commands
        expect(() => System.create({ components: { query: Query.create({ with: [owned] }) } }, row => { row[owned] = Entity.none; })).toThrow("a reference, which changes only through commands");
        // The component closing a cycle of within declarations is rejected when it's registered.
        registerComponent(left, { type: { const: true }, within: right });
        expect(() => registerComponent(right, { type: { const: true }, within: left })).toThrow(`Cannot register component "cascadesTest/right": components are within each other in a cycle: cascadesTest/left, cascadesTest/right.`);
    });
});

describe("references", () => {
    it("despawn owned holders and drop weak references when their target despawns, transitively", async () => {
        const world = createWorld({ [workers]: 0 });
        const step = at(world);
        let root = Entity.none, child = Entity.none, grandchild = Entity.none, watcher = Entity.none, other = Entity.none, moved = Entity.none;
        await step(commands => {
            root = commands.spawn([mark])({ [mark]: 0 });
            child = commands.spawn([mark, owned])({ [mark]: 1, [owned]: root });
            grandchild = commands.spawn([mark, owned])({ [mark]: 2, [owned]: child });
            watcher = commands.spawn([mark, follows])({ [mark]: 3, [follows]: grandchild });
            other = commands.spawn([mark])({ [mark]: 4 });
            moved = commands.spawn([mark, owned])({ [mark]: 5, [owned]: root });
        });
        await step(commands => { commands.add(moved, owned, other); commands.despawn(root); });
        expect(await read(world, child, mark)).toBeNull();
        expect(await read(world, grandchild, mark)).toBeNull();
        expect(await components(world, watcher)).toEqual([mark]);
        // Pointed elsewhere in the same sync point, so it stays.
        expect(await read(world, moved, owned)).toBe(other);
        await world.dispose();
    });

    it("leave references to Entity.none alone, since they name no entity", async () => {
        const world = createWorld({ [workers]: 0 });
        const step = at(world);
        let holder = Entity.none, cleared = Entity.none;
        await step(commands => {
            holder = commands.spawn([mark, owned, follows])({ [mark]: 1, [owned]: Entity.none, [follows]: Entity.none });
            cleared = commands.spawn([mark, follows])({ [mark]: 2, [follows]: holder });
        });
        await step(commands => commands.add(cleared, follows, Entity.none));
        expect(await read(world, holder, owned)).toBe(Entity.none);
        expect(await read(world, holder, follows)).toBe(Entity.none);
        expect(await read(world, cleared, follows)).toBe(Entity.none);
        await world.dispose();
    });

    it("cascade at once for a reference to an entity that won't be alive, but not to one spawned with it", async () => {
        const world = createWorld({ [workers]: 0 });
        const step = at(world);
        let gone = Entity.none, parent = Entity.none, child = Entity.none, orphan = Entity.none, weakly = Entity.none;
        await step(commands => { gone = commands.spawn([mark])({ [mark]: 0 }); });
        await step(commands => {
            commands.despawn(gone);
            parent = commands.spawn([mark])({ [mark]: 1 });
            child = commands.spawn([mark, owned])({ [mark]: 2, [owned]: parent });
            orphan = commands.spawn([mark, owned])({ [mark]: 3, [owned]: gone });
            weakly = commands.spawn([mark, follows])({ [mark]: 4, [follows]: gone });
        });
        expect(await read(world, child, owned)).toBe(parent);
        expect(await read(world, orphan, mark)).toBeNull();
        expect(await components(world, weakly)).toEqual([mark]);
        await world.dispose();
    });

    it("cascade through entities spawned together, whichever archetype each is spawned into first", async () => {
        const world = createWorld({ [workers]: 0 });
        const step = at(world);
        let gone = Entity.none, owner = Entity.none, child = Entity.none, watcher = Entity.none;
        await step(commands => { gone = commands.spawn([mark])({ [mark]: 0 }); });
        await step(commands => commands.despawn(gone));
        await step(commands => {
            // The archetypes of the child and the watcher take their first spawns before the owner's does.
            commands.spawn([mark, owned])({ [mark]: 1, [owned]: Entity.none });
            commands.spawn([mark, follows])({ [mark]: 2, [follows]: Entity.none });
            owner = commands.spawn([mark, owned, sprite])({ [mark]: 3, [owned]: gone });
            child = commands.spawn([mark, owned])({ [mark]: 4, [owned]: owner });
            watcher = commands.spawn([mark, follows])({ [mark]: 5, [follows]: owner });
        });
        expect(await read(world, owner, mark)).toBeNull();
        expect(await read(world, child, mark)).toBeNull();
        expect(await components(world, watcher)).toEqual([mark]);
        await world.dispose();
    });

    it("cascade to entities spawned in the sync point their owner despawns in", async () => {
        const world = createWorld({ [workers]: 0 });
        const step = at(world);
        let owner = Entity.none, child = Entity.none, grandchild = Entity.none;
        await step(commands => { owner = commands.spawn([mark])({ [mark]: 0 }); });
        await step(commands => {
            // The grandchild's archetype takes its first spawn before the child's does.
            commands.spawn([mark, owned, sprite])({ [mark]: 1, [owned]: Entity.none });
            child = commands.spawn([mark, owned])({ [mark]: 2, [owned]: owner });
            grandchild = commands.spawn([mark, owned, sprite])({ [mark]: 3, [owned]: child });
            commands.despawn(owner);
        });
        expect(await read(world, child, mark)).toBeNull();
        expect(await read(world, grandchild, mark)).toBeNull();
        await world.dispose();
    });

    it("move a holder whose weak reference is dropped to an archetype no entity had, closed by within", async () => {
        const world = createWorld({ [workers]: 0 });
        const step = at(world);
        let target = Entity.none, holder = Entity.none;
        await step(commands => {
            target = commands.spawn([mark])({ [mark]: 0 });
            holder = commands.spawn([sprite, slot, ready, follows])({ [slot]: 1, [ready]: 2, [follows]: target });
        });
        expect(await components(world, holder)).toEqual([sprite, slot, ready, follows]);
        await step(commands => commands.despawn(target));
        expect(await components(world, holder)).toEqual([sprite, slot, ready]);
        await world.dispose();
    });
});
