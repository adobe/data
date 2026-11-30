// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Query, type RowQuery, System, World } from "../index.js";

const health = Symbol();
const team = Symbol();
const frozen = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [health]: { type: number };
        [team]: { type: number; shared: true };
        [frozen]: { type: true };
    }
}

const spawn = System.create(({ commands }) => {
    commands.spawn([health, team], { [team]: 1 })({ [health]: 10 });
    commands.spawn([health, team], { [team]: 1 })({ [health]: 0 });
    commands.spawn([health, team], { [team]: 2 })({ [health]: 5 });
    commands.spawn([health, team, frozen], { [team]: 1 })({ [health]: 3 });
});

const heal = System.create({ components: { with: [health], not: [frozen], where: { [team]: 1 } } }, row => {
    row[health] += 1;
});

const active = Query.create({ with: [health], not: [frozen] });
const red = Query.create({ where: { [team]: 1 } });
const activeRed = Query.and(active, red);
let counted = 0;
const count = System.create({ readonly: true, components: { ...activeRed } }, () => {
    counted += 1;
});

const dead: RowQuery = Query.create({ where: { [health]: { "<=": 0 } } });
const bury = System.create(({ commands }) => {
    commands.despawnWhere(dead);
});

const healths: string[] = [];
const read = System.create({ readonly: true, components: { with: [health, team] } }, row => {
    healths.push(`team ${row[team]}: ${row[health]}`);
});

export const main = async (): Promise<void> => {
    await using world = World.create();
    await world.run(spawn);
    await world.run(bury);
    await world.run(heal);
    await world.run(read);
    await world.run(count);
    console.log(healths.sort().join(", "));
    console.log("active red:", counted);
};
