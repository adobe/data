// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Point } from "./type.point.js";

/** A stretch of a link, from an output to an input: inside the box `within`, or outside every box, null. */
export type Segment = { readonly from: Point; readonly to: Point; readonly within: string | null };
