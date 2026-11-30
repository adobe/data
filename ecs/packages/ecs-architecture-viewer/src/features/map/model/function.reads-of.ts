// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../model/index.js";

/** What a system reads: the data it reads and the indexes it looks up. */
export const readsOf = (system: MapNode): readonly string[] => [...system.reads ?? [], ...(system.lookups ?? []).map(lookup => lookup.index)];
