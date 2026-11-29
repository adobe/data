// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Box } from "./type.box.js";

/** A box links' ends lie in: its border, and the height of its heading. */
export type LayoutBox = { readonly rect: Box; readonly heading: number };
