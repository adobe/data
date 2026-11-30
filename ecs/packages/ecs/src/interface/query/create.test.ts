// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import type { Vec2 } from "../math/index.js";
import { queryDefinitionOf } from "./declaration.js";
import { archetypeQueryIn } from "./create.js";
import { Query } from "./query-type.js";
import { System } from "../system/system.js";

const team = Symbol("queryCreateTest/team");
const cell = Symbol("queryCreateTest/cell");
const style = Symbol("queryCreateTest/style");
const health = Symbol("queryCreateTest/health");
const position = Symbol("queryCreateTest/position");
const label = Symbol("queryCreateTest/label");
const hidden = Symbol("queryCreateTest/hidden");
const level = Symbol("queryCreateTest/level");
const unregistered = Symbol("queryCreateTest/unregistered");
const span = Symbol("queryCreateTest/span");

declare module "@adobe/ecs" {
    export interface Components {
        [team]: { type: "red" | "blue"; shared: true };
        [cell]: { type: Vec2.I32; shared: true };
        [style]: { type: { readonly color: string; readonly weight: number }; shared: true };
        [level]: { type: number; shared: true };
        [span]: { type: { readonly a: number; readonly b?: number } };
        [health]: { type: number };
        [position]: { type: Vec2 };
        [label]: { type: string };
        [hidden]: { type: true };
    }
}

// Registering what the build declared needs the registry's declarations module, which `System` loads, as
// `@adobe/ecs` does for every consumer; this test imports the query modules alone.
void System;

/** Calls as an untyped caller would, bypassing the types' checks. */
const untyped = (declaration: object): unknown => Reflect.apply(Query.create, undefined, [declaration]);
const untypedAnd = (a: unknown, b: unknown): unknown => Reflect.apply(Query.and, undefined, [a, b]);

describe("Query.create", () => {
    it("holds its lists and where, every field given", () => {
        const query = Query.create({ with: [health], not: [hidden] });
        expect(query).toEqual({ with: [health], not: [hidden], where: {} });
        expect(queryDefinitionOf(Query.create({}))).toEqual({ with: [], not: [], where: {} });
    });
    it("is an archetype query when where gives only shared components whole values", () => {
        expect(queryDefinitionOf(Query.create({ where: { [team]: "red", [cell]: [1, 2], [style]: { color: "red", weight: 1 } } }))?.kind).toBe("archetype");
    });
    it("is a row query for any other where", () => {
        expect(queryDefinitionOf(Query.create({ where: { [health]: 3 } }))?.kind).toBe("row");
        expect(queryDefinitionOf(Query.create({ where: { [team]: { "!=": "red" } } }))?.kind).toBe("row");
        expect(queryDefinitionOf(Query.create({ where: { [level]: { ">=": 2 } } }))?.kind).toBe("row");
        expect(queryDefinitionOf(Query.create({ where: { [style]: { color: "red" } } }))?.kind).toBe("row");
        expect(queryDefinitionOf(Query.create({ where: { [cell]: { 0: 1 } } }))?.kind).toBe("row");
        expect(queryDefinitionOf(Query.create({ where: { [label]: { ">=": "a", "<": "b" }, [position]: { 1: { "<": 0 } } } }))?.kind).toBe("row");
    });
    it("keeps copies of its lists and where, which the caller's later changes don't reach", () => {
        const required: symbol[] = [health];
        const excluded: symbol[] = [hidden];
        const bounds = { ">": 0 };
        const where: { [key: symbol]: unknown } = { [health]: bounds };
        // An untyped caller's lists, which the types would keep from overlapping.
        const query = untyped({ with: required, not: excluded, where });
        required.push(hidden);
        excluded.push(health);
        bounds[">"] = 10;
        where[team] = "red";
        expect(queryDefinitionOf(query)).toEqual({ with: [health], not: [hidden], where: { [health]: { ">": 0 } } });
    });
    it("throws for keys that aren't registered components", () => {
        expect(() => untyped({ with: [unregistered] })).toThrow(`Query has "queryCreateTest/unregistered", which isn't a registered component`);
        expect(() => untyped({ not: [unregistered] })).toThrow(`Query excludes "queryCreateTest/unregistered", which isn't a registered component`);
        expect(() => untyped({ where: { [unregistered]: 1 } })).toThrow(`Query filters by "queryCreateTest/unregistered", which isn't a registered component`);
    });
    it("throws for a key it both requires and excludes", () => {
        expect(() => untyped({ with: [health], not: [health] })).toThrow(`Query excludes "queryCreateTest/health", which it requires.`);
        expect(() => untyped({ where: { [team]: "red" }, not: [team] })).toThrow(`Query excludes "queryCreateTest/team", which it requires.`);
    });
    it("throws for where values that don't match the component's values", () => {
        expect(() => untyped({ where: { [team]: "green" } })).toThrow(`Query gives "queryCreateTest/team" green, which isn't one of its type's values`);
        expect(() => untyped({ where: { [health]: { ">": "high" } } })).toThrow(`which isn't one of its type's values`);
        expect(() => untyped({ where: { [health]: { "!==": 3 } } })).toThrow(`which isn't one of its type's values`);
        expect(() => untyped({ where: { [style]: { "<": { color: "red", weight: 1 } } } })).toThrow(`which isn't one of its type's values`);
        expect(() => untyped({ where: { [style]: { size: 1 } } })).toThrow(`which isn't one of its type's values`);
        expect(() => untyped({ where: { [cell]: { 2: 1 } } })).toThrow(`which isn't one of its type's values`);
        expect(() => untyped({ where: { [health]: (value: number) => value > 0 } })).toThrow(`Query gives "queryCreateTest/health" a predicate`);
    });
});

describe("Query.and", () => {
    const queries = () => ({
        visible: Query.create({ with: [health], not: [hidden] }),
        red: Query.create({ where: { [team]: "red" } }),
        healthy: Query.create({ where: { [health]: { ">": 0 } } }),
    });

    it("concatenates the lists and merges the wheres", () => {
        const { visible, red, healthy } = queries();
        expect(Query.and(visible, red)).toEqual({ with: [health], not: [hidden], where: { [team]: "red" } });
        expect(queryDefinitionOf(Query.and(red, Query.create({ where: { [team]: "red" } })))?.where).toEqual({ [team]: "red" });
        expect(queryDefinitionOf(Query.and(healthy, Query.create({ where: { [health]: { "<": 10 } } })))?.where).toEqual({ [health]: { ">": 0, "<": 10 } });
        expect(queryDefinitionOf(Query.and(Query.create({ where: { [style]: { color: "red" } } }), Query.create({ where: { [style]: { weight: 1 } } })))?.where).toEqual({ [style]: { color: "red", weight: 1 } });
    });
    it("merges comparisons inside struct and tuple members", () => {
        const both = Query.and(Query.create({ where: { [span]: { a: { ">": 0 } } } }), Query.create({ where: { [span]: { a: { "<": 10 }, b: 2 } } }));
        expect(queryDefinitionOf(both)?.where).toEqual({ [span]: { a: { ">": 0, "<": 10 }, b: 2 } });
        expect(queryDefinitionOf(Query.and(Query.create({ where: { [position]: { 1: { ">=": 0 } } } }), Query.create({ where: { [position]: { 1: { "<": 5 }, 0: 1 } } })))?.where)
            .toEqual({ [position]: { 0: 1, 1: { ">=": 0, "<": 5 } } });
        expect(() => Query.and(Query.create({ where: { [span]: { a: { ">": 0 } } } }), Query.create({ where: { [span]: { a: { ">": 1 } } } }))).toThrow("can't be merged");
    });
    it("is an archetype query only when both are", () => {
        const { visible, red, healthy } = queries();
        expect(queryDefinitionOf(Query.and(visible, red))?.kind).toBe("archetype");
        expect(queryDefinitionOf(Query.and(visible, healthy))?.kind).toBe("row");
        expect(queryDefinitionOf(Query.and(healthy, red))?.kind).toBe("row");
    });
    it("throws when one requires what the other excludes", () => {
        const { visible, red, healthy } = queries();
        expect(() => Query.and(visible, Query.create({ not: [health] }))).toThrow(`Query.and excludes "queryCreateTest/health", which it requires.`);
        expect(() => Query.and(Query.create({ not: [team] }), red)).toThrow(`Query.and excludes "queryCreateTest/team", which it requires.`);
    });
    it("throws for matches of one component that can't be merged", () => {
        const { visible, red, healthy } = queries();
        expect(() => Query.and(red, Query.create({ where: { [team]: "blue" } }))).toThrow(`Query.and: both queries filter by "queryCreateTest/team", with "red" and "blue", which can't be merged into one match.`);
        expect(() => Query.and(healthy, Query.create({ where: { [health]: { ">": 1 } } }))).toThrow("can't be merged");
        expect(() => Query.and(healthy, Query.create({ where: { [health]: 3 } }))).toThrow("can't be merged");
        // Two whole values of a struct are one match only when equal.
        expect(() => Query.and(Query.create({ where: { [span]: { a: 1 } } }), Query.create({ where: { [span]: { a: 1, b: 2 } } }))).toThrow(`with {"a":1} and {"a":1,"b":2}, which can't be merged`);
        expect(() => Query.and(Query.create({ where: { [style]: { color: "red", weight: 1 } } }), Query.create({ where: { [style]: { color: "red", weight: 2 } } }))).toThrow("can't be merged");
    });
    it("keeps one of two equal whole values, whatever the order of their fields", () => {
        const both = Query.and(Query.create({ where: { [span]: { a: 1, b: 2 } } }), Query.create({ where: { [span]: { b: 2, a: 1 } } }));
        expect(both).toEqual({ with: [], not: [], where: { [span]: { a: 1, b: 2 } } });
        expect(queryDefinitionOf(Query.and(Query.create({ where: { [style]: { color: "red", weight: 1 } } }), Query.create({ where: { [style]: { weight: 1, color: "red" } } })))?.kind).toBe("archetype");
    });
    it("merges a whole value with a part of one in a row query", () => {
        expect(queryDefinitionOf(Query.and(Query.create({ where: { [cell]: [1, 2] } }), Query.create({ where: { [cell]: { 0: 1 } } })))?.where).toEqual({ [cell]: [1, 2] });
        expect(queryDefinitionOf(Query.and(Query.create({ where: { [style]: { color: "red", weight: 1 } } }), Query.create({ where: { [style]: { weight: 1 } } })))?.where).toEqual({ [style]: { color: "red", weight: 1 } });
    });
    it("takes a query's declaration as given, checked as Query.create checks it", () => {
        const { visible } = queries();
        expect(untypedAnd(visible, { with: [position] })).toEqual({ with: [health, position], not: [hidden], where: {} });
        expect(() => untypedAnd(visible, { with: [unregistered] })).toThrow(`Query.and has "queryCreateTest/unregistered", which isn't a registered component`);
    });
});

describe("a query's fields", () => {
    it("hold its lists and where, each given, empty when left out", () => {
        const created = Query.create({ with: [health], where: { [team]: "red" } });
        expect([created.with, created.not, created.where]).toEqual([[health], [], { [team]: "red" }]);
        const both = Query.and(Query.create({ not: [hidden] }), Query.create({ where: { [health]: { ">": 0 } } }));
        expect([both.with, both.not, both.where]).toEqual([[], [hidden], { [health]: { ">": 0 } }]);
        const empty = Query.create({});
        expect([empty.with, empty.not, empty.where]).toEqual([[], [], {}]);
    });
});

describe("archetypeQueryIn", () => {
    it("returns the archetype query a declaration gives, undefined for none, and throws for a row query", () => {
        expect(archetypeQueryIn("Index \"grid\"", { where: { [team]: "red" } })).toEqual({ with: [], not: [], where: { [team]: "red" } });
        expect(archetypeQueryIn("Index \"grid\"", {})).toBeUndefined();
        expect(() => archetypeQueryIn("Index \"grid\"", { where: { [health]: 1 } })).toThrow(`Index "grid" takes an archetype query, whose where gives only shared components whole values; this one matches rows.`);
    });
});

describe("spreading a query", () => {
    it("gives its with, not and where, and not its kind", () => {
        const visible = Query.create({ with: [health], not: [hidden], where: { [team]: "red" } });
        expect(Object.keys({ ...visible })).toEqual(["with", "not", "where"]);
        expect(queryDefinitionOf(visible)?.kind).toBe("archetype");
    });
});
