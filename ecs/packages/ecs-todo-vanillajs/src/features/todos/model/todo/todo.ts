// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype } from "@adobe/ecs";
import type { components } from "./components.js";

/** A todo: its label, whether it's done, and where it sits in the list. */
export type Todo = Archetype.Row<typeof components>;
export * as Todo from "./index.js";
