// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Query, System, workers, World } from "./index.js";

const count = Symbol("worldTest/count");
const total = Symbol("worldTest/total");
declare module "@adobe/ecs" {
    export interface Components {
        [count]: { type: number };
    }
    export interface Resources {
        [total]: { type: number };
    }
}

const spawn = System.create({}, ({ commands }) => { commands.spawn([count])({ [count]: 1 }); });
const raise = System.create({}, ({ resources }) => { resources[total] = 7; });
const add = System.create({ components: { query: Query.create({ with: [count] }) } }, row => { row[count] += 1; });

describe("World.create", () => {
    it("creates a world from the package root, the one import that names everything else", async () => {
        await using world = World.create({ [workers]: 0 });
        await world.run(spawn);
        await world.run(add);
        let seen = 0;
        await world.run(System.create({ readonly: true, components: { query: Query.create({ with: [count] }) } }, row => { seen = row[count]; }));
        expect(seen).toBe(2);
    });
    it("rejects a key that isn't a resource, as worlds the implementation creates do", () => {
        expect(() => Reflect.apply(World.create, undefined, [{ [count]: 1 }])).toThrow("isn't a registered resource");
    });
});

describe("World.join", () => {
    it("joins a world another thread shared, from the package root, and runs there", async () => {
        await using world = World.create({ [workers]: 0 });
        const channel = new MessageChannel();
        const shared = world.share(channel.port1);
        await using joined = await World.join(channel.port2);
        await shared;
        await joined.run(raise);
        let seen = 0;
        await world.run(System.create({ readonly: true }, ({ resources }) => { seen = resources[total]; }));
        expect(seen).toBe(7);
    });
});
