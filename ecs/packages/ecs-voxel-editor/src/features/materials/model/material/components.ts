// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype } from "@adobe/ecs";
import { baseColor } from "../component.base-color.js";
import { metallic } from "../component.metallic.js";
import { name } from "../component.name.js";
import { roughness } from "../component.roughness.js";

/** What a material spawns with. */
export const components = [name, baseColor, metallic, roughness] as const satisfies Archetype;
