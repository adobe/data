// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype } from "@adobe/ecs";
import type { components } from "./components.js";

/** The row of what a voxel spawns with. */
export type Voxel = Archetype.Row<typeof components>;
export * as Voxel from "./index.js";
