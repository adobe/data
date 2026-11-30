// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Stretch } from "./type.stretch.js";

/** A link's runs across and down, and its bounds. */
export type Shape = { readonly across: readonly Stretch[]; readonly down: readonly Stretch[]; readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };
