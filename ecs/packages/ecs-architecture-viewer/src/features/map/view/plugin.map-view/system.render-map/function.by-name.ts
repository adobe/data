// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../../../model/index.js";

/** By name, ignoring case. */
export const byName = (a: MapNode, b: MapNode): number => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
