// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { World } from "@adobe/ecs";

/** A world showing a map, which disposing stops. */
export type MapWith = AsyncDisposable & { readonly world: World };
