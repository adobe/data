// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import "../registry/declarations.js";
import { create as createIndex } from "../indexes/create.js";
import { Query } from "../query/query-type.js";
import { commandListsOf, componentLists, lookupsLists, resourceUses, type Access } from "./resolve.js";

const mass = Symbol("resolveTest/mass");
const pool = Symbol("resolveTest/pool");
const position = Symbol("resolveTest/position");
const team = Symbol("resolveTest/team");
const level = Symbol("resolveTest/level");
declare module "@adobe/ecs" {
    interface Components {
        [team]: { type: "red" | "blue"; shared: true };
        [level]: { type: number; shared: true };
        [mass]: { type: number };
        [position]: { type: number };
        [pool]: { type: ReadonlyMap<string, number> };
    }
}
const access = (lookup: Access["lookup"]): Access => ({ components: null, resources: null, lookup, up: null, at: "a test" });

describe("lookupsLists", () => {
    it("takes a lookup whose rows the build didn't follow as reading everything it requires", () => {
        expect(lookupsLists("System \"s\"", { others: { query: Query.create({ with: [mass, position] }) } }, access({ others: null }))).toEqual({ others: { read: [mass, position] } });
    });
    it("takes an index lookup whose rows the build didn't follow as reading each component its index holds once, a key its `with` lists too", () => {
        const byMass = createIndex({ key: [mass], query: Query.create({ with: [mass, position] }) });
        expect(lookupsLists("System \"s\"", { heavy: { index: byMass } }, access({ heavy: null }))).toEqual({ heavy: { index: byMass, read: [mass, position] } });
    });
    it("takes a lookup the body never used as reading nothing, and one it followed as reading what it read", () => {
        expect(lookupsLists("System \"s\"", { others: { query: Query.create({ with: [mass, position] }) } }, access({}))).toEqual({ others: { has: [mass, position] } });
        expect(lookupsLists("System \"s\"", { others: { query: Query.create({ with: [mass, position] }) } }, access({ others: [position] }))).toEqual({ others: { read: [position], has: [mass] } });
    });
});

describe("componentLists", () => {
    it("takes a row the build didn't follow as writing every member, its added and changed filters' included", () => {
        expect(componentLists("System \"s\"", { query: Query.create({ with: [mass] }), changed: [position] }, null, false)).toEqual({ write: [mass, position], changed: [position] });
    });
    it("takes an observer's row the build didn't follow as reading every member, writing none", () => {
        expect(componentLists("System \"s\"", { query: Query.create({ with: [mass] }), changed: [position] }, null, true)).toEqual({ read: [mass, position], changed: [position] });
    });
    it("lists optional components apart, reading and writing them as the body does, or as members when unfollowed", () => {
        const used = { read: [position], write: [mass] };
        expect(componentLists("System \"s\"", { query: Query.create({ with: [mass] }), optional: [position] }, used, false)).toEqual({ read: [position], write: [mass], optional: [position] });
        expect(componentLists("System \"s\"", { query: Query.create({ with: [mass] }), optional: [position] }, null, false)).toEqual({ write: [mass, position], optional: [position] });
        expect(componentLists("System \"s\"", { query: Query.create({ with: [mass] }), optional: [mass, position] }, used, false)).toEqual({ read: [position], write: [mass], optional: [position] });
    });
});

describe("componentLists and lookupsLists with a query", () => {
    /** Calls as an untyped caller would, bypassing the types' checks. */
    const untyped = (components: object): unknown => Reflect.apply(componentLists, undefined, ["System \"s\"", components, null, false]);
    it("requires what the query's where names, and takes its values and the filter's predicates as one where", () => {
        const predicate = (value: number): boolean => value > 1;
        const lists = componentLists("System \"s\"", { query: Query.create({ with: [mass], not: [position], where: { [team]: "red" } }), filter: { [level]: predicate } }, null, true);
        expect(lists).toEqual({ read: [mass, team], has: [level], not: [position], where: { [team]: "red", [level]: predicate } });
    });
    it("throws for a component in both its query's where and its filter", () => {
        expect(() => componentLists("System \"s\"", { query: Query.create({ where: { [team]: "red" } }), filter: { [team]: () => true } }, null, false)).toThrow(`System "s" names "resolveTest/team" in both its query's where and its filter`);
    });
    it("throws for a row query or a value no Query function made", () => {
        expect(() => untyped({ query: Query.create({ where: { [mass]: { ">": 1 } } }) })).toThrow(`System "s" takes an archetype query`);
        expect(() => untyped({ query: { with: [mass] } })).toThrow(`System "s": query is a value Query.create or Query.and returned`);
    });
    it("takes a lookup's query's where, whose components it requires", () => {
        expect(lookupsLists("System \"s\"", { others: { query: Query.create({ with: [mass], where: { [team]: "red" } }) } }, access({ others: [mass] })))
            .toEqual({ others: { read: [mass], has: [team], where: { [team]: "red" } } });
    });
});

describe("resourceUses", () => {
    const changing = (key: symbol): Access => ({ components: { read: [key], write: [], mutate: [key] }, resources: { read: [], write: [], reduce: [] }, lookup: null, up: null, at: "a test" });
    it("rejects a change inside a data value, given as a copy, and takes one inside an object as a read", () => {
        expect(() => resourceUses("System \"s\"", changing(mass), undefined)).toThrow(`changes something inside its row's "resolveTest/mass", a value given as a copy`);
        expect(() => resourceUses("System \"s\"", changing(pool), undefined)).not.toThrow();
    });
});

describe("commandListsOf", () => {
    const commanding = (commands: () => unknown): Access => ({ components: null, resources: null, lookup: null, up: null, commands, at: "a test" });
    it("reads what the commands name at the first call, once", () => {
        let reads = 0;
        const lists = commandListsOf("System \"s\"", commanding(() => { reads++; return { spawn: [[mass, position]], add: [mass], remove: [], despawn: false }; }));
        expect(reads).toBe(0);
        expect([lists(), lists(), reads]).toEqual([{ spawn: [mass, position], add: [mass] }, { spawn: [mass, position], add: [mass] }, 1]);
    });
    it("names the system and the declaration its commands name before it's initialized", () => {
        for (const message of ["Cannot access 'standard' before initialization", "can't access lexical declaration 'standard' before initialization"]) {
            const lists = commandListsOf("System \"s\"", commanding(() => { throw new ReferenceError(message); }));
            expect(lists).toThrow(`System "s" names "standard" in its commands before it's initialized: declare it above the system.`);
        }
    });
});
