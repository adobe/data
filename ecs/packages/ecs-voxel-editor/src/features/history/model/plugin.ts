// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Plugin } from "@adobe/ecs";
import { recordHistory } from "./plugin/system.record-history.js";

/** Records the voxels' and selection's changes as they happen, on the tick after each, for `undo` and `redo`. */
export const plugin: Plugin = {
    systems: [recordHistory],
};
