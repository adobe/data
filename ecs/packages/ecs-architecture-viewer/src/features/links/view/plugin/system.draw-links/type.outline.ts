// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Box } from "./type.box.js";

/** A box's outline links run alongside, what it is, and the element showing it. */
export type Outline = { readonly box: Box; readonly kind: "box" | "wall" | "border"; readonly element: Element | null };
