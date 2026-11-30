// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { LayoutEnd } from "./type.layout-end.js";

/** A link from its source's output to its target's input. */
export type LayoutLink<Style> = { readonly from: LayoutEnd<Style>; readonly to: LayoutEnd<Style> };
