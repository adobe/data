// © 2026 Adobe. MIT License. See /LICENSE for details.
import { createECS } from "@adobe/data/old-ecs";
import { Store } from "@adobe/data/ecs";
import { F32, True, U32 } from "@adobe/data/schema";
import type { ParticleMove } from "../particle-move.js";
import { kernelAllocator, kernels } from "./wasm.js";

const components = {
    color: U32.schema, enabled: True.schema, mass: F32.schema,
    positionX: F32.schema, positionY: F32.schema, positionZ: F32.schema,
    velocityX: F32.schema, velocityY: F32.schema, velocityZ: F32.schema,
    visible: True.schema,
};
const scalars = ["color", "mass", "positionX", "positionY", "positionZ", "velocityX", "velocityY", "velocityZ"] as const;
/** Archetype `k` holds particles `i` with `i % 4 === k`: visible and enabled, visible, enabled, neither. */
const values = (i: number) => ({
    color: 0xff00ff, mass: 10,
    positionX: i + 1, positionY: i + 1, positionZ: i + 1,
    velocityX: -i, velocityY: -i, velocityZ: -i,
});

type Columns<T> = { readonly [K in "positionX" | "positionY" | "positionZ" | "velocityX" | "velocityY" | "velocityZ"]: T };
type Access = { get(index: number): number; set(index: number, value: number): void };

const moveColumns = ({ positionX, positionY, positionZ, velocityX, velocityY, velocityZ }: Columns<Access>, rows: number): void => {
    for (let i = 0; i < rows; i++) {
        positionX.set(i, positionX.get(i) + velocityX.get(i));
        positionY.set(i, positionY.get(i) + velocityY.get(i));
        positionZ.set(i, positionZ.get(i) + velocityZ.get(i));
    }
};

type Mode = "column" | "native" | keyof typeof kernels;

type Native = { [index: number]: number };
const moveNative = ({ positionX, positionY, positionZ, velocityX, velocityY, velocityZ }: Columns<Native>, rows: number): void => {
    for (let i = 0; i < rows; i++) {
        positionX[i] = positionX[i]! + velocityX[i]!;
        positionY[i] = positionY[i]! + velocityY[i]!;
        positionZ[i] = positionZ[i]! + velocityZ[i]!;
    }
};

const moveKernel = (kernel: keyof typeof kernels, { positionX, positionY, positionZ, velocityX, velocityY, velocityZ }: Columns<{ readonly byteOffset: number }>, rows: number): void => {
    const add = kernels[kernel];
    add(positionX.byteOffset, velocityX.byteOffset, rows);
    add(positionY.byteOffset, velocityY.byteOffset, rows);
    add(positionZ.byteOffset, velocityZ.byteOffset, rows);
};

const float32 = (native: unknown): Float32Array => {
    if (!(native instanceof Float32Array)) throw new Error("an F32 column is not a Float32Array");
    return native;
};

const readPositions = (values: number[], { positionX, positionY, positionZ }: Pick<Columns<Access>, "positionX" | "positionY" | "positionZ">, rows: number): void => {
    for (let i = 0; i < rows; i++) values.push(positionX.get(i), positionY.get(i), positionZ.get(i));
};

const createEcs1 = (mode: Mode) => createECS(mode === "column" || mode === "native" ? {} : { allocator: kernelAllocator() }).withComponents(components).withArchetypes({
    VisibleEnabled: ["id", ...scalars, "visible", "enabled"],
    Visible: ["id", ...scalars, "visible"],
    Enabled: ["id", ...scalars, "enabled"],
    Neither: ["id", ...scalars],
});

/** adobe/data's deprecated old-ecs: columns through `get`/`set`, their typed arrays, or a kernel over them in WASM memory. */
export const ecs1 = (options: { mode: Mode }): ParticleMove => {
    let ecs = createEcs1(options.mode);
    return {
        setup: count => {
            ecs = createEcs1(options.mode);
            const { VisibleEnabled, Visible, Enabled, Neither } = ecs.archetypes;
            for (let i = 0; i < count; i++) {
                const k = i % 4;
                if (k === 0) ecs.createEntity(VisibleEnabled, { ...values(i), visible: true, enabled: true });
                else if (k === 1) ecs.createEntity(Visible, { ...values(i), visible: true });
                else if (k === 2) ecs.createEntity(Enabled, { ...values(i), enabled: true });
                else ecs.createEntity(Neither, values(i));
            }
        },
        move: () => {
            for (const { rows, columns } of ecs.getTables(ecs.archetypes.VisibleEnabled, { mode: "write" })) {
                if (options.mode === "column") moveColumns(columns, rows);
                else if (options.mode !== "native") moveKernel(options.mode, {
                    positionX: float32(columns.positionX.native), positionY: float32(columns.positionY.native), positionZ: float32(columns.positionZ.native),
                    velocityX: float32(columns.velocityX.native), velocityY: float32(columns.velocityY.native), velocityZ: float32(columns.velocityZ.native),
                }, rows);
                else moveNative({
                    positionX: columns.positionX.native!, positionY: columns.positionY.native!, positionZ: columns.positionZ.native!,
                    velocityX: columns.velocityX.native!, velocityY: columns.velocityY.native!, velocityZ: columns.velocityZ.native!,
                }, rows);
            }
        },
        positions: () => {
            const result: number[] = [];
            for (const { rows, columns } of ecs.getTables(ecs.archetypes.VisibleEnabled, { mode: "read" })) readPositions(result, columns, rows);
            return result;
        },
    };
};

const storeSchema = Store.Schema.create({
    components,
    archetypes: {
        VisibleEnabled: [...scalars, "visible", "enabled"],
        Visible: [...scalars, "visible"],
        Enabled: [...scalars, "enabled"],
        Neither: [...scalars],
    },
});
const moving = ["positionX", "positionY", "positionZ", "velocityX", "velocityY", "velocityZ", "visible", "enabled"] as const;

/** adobe/data's ECS store, without transactions: columns through `get`/`set`, their typed arrays, or a kernel over them in WASM memory. */
export const ecs2 = (options: { mode: Mode }): ParticleMove => {
    const create = () => options.mode === "column" || options.mode === "native" ? Store.create(storeSchema) : Store.create(storeSchema, { allocator: kernelAllocator() });
    let store = create();
    return {
        setup: count => {
            store = create();
            const { VisibleEnabled, Visible, Enabled, Neither } = store.archetypes;
            for (let i = 0; i < count; i++) {
                const k = i % 4;
                if (k === 0) VisibleEnabled.insert({ ...values(i), visible: true, enabled: true });
                else if (k === 1) Visible.insert({ ...values(i), visible: true });
                else if (k === 2) Enabled.insert({ ...values(i), enabled: true });
                else Neither.insert(values(i));
            }
        },
        move: () => {
            for (const { columns, rowCount } of store.queryArchetypes(moving)) {
                if (options.mode === "column") moveColumns(columns, rowCount);
                else if (options.mode !== "native") moveKernel(options.mode, {
                    positionX: columns.positionX.getTypedArray(), positionY: columns.positionY.getTypedArray(), positionZ: columns.positionZ.getTypedArray(),
                    velocityX: columns.velocityX.getTypedArray(), velocityY: columns.velocityY.getTypedArray(), velocityZ: columns.velocityZ.getTypedArray(),
                }, rowCount);
                else moveNative({
                    positionX: columns.positionX.getTypedArray(), positionY: columns.positionY.getTypedArray(), positionZ: columns.positionZ.getTypedArray(),
                    velocityX: columns.velocityX.getTypedArray(), velocityY: columns.velocityY.getTypedArray(), velocityZ: columns.velocityZ.getTypedArray(),
                }, rowCount);
            }
        },
        positions: () => {
            const result: number[] = [];
            for (const { columns, rowCount } of store.queryArchetypes(moving)) readPositions(result, columns, rowCount);
            return result;
        },
    };
};
