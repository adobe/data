// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Index } from "@adobe/ecs";
import { components } from "./components.js";

/** Every model, in the order they were made. */
export const all = Index.create({ key: [], with: [...components] });
