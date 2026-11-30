// © 2026 Adobe. MIT License. See /LICENSE for details.
import * as assembly from "#assembly";
import { createWasmMemoryAllocator } from "@adobe/data/cache";
import { isEnabled, isVisible, type ParticleMove } from "../particle-move.js";

/** An AssemblyScript kernel adding `length` f32s at `b` into those at `a`, in place. */
export type Kernel = (a: number, b: number, length: number) => void;

export const kernels = {
    "wasm": assembly.addF32Arrays,
    "wasm simd": assembly.addF32ArraysSimd4,
    "wasm simd unrolled": assembly.addF32ArraysSimd4Unrolled,
} satisfies Record<string, Kernel>;

/** An allocator placing columns in the kernels' memory, so a column's byte offset is its pointer. */
export const kernelAllocator = () => createWasmMemoryAllocator(assembly.memory);

const axes = 3;

/**
 * The floor: only the visible and enabled particles, as six packed f32 arrays in the kernels' memory, with no store
 * around them. `js` loops over them; the kernels add each velocity array into its position array.
 */
export const baseline = (options: { mode: "js" | keyof typeof kernels }): ParticleMove => {
    let positions: Float32Array[] = [];
    let velocities: Float32Array[] = [];
    let moving = 0;
    return {
        setup: count => {
            const values: number[] = [];
            for (let i = 0; i < count; i++) if (isVisible(i) && isEnabled(i)) values.push(i);
            moving = values.length;
            const allocator = kernelAllocator();
            const allocated = Array.from({ length: 2 * axes }, () => allocator.allocate(Float32Array, moving));
            const arrays = allocated.map(array => allocator.refresh(array));
            positions = arrays.slice(0, axes);
            velocities = arrays.slice(axes);
            for (let k = 0; k < moving; k++) {
                const i = values[k]!;
                for (let axis = 0; axis < axes; axis++) {
                    positions[axis]![k] = i + 1;
                    velocities[axis]![k] = -i;
                }
            }
        },
        move: () => {
            if (options.mode === "js") {
                for (let axis = 0; axis < axes; axis++) {
                    const position = positions[axis]!;
                    const velocity = velocities[axis]!;
                    for (let i = 0; i < moving; i++) position[i] = position[i]! + velocity[i]!;
                }
            } else {
                const kernel = kernels[options.mode];
                for (let axis = 0; axis < axes; axis++) kernel(positions[axis]!.byteOffset, velocities[axis]!.byteOffset, moving);
            }
        },
        positions: () => {
            const result: number[] = [];
            for (let i = 0; i < moving; i++) for (let axis = 0; axis < axes; axis++) result.push(positions[axis]![i]!);
            return result;
        },
    };
};
