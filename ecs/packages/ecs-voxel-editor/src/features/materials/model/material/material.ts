// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype } from "@adobe/ecs";
import type { components } from "./components.js";

/** The row of what a material spawns with. */
export type Material = Archetype.Row<typeof components>;
export * as Material from "./index.js";
