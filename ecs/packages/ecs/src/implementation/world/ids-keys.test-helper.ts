// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "../../interface/system/system.js";
import { changes } from "./ids-changes.test-helper.js";

// A module of a key and a changes system, which `ids.test.ts` evaluates again: each evaluation makes new symbols and
// values under the same ids.
export const score = Symbol("score");

declare module "@adobe/ecs" {
    export interface Components {
        [score]: { type: number };
    }
}

export const recording = System.changes({ watch: [score] }, ({ groups }) => {
    for (const group of groups) changes.push(group.added);
});
