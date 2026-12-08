// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype } from "@adobe/ecs";
import type { components } from "./components.js";

/** The row of what a model spawns with; a referenced one has its `source` too. */
export type Model = Archetype.Row<typeof components>;
export * as Model from "./index.js";
