// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Entity } from "../../interface/entity/entity.js";
import { System } from "../../interface/system/system.js";
import { Query } from "../../interface/query/query-type.js";
import { read } from "./reads.test-helper.js";
import { createWorld } from "./create.js";
import { workers } from "../../interface/resources/workers.js";

const score = Symbol("traitsTest/score");
const parent = Symbol("traitsTest/parent");

declare module "@adobe/ecs" {
    export interface Components {
        [score]: { type: number };
        [parent]: { type: Entity; reference: "owner" };
    }
}


describe("traits", () => {
    it("leave index 0 to Entity.none, which no lookup finds", async () => {
        let first = Entity.none;
        let found: unknown = undefined;
        const spawn = System.create({}, ({ commands }) => { first = commands.spawn([score])({ [score]: 1 }); });
        const lookup = System.create({ lookup: { scores: { query: Query.create({ with: [score] }) } } }, ({ lookup: { scores } }) => { found = scores(Entity.none); });
        const world = createWorld({ [workers]: 0 });
        await world.run(spawn);
        await world.run(lookup);
        expect(first).not.toBe(Entity.none);
        expect(found).toBeNull();
        expect(await read(world, Entity.none, score)).toBeNull();
        await world.dispose();
    });
});
