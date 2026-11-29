// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Entity } from '../entity/entity.js';
import type { Vec2 } from '../math/index.js';
import { Query } from '../query/query-type.js';
import { System } from './system.js';

type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends (<T>() => T extends Y ? 1 : 2) ? true : false;
const check = <_T extends true>() => { };

const team = Symbol("systemQueryTypeTest/team");
const health = Symbol("systemQueryTypeTest/health");
const position = Symbol("systemQueryTypeTest/position");
const hidden = Symbol("systemQueryTypeTest/hidden");
const label = Symbol("systemQueryTypeTest/label");
const limit = Symbol("systemQueryTypeTest/limit");

declare module '@adobe/ecs' {
    export interface Components {
        [team]: { type: "red" | "blue"; shared: true };
        [health]: { type: number };
        [position]: { type: Vec2 };
        [hidden]: { type: true };
        [label]: { type: string };
    }
    export interface Resources {
        [limit]: { type: number };
    }
}

declare const someone: Entity;
const alive = Query.create({ with: [health], not: [hidden] });
const red = Query.create({ where: { [team]: "red" } });

// A row holds the query's `with` and what its `where` names, beside `read`, `write`, `optional`, `added` and `changed`.
export const heal = System.create({ components: { query: alive, optional: [label] } }, row => {
    check<Equal<typeof row[typeof health], number>>();
    check<Equal<typeof row[typeof label], string | undefined>>();
    check<Equal<typeof row.entity, Entity>>();
    row[health] += 1;
});
export const redOnes = System.create({ components: { query: Query.and(alive, red), changed: [position] } }, row => {
    check<Equal<typeof row[typeof team], "red" | "blue">>();
    check<Equal<typeof row[typeof health], number>>();
    check<Equal<typeof row[typeof position], Vec2>>();
});
// Inline.
export const inline = System.create({ components: { query: Query.create({ with: [position] }) } }, row => { row[position] = [0, 0]; });
// A query typed as `Query` keeps no declaration's type: its rows' type holds every component, writable, as an untyped
// caller's would. Leave a query's type inferred to keep its row typing.
const widened: Query = alive;
System.create({ components: { query: widened } }, row => {
    check<Equal<typeof row[typeof position], Vec2>>();
    row[label] = "";
});
// @ts-expect-error a row holds only what its query requires
System.create({ components: { query: alive } }, row => { void row[position]; });
// @ts-expect-error a system takes an archetype query, not a row query
System.create({ components: { query: Query.create({ where: { [health]: { ">": 0 } } }) } }, () => { });

// A filter keeps a system to the archetypes whose shared values pass, reading resources.
export const filtered = System.create({ components: { query: alive, filter: { [team]: (value, { resources }) => value === "red" && resources[limit] > 0 } } }, row => {
    check<Equal<typeof row[typeof health], number>>();
});
// @ts-expect-error a filter names only shared components
System.create({ components: { query: alive, filter: { [health]: (value: number) => value > 0 } } }, () => { });
// @ts-expect-error a filter keeps rows unordered across archetypes, so not with up, order or a target
System.create({ components: { filter: { [team]: () => true } }, up: { through: health } }, () => { });

// @ts-expect-error a field components doesn't declare
System.create({ components: { query: alive, not: [hidden] } }, () => { });

// A lookup by entity matches a query; its rows hold what the query requires and its `optional` components.
export const looking = System.create({ lookup: { target: { query: alive, optional: [label], changed: [health] } } }, ({ lookup }) => {
    const found = lookup.target(someone);
    if (found === null) return;
    check<Equal<typeof found[typeof health], number>>();
    check<Equal<typeof found[typeof label], string | undefined>>();
    check<Equal<typeof found.changed, boolean>>();
});
// A lookup's query may have a where, whose values its rows hold.
export const lookingRed = System.create({ lookup: { target: { query: Query.and(alive, red), changed: [team] } } }, ({ lookup }) => {
    const found = lookup.target(someone);
    if (found === null) return;
    check<Equal<typeof found[typeof team], "red" | "blue">>();
});
// @ts-expect-error a lookup's changed names what its query requires

System.create({ lookup: { target: { query: alive, changed: [position] } } }, () => { });
// @ts-expect-error a field a lookup doesn't declare
System.create({ lookup: { target: { with: [health] } } }, () => { });

// A render system matches a query beside its accessors' components.
export const draw = System.render({ query: alive, shader: { accessors: {} } }, () => { });
// @ts-expect-error a field a render system doesn't declare
System.render({ components: { with: [health] }, shader: { accessors: {} } }, () => { });
