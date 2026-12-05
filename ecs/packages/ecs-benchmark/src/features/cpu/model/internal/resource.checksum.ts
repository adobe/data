// © 2026 Adobe. MIT License. See /LICENSE for details.
/** The sum of the values the gets read, one field of each component, so each get is used, as the suite's `benchmark::DoNotOptimize` makes it. */
export const checksum = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [checksum]: { type: number; reduce: "+" };
    }
}
