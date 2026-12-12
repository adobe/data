// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype } from "@adobe/ecs";
import type { components } from "./components.js";

/** The row of what a selected face spawns with: the model it's a face of, its `parent`, too. */
export type SelectedFace = Archetype.Row<typeof components>;
export * as SelectedFace from "./index.js";
