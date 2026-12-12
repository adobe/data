// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Index } from "@adobe/ecs";
import { components } from "./components.js";
import { parent } from "../component.parent.js";

/** The voxels of a model, `lookup(model)`, or of every model, `lookup()`. */
export const all = Index.create({ key: [parent], sorted: true, with: [...components] });
