// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Index } from "@adobe/ecs";
import { components } from "./components.js";

/** Every material, in the order they were spawned. */
export const all = Index.create({ key: [], with: [...components] });
