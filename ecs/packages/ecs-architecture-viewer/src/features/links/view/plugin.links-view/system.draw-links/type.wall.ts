// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Box } from "./type.box.js";

/**
 * A wall, a module's border, which links cross only at its ports; what it holds, `content`, null for none shown; and
 * `midlines`, the box whose sides run halfway across the gutters between them, at the top between its heading and its
 * content: the lines links inside it run on along its sides.
 */
export type Wall = { readonly border: Box; readonly content: Box | null; readonly midlines: Box };
