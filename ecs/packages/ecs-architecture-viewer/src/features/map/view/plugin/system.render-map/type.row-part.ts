// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapRow } from "../../../elements/index.js";

/** A part of a row to draw: its text and style, the node it's a place of, if any, and its tooltip. */
export type RowPart = { readonly text: string; readonly style?: MapRow["parts"][number]["style"]; readonly id?: string; readonly title?: string };
