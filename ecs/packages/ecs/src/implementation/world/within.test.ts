// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { keptWithin } from "./within.js";

// Components 0 to 4: 0 mesh, 1 slot, 2 ready (within slot), 3 loaded (within ready), 4 sprite.
const hosts = [-1, -1, 1, 2, -1];

describe("keptWithin", () => {
    it("keeps a component within its host only while the host is present", () => {
        expect(keptWithin([0, 1, 2], hosts)).toEqual([0, 1, 2]);
        expect(keptWithin([0, 2], hosts)).toEqual([0]);
    });
    it("drops a chain of dependents with their first absent host", () => {
        expect(keptWithin([1, 2, 3, 4], hosts)).toEqual([1, 2, 3, 4]);
        expect(keptWithin([0, 2, 3, 4], hosts)).toEqual([0, 4]);
        expect(keptWithin([1, 3], hosts)).toEqual([1]);
    });
});
