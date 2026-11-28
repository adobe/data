// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Query, System, workers } from "../../index.js";
import { createWorld } from "./create.js";
import * as Queries from "./queries.test-helper.js";
import { mass, MovingLeft, parked, side, speed } from "./queries.test-helper.js";

const Alias = MovingLeft;

const spawn = System.create(({ commands }) => {
    commands.spawn([mass, speed, side], { [side]: "left" })({ [mass]: 1, [speed]: 2 });
    commands.spawn([mass, speed, side], { [side]: "right" })({ [mass]: 1, [speed]: 3 });
    commands.spawn([mass, speed, side, parked], { [side]: "left" })({ [mass]: 1, [speed]: 4 });
});

const accelerate = System.create({ kernel: true, components: { query: Alias } }, row => { row[mass] = row[mass] + row[speed]; });
const slow = System.create({ kernel: true, components: { query: Query.and(Queries.Moving, Query.create({ where: { [side]: "right" } })) } }, row => { row[mass] = row[mass] * 10; });

describe("queries the build follows into another module", () => {
    it("run a kernel over what an imported query matches, through an alias and a namespace", async () => {
        await using world = createWorld({ [workers]: 0 });
        await world.run(spawn);
        await world.run(accelerate);
        await world.run(slow);
        const masses: number[] = [];
        await world.run(System.create({ readonly: true, components: { query: Query.create({ with: [mass] }) } }, row => { masses.push(row[mass]); }));
        expect(masses.sort((a, b) => a - b)).toEqual([1, 3, 10]);
    });

    it("look up entities an imported query matches, and filter archetypes by a predicate", async () => {
        await using world = createWorld({ [workers]: 0 });
        await world.run(spawn);
        const found: (number | null)[] = [];
        await world.run(System.create({
            readonly: true,
            components: { query: Query.create({ with: [mass] }), filter: { [side]: value => value === "left" } },
            lookup: { moving: { query: Queries.Moving } },
        }, (row, { lookup }) => { found.push(lookup.moving(row.entity)?.[speed] ?? null); }));
        expect(found.sort()).toEqual([2, null]);
    });
});
