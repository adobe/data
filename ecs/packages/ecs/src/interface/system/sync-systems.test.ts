// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "./system.js";
import { Query } from "../query/query-type.js";
import { describe, expect, it } from "vitest";
import { giveAccess, identify } from "../registry/ids.test-helper.js";
import { syncSystemOf } from "../registry/index.js";
import { clock } from "../resources/index.js";

const node = Symbol("typesSyncSystemTest/node");
const label = Symbol("typesSyncSystemTest/label");
const total = Symbol("typesSyncSystemTest/total");
const time = Symbol("typesSyncSystemTest/time");
const mark = Symbol("typesSyncSystemTest/mark");
const page = Symbol("typesSyncSystemTest/page");
const tags = Symbol("typesSyncSystemTest/tags");
const shard = Symbol("typesSyncSystemTest/shard");

declare module "@adobe/ecs" {
    export interface Components {
        [node]: { type: HTMLElement; thread: "main" };
        [label]: { type: string };
        [mark]: { type: true };
        [tags]: { type: readonly string[] };
        [shard]: { type: number; shared: true };
    }
    export interface Resources {
        [total]: { type: number; reduce: "+" };
        [time]: { type: number };
        [page]: { type: Document | null; thread: "main" };
    }
}


/** Declares as an untyped caller would, bypassing the types' checks, its body using what `uses` says, as the build would infer. */
const untyped = (constructor: (...parameters: never[]) => unknown, declaration: object, uses: Parameters<typeof giveAccess>[1] = {}): unknown =>
    Reflect.apply(constructor, undefined, [giveAccess(declaration, uses), () => {}]);

describe("System.exited and System.changes", () => {
    it("return the one declared already under an id when declared again, with its new body, and reject its id with another declaration", () => {
        const release = System.exited(identify({ query: Query.create({ with: [node] }) }, "f.ts#release"), () => {});
        const body = (): void => {};
        // A body the build doesn't see is given what it uses.
        expect(System.exited(giveAccess(identify({ query: Query.create({ with: [node] }) }, "f.ts#release")), body)).toBe(release);
        const found = syncSystemOf(release);
        expect(found?.kind === "exited" ? found.body : null).toBe(body);
        expect(() => System.exited(identify({ query: Query.create({ with: [label] }) }, "f.ts#release"), () => {})).toThrow("reload the page");
        expect(() => System.changes(identify({}, "f.ts#release"), () => {})).toThrow("its id is an exited system's");
    });
    it("reject a body writing its row, which holds the values from before", () => {
        expect(() => untyped(System.exited, { query: Query.create({ with: [label] }) }, { write: [label] })).toThrow("which is read-only");
    });
    it("keep systems of one label apart", () => {
        const twin = (): System<never> => System.changes({ watch: [label] }, () => {});
        const [first, second] = [twin(), twin()];
        expect(second).not.toBe(first);
        expect([first.name, second.name]).toEqual(["twin", "twin"]);
    });
    it("reject before and after naming what isn't a changes, exited or entered system, for untyped callers", () => {
        const tick = System.create({}, () => {});
        const late = System.exited({ query: Query.create({ with: [label] }) }, () => {});
        System.exited({ query: Query.create({ with: [label] }), before: [late] }, () => {});
        expect(() => untyped(System.exited, { query: Query.create({ with: [label] }), after: [tick] }, { read: [label] }))
            .toThrow(`is ordered with "tick", which isn't a changes, exited or entered system; those are ordered only with each other.`);
        expect(() => untyped(System.changes, { watch: [label], before: [tick] }))
            .toThrow(`is ordered with "tick", which isn't a changes, exited or entered system`);
        expect(() => Reflect.apply(System.create, undefined, [giveAccess({ after: [late] }), () => {}]))
            .toThrow(`is ordered with "late", a changes, exited or entered system; those run in sync points and are ordered only with each other.`);
        expect(() => Reflect.apply(System.create, undefined, [{ systems: [tick], during: [late] }]))
            .toThrow(`is ordered with "late", a changes, exited or entered system`);
    });
    it("reject what types reject, for untyped callers", () => {
        expect(() => untyped(System.exited, { query: Query.create({}) }, { resources: { write: [clock] } })).toThrow(`writes "clock", which only the world writes`);
        expect(() => untyped(System.exited, { query: Query.create({}) }, { resources: { write: [total] } })).toThrow("which is reduced");
        expect(() => untyped(System.exited, { query: Query.create({}) }, { resources: { reduce: [total] } })).toThrow("only systems contribute to a reduction");
        expect(() => untyped(System.exited, { query: Query.create({ with: [node, tags] }) }, { read: [node, tags] })).toThrow('uses "typesSyncSystemTest/node" on "main" and "typesSyncSystemTest/tags" on "world"');
        expect(() => untyped(System.changes, { name: "unregistered", watch: [Symbol("typesSyncSystemTest/unregistered")] })).toThrow("which isn't a registered component, resource or trait");
        expect(() => untyped(System.changes, { watch: { components: [time], resources: [] } })).toThrow(`watches "typesSyncSystemTest/time" among its components, which isn't a registered component or trait`);
        expect(() => untyped(System.changes, { watch: { components: true, resources: [label] } })).toThrow(`watches "typesSyncSystemTest/label" among its resources, which isn't a registered resource or trait`);
        expect(() => untyped(System.exited, { query: Reflect.apply(Query.create, undefined, [{ with: [time] }]) })).toThrow(`Query has "typesSyncSystemTest/time", which isn't a registered component`);
        expect(() => untyped(System.exited, { query: Query.create({ where: { [shard]: { ">": 1 } } }) })).toThrow(`takes an archetype query, whose where gives only shared components whole values; this one matches rows.`);
        expect(() => untyped(System.exited, { query: Query.create({ with: [label] }), lookup: { others: { query: { kind: "archetype", with: [], not: [Symbol("typesSyncSystemTest/unregistered")], where: {} } } } }, { read: [label] })).toThrow("which isn't a registered component");
    });
    it("resolve a query's where, whose components the row reads", () => {
        const where = { [shard]: 1 };
        for (const constructor of [System.exited, System.entered]) {
            const found = syncSystemOf(Reflect.apply(constructor, undefined, [giveAccess({ query: Query.create({ with: [label], where }) }, { read: [label] }), () => {}]));
            expect(found?.kind === "changes" ? null : found?.declaration.components).toEqual({ read: [label], has: [shard], where });
        }
    });
    it("reject an entered system reading another thread's objects, or writing its row, or a query of rows", () => {
        expect(() => untyped(System.entered, { query: Query.create({ with: [node] }) }, { read: [node] }))
            .toThrow(`reads objects on thread "main"; an entered system runs on the world's thread, and joined threads don't run entered systems yet.`);
        expect(() => untyped(System.entered, { query: Query.create({ with: [label] }) }, { write: [label] }))
            .toThrow("which is read-only: write it with commands, which apply at the next sync point.");
        expect(() => untyped(System.entered, { query: Query.create({ where: { [shard]: { ">": 1 } } }) })).toThrow("takes an archetype query");
        // Requiring another thread's objects without reading them places nothing.
        const required = System.entered({ query: Query.create({ with: [node] }) }, () => {});
        expect(syncSystemOf(required)?.kind).toBe("entered");
    });
    it("reject resource writes and lookups in an exited system on another thread than the world's, and a changes system watching or reading another thread's values", () => {
        expect(() => untyped(System.exited, { query: Query.create({ with: [node] }) }, { read: [node], resources: { write: [time] } }))
            .toThrow(`runs on thread "main" and writes resources; one on another thread than the world's runs after the sync point, so it writes none.`);
        expect(() => untyped(System.exited, { query: Query.create({ with: [tags] }) }, { read: [tags], resources: { write: [page] } }))
            .toThrow('uses "typesSyncSystemTest/tags" on "world" and "typesSyncSystemTest/page" on "main"');
        expect(() => untyped(System.exited, { query: Query.create({ with: [node] }), lookup: { labels: { query: Query.create({ with: [mark] }) } } }, { read: [node], lookup: { labels: [mark] } }))
            .toThrow(`runs on thread "main" and looks up other entities; one on another thread than the world's runs after the sync point, so it looks up none.`);
        expect(() => untyped(System.changes, { name: "saveNodes", watch: [node] }))
            .toThrow(`watches or reads values on thread "main"; a changes system runs on the world's thread, in the sync point.`);
        expect(() => untyped(System.changes, { watch: [tags] }, { resources: { read: [page] } }))
            .toThrow('uses "typesSyncSystemTest/tags" on "world" and "typesSyncSystemTest/page" on "main"');
        expect(() => untyped(System.changes, {}, { resources: { read: [page] } }))
            .toThrow(`watches or reads values on thread "main"; a changes system runs on the world's thread, in the sync point.`);
        expect(() => untyped(System.changes, { name: "savePage", watch: [page] }))
            .toThrow(`watches or reads values on thread "main"; a changes system runs on the world's thread, in the sync point.`);
        // Reading another thread's values, without writing or looking up, it's created.
        const detach = System.exited({ query: Query.create({ with: [node] }) }, row => { void row[node]; });
        expect(syncSystemOf(detach)?.kind).toBe("exited");
    });
});

describe("labels", () => {
    it("are the bindings of their ids, or else their kinds numbered", () => {
        const release = System.exited(identify({ query: Query.create({ with: [node] }) }, "sync-systems.ts#release"), () => {});
        expect(release.name).toBe("release");
        // Made in an expression no binding names, so the build labels them by nothing.
        const [changes] = [System.changes({ watch: [label] }, () => {})];
        expect(changes.name.replace(/#\d+$/, "#n")).toBe("system #n");
    });
});
