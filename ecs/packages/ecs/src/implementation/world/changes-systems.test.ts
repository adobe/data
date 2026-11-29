// © 2026 Adobe. MIT License. See /LICENSE for details.
import { expect, it } from "vitest";
import { Query, System, World } from "../../index.js";
import { Observe } from "../../observe/index.js";
import { createWorld } from "../index.js";

const name = Symbol("changesSystems/name");
const score = Symbol("changesSystems/score");
const journal = Symbol("changesSystems/journal");

declare module "@adobe/ecs" {
    interface Components {
        [name]: { type: string };
        [score]: { type: number };
    }
    interface Resources {
        [journal]: { type: readonly string[]; default: [] };
    }
}


// A changes system sees each sync point's structural changes to the components it watches, grouped by how
// they changed, with values before and after: for persistence, replication and undo.
const record = System.changes({ watch: [name, score] }, (changes, { resources }) => {
    const lines = changes.groups.flatMap(group => group.entities.map(entity =>
        `${changes.previous(entity, name) ?? changes.next(entity, name)}: +${group.added.length} -${group.removed.length} score ${changes.previous(entity, score)} → ${changes.next(entity, score)}`));
    resources[journal] = [...resources[journal], ...lines];
});

const spawn = System.create({}, ({ commands }) => { commands.spawn([name, score])({ [name]: "ada", [score]: 3 }); });
const retire = System.create({ components: { query: Query.create({ with: [score] }) } }, (row, { commands }) => { commands.remove(row.entity, score); });

it("records each sync point's structural changes", async () => {
    await using world = createWorld();
    world.add(record);
    await world.run(spawn);
    await world.run(retire);
    expect(await Observe.toPromise(Observe.resource(world, journal))).toEqual(["ada: +2 -0 score null → 3", "ada: +0 -1 score 3 → null"]);
});
