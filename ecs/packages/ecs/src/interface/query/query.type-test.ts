// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Vec2 } from '../math/index.js';
import type { Component } from '../component/component.js';
import { Query, type RowQuery } from './query-type.js';
import type { ArchetypeWhere, RowWhere } from './where.js';

type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends (<T>() => T extends Y ? 1 : 2) ? true : false;
const check = <_T extends true>() => { };

const team = Symbol("queryTypeTest/team");
const cell = Symbol("queryTypeTest/cell");
const style = Symbol("queryTypeTest/style");
const health = Symbol("queryTypeTest/health");
const position = Symbol("queryTypeTest/position");
const label = Symbol("queryTypeTest/label");
const hidden = Symbol("queryTypeTest/hidden");

declare module '@adobe/ecs' {
    export interface Components {
        [team]: { type: "red" | "blue"; shared: true };
        [cell]: { type: Vec2.I32; shared: true };
        [style]: { type: { readonly color: string; readonly weight: number }; shared: true };
        [health]: { type: number };
        [position]: { type: Vec2 };
        [label]: { type: string };
        [hidden]: { type: true };
    }
}

// Without where, or with whole values of shared components only, a query matches whole archetypes.
const visible = Query.create({ with: [health], not: [hidden] });
check<Equal<typeof visible, Query<{ readonly with: readonly [typeof health]; readonly not: readonly [typeof hidden] }>>>();
const red = Query.create({ where: { [team]: "red", [cell]: [1, 2], [style]: { color: "red", weight: 1 } } });
red satisfies Query;
const everything = Query.create({});
everything satisfies Query;

// Any other where matches rows.
const healthy = Query.create({ with: [position], where: { [health]: { ">": 0 } } });
check<Equal<typeof healthy, RowQuery<{ readonly with: readonly [typeof position]; readonly where: { readonly [health]: { readonly ">": 0 } } }>>>();
// @ts-expect-error a row query isn't an archetype query
healthy satisfies Query;
// A whole value of a component that isn't shared.
// @ts-expect-error a row query isn't an archetype query
Query.create({ where: { [health]: 3 } }) satisfies Query;
// A comparison of a shared component.
// @ts-expect-error a row query isn't an archetype query
Query.create({ where: { [team]: { "!=": "red" } } }) satisfies Query;
// Part of a shared struct.
// @ts-expect-error a row query isn't an archetype query
Query.create({ where: { [style]: { color: "red" } } }) satisfies Query;
// @ts-expect-error a row query isn't an archetype query
Query.create({ where: { [cell]: { 0: 1 } } }) satisfies Query;
// An archetype query is a row query.
red satisfies RowQuery;
visible satisfies RowQuery;

// Row where: values, comparisons of scalars, and parts of structs and tuples.
Query.create({ where: { [label]: { ">=": "a", "<": "b" }, [position]: { 1: { "<": 0 } }, [style]: { weight: { ">": 2 } } } });
// @ts-expect-error a comparison's operand is of the component's type
Query.create({ where: { [health]: { ">": "high" } } });
// @ts-expect-error no other operators
Query.create({ where: { [health]: { "!==": 3 } } });
// @ts-expect-error no predicates
Query.create({ where: { [health]: (value: number) => value > 0 } });
// @ts-expect-error a struct isn't compared whole
Query.create({ where: { [style]: { "<": { color: "red", weight: 1 } } } });
// @ts-expect-error where values are of the component's type
Query.create({ where: { [team]: "green" } });
// @ts-expect-error not excludes what with requires
Query.create({ with: [health], not: [health] });
// @ts-expect-error not excludes what where names
Query.create({ where: { [team]: "red" }, not: [team] });

// Query.and concatenates the lists and keeps both wheres; an archetype query only when both are.
const both = Query.and(visible, red);
both satisfies Query;
check<Equal<typeof both, Query<{
    readonly with: readonly [typeof health];
    readonly not: readonly [typeof hidden];
    readonly where: { readonly [team]: "red"; readonly [cell]: readonly [1, 2]; readonly [style]: { readonly color: "red"; readonly weight: 1 } };
}>>>();
const placedHealthy = Query.and(Query.create({ with: [label] }), healthy);
check<Equal<typeof placedHealthy, RowQuery<{
    readonly with: readonly [typeof label, typeof position];
    readonly not: readonly [];
    readonly where: { readonly [health]: { readonly ">": 0 } };
}>>>();
// @ts-expect-error a row query and anything is a row query
Query.and(red, healthy) satisfies Query;
// @ts-expect-error a row query and anything is a row query
Query.and(healthy, red) satisfies Query;
// @ts-expect-error Query.and takes queries
Query.and(red, { with: [health] });

// A query holds its lists and where, each given: as declared, empty when left out.
check<Equal<typeof visible.with, readonly [typeof health]>>();
check<Equal<typeof visible.not, readonly [typeof hidden]>>();
check<Equal<typeof visible.where, {}>>();
check<Equal<typeof healthy.not, readonly []>>();
check<Equal<typeof healthy.where, { readonly [health]: { readonly ">": 0 } }>>();
check<Equal<typeof placedHealthy.with, readonly [typeof label, typeof position]>>();
// Of a query whose declaration isn't known, any components and any where.
const anyRow: RowQuery = healthy;
check<Equal<typeof anyRow.with, readonly Component.Key[]>>();
check<Equal<typeof anyRow.not, readonly Component.Key[]>>();
check<Equal<typeof anyRow.where, RowWhere>>();
const anyArchetype: Query = red;
check<Equal<typeof anyArchetype.with, readonly Component.Key[]>>();
check<Equal<typeof anyArchetype.where, ArchetypeWhere>>();
anyRow.where[health] satisfies { readonly ">"?: number } | number | undefined;

// Only Query.create and Query.and make queries.
// @ts-expect-error a value of the shape isn't a query
({ kind: "archetype" }) satisfies Query;
// @ts-expect-error a value of the shape isn't a row query
({ kind: "row" }) satisfies RowQuery;
const archetypeOnly: Query = red;
archetypeOnly satisfies RowQuery;
