// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ParticleMove } from "./particle-move.js";
import { immutable, vanilla } from "./implementations/objects.js";
import { horizon } from "./implementations/horizon.js";
import { mobx } from "./implementations/mobx.js";
import { redux, reduxToolkit } from "./implementations/redux.js";
import { ecs1, ecs2 } from "./implementations/data-ecs.js";
import { ecs } from "./implementations/ecs.js";
import { baseline } from "./implementations/wasm.js";

export const implementations: Record<string, () => ParticleMove> = {
    "baseline js": () => baseline({ mode: "js" }),
    "baseline wasm": () => baseline({ mode: "wasm" }),
    "baseline wasm simd": () => baseline({ mode: "wasm simd" }),
    "baseline wasm simd unrolled": () => baseline({ mode: "wasm simd unrolled" }),
    "objects": () => vanilla({ shuffled: false }),
    "objects shuffled": () => vanilla({ shuffled: true }),
    "immutable objects": () => immutable({ shuffled: false }),
    "immutable objects shuffled": () => immutable({ shuffled: true }),
    "horizon simulated": () => horizon(),
    "mobx": () => mobx({ shuffled: false }),
    "mobx shuffled": () => mobx({ shuffled: true }),
    "redux": () => redux(),
    "redux toolkit": () => reduxToolkit(),
    "data old-ecs column": () => ecs1({ mode: "column" }),
    "data old-ecs native": () => ecs1({ mode: "native" }),
    "data old-ecs wasm": () => ecs1({ mode: "wasm" }),
    "data old-ecs wasm simd": () => ecs1({ mode: "wasm simd" }),
    "data old-ecs wasm simd unrolled": () => ecs1({ mode: "wasm simd unrolled" }),
    "data ecs column": () => ecs2({ mode: "column" }),
    "data ecs native": () => ecs2({ mode: "native" }),
    "data ecs wasm": () => ecs2({ mode: "wasm" }),
    "data ecs wasm simd": () => ecs2({ mode: "wasm simd" }),
    "data ecs wasm simd unrolled": () => ecs2({ mode: "wasm simd unrolled" }),
    "ecs row system": () => ecs({ mode: "rows" }),
    "ecs kernel js": () => ecs({ mode: "js" }),
    "ecs kernel wasm": () => ecs({ mode: "wasm" }),
    ...Object.fromEntries(Array.from({ length: navigator.hardwareConcurrency - 1 }, (_, i) => [
        `ecs kernel wasm ${i + 2} threads`, () => ecs({ mode: "wasm", workers: i + 1 }),
    ])),
};
