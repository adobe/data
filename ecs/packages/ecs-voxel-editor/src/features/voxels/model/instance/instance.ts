// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype } from "@adobe/ecs";
import type { components } from "./components.js";

/** The row of what an instance spawns with. */
export type Instance = Archetype.Row<typeof components>;
export * as Instance from "./index.js";
