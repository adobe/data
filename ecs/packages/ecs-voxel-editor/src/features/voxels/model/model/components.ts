// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype } from "@adobe/ecs";
import { model } from "../component.model.js";
import { modelName } from "../component.model-name.js";
import { scale } from "../component.scale.js";
import { size } from "../component.size.js";

/** What a model spawns with; a referenced one has its `source` too. */
export const components = [model, modelName, size, scale] as const satisfies Archetype;
