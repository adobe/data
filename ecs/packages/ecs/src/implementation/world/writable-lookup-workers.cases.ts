// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import type * as Fixture from "./writable-lookup-workers.fixture.js";

/** Kernels writing through lookups with workers: the cases, over the fixture built for node or from source. */
export const writableLookupWorkersCases = (load: () => Promise<typeof Fixture>) => describe("kernels writing through lookups with workers", () => {
    it.each([[true], [false]])("keep their rows on one thread, writing what they write alone, WASM %s", async wasm => {
        const fixture = await load();
        const alone = await fixture.simulate(0, wasm);
        const three = await fixture.simulate(3, wasm);
        expect(three.rows).toEqual(alone.rows);
        // 200 targets followed, each changed by every round; 100 never followed.
        expect(alone.rows.filter(row => JSON.parse(row)[1] === 5)).toHaveLength(200);
        expect(three.writerTasks).toBe(0);
        expect(three.splitTasks).toBeGreaterThan(0);
    });
});
