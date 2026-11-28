// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Entity, Query, System, type Vec3, World } from "@adobe/ecs";
import { decode, encode, snapshot, spawn } from "../index.js";

/** Saved in a file, under its name there. */
const file = Symbol();
const position = Symbol();
const name = Symbol();
const target = Symbol();
const selected = Symbol();
const level = Symbol();

declare module "@adobe/ecs" {
    interface Traits<N> {
        readonly [file]: string;
    }
    interface Components {
        [position]: { type: Vec3; [file]: "position" };
        [name]: { type: string; [file]: "name" };
        [target]: { type: Entity; reference: "weak"; [file]: "target" };
        [selected]: { type: true };
    }
    interface Resources {
        [level]: { type: number; default: 1; [file]: "level" };
    }
}

const build = System.create(({ commands, resources }) => {
    const tower = commands.spawn([name, position, selected])({ [name]: "tower", [position]: [4, 0, 2] });
    commands.spawn([name, position, target])({ [name]: "archer", [position]: [1, 0, 1], [target]: tower });
    resources[level] = 3;
});

const report = System.create({ readonly: true, components: { query: Query.create({ with: [name, position] }), optional: [target, selected] } }, row => {
    const notes = [...row[target] === undefined ? [] : ["targets an entity"], ...row[selected] === undefined ? [] : ["selected"]];
    console.log(row[name], "at", row[position], ...notes);
});
const levelOf = System.create({ readonly: true }, ({ resources }) => resources[level]);

export const main = async (): Promise<void> => {
    await using world = World.create();
    await world.run(build);
    const taken = await snapshot({ world, by: file });
    if (taken.failure !== undefined) return console.log(taken.failure);
    const bytes = encode(taken);
    console.log("saved", bytes.length > 0 ? "bytes" : "nothing");

    await using loaded = World.create();
    const read = decode(bytes, { by: file });
    if (read.failure !== undefined) return console.log(read.failure);
    const spawned = await spawn({ world: loaded, snapshot: read });
    if (spawned.failure !== undefined) return console.log(spawned.failure);
    await loaded.run(report);
    console.log("level", await loaded.run(levelOf), "of", spawned.entities.size, "entities");
};
