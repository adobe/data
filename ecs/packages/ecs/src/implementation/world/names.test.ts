// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { identify } from "../../interface/registry/ids.test-helper.js";
import { workers } from "../../interface/resources/workers.js";
import { System } from "../../interface/system/system.js";
import { Query } from "../../interface/query/query-type.js";
import { createWorld } from "./create.js";
import { runReported } from "./outcomes.test-helper.js";
import { ownId } from "./package-id.test-helper.js";

const value = Symbol("namesTest/value");
const other = Symbol("namesTest/other");

declare module "@adobe/ecs" {
    export interface Components {
        [value]: { type: number };
        [other]: { type: number };
    }
}


// Two libraries, written apart, each declare a sync system and a system labeled "linked".
const library = (syncSystem: (row: { readonly [value]: number }) => void) => {
    // Its body is written in place, so the build reads it, and calls what it's given with the row.
    return System.exited({ query: Query.create({ with: [value] }) }, row => syncSystem(row));
};
const released: string[] = [];
let failing = false;
const libraries = [
    library(row => { released.push(`first ${row[value]}`); }),
    library(row => { released.push(`second ${row[value]}`); if (failing) throw new Error("second failed"); }),
];

const ran: string[] = [];
const spawn = System.create({}, ({ commands }) => { commands.spawn([value])({ [value]: 1 }); });
const despawn = System.create({ components: { query: Query.create({ with: [value] }) } }, (row, { commands }) => { commands.despawn(row.entity); });
const failOnce = System.create(() => { throw new Error("unnamed"); });

describe("systems and sync systems of one label", () => {
    it("are distinct in schedules, both run, and are told apart in reports by their ids", async () => {
        const linked = (after: readonly System[], body: (row: { [value]: number }) => void): System => System.create({ components: { query: Query.create({ with: [value] }), whole: true }, after }, row => body(row));
        const a = linked([], row => { ran.push("a"); row[value] += 1; });
        const b = linked([a], row => { ran.push("b"); row[value] += 1; throw new Error("b failed"); });
        const c = linked([b], row => { ran.push(`c${row[value]}`); });
        await using world = createWorld({ [workers]: 0 });
        await world.run(spawn);
        const report = await runReported(world, System.create({ systems: [c, b, a] }));
        expect(ran).toEqual(["a", "b"]);
        expect(report.failures.map(({ kind, name, id, message }) => ({ kind, name, id, message }))).toEqual([{ kind: "system", name: "linked", id: null, message: "b failed" }]);
        expect(report.skipped).toEqual(["linked"]);
    });
    it("both apply, as exited systems", async () => {
        await using world = createWorld({ [workers]: 0 });
        for (const release of libraries) world.add(release);
        await world.run(spawn);
        released.length = 0;
        failing = true;
        const report = await runReported(world, despawn);
        failing = false;
        expect(released).toEqual(["first 1", "second 1"]);
        expect(report.failures.map(({ kind, name }) => ({ kind, name }))).toEqual([{ kind: "sync system", name: "library" }]);
    });
    it("are labeled by the bindings of their ids, which reports give beside them", async () => {
        const [one, two] = ["one.ts#library", "two.ts#library"].map(id => System.create(identify({ components: { query: Query.create({ with: [other] }) } }, id), row => { row[other] = 1; throw new Error(id); }));
        await using world = createWorld({ [workers]: 0 });
        await world.run(System.create({}, ({ commands }) => { commands.spawn([other])({ [other]: 0 }); }));
        const labels = async (system: System | undefined) => system === undefined ? [] : (await runReported(world, system)).failures.map(failure => [failure.name, failure.id]);
        expect([await labels(one), await labels(two)]).toEqual([[["library", "one.ts#library"]], [["library", "two.ts#library"]]]);
    });
    it("label a top-level system by its binding, its id naming its package, version, module and binding", async () => {
        await using world = createWorld({ [workers]: 0 });
        expect((await runReported(world, failOnce)).failures.map(failure => [failure.name, failure.id])).toEqual([["failOnce", ownId("src/implementation/world/names.test.ts", "failOnce")]]);
    });
});
