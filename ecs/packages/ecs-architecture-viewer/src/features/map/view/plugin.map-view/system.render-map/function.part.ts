// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { RowPart } from "./type.row-part.js";

/** A part of a row: `text`, in `style`, a place of the node `id` where given. */
export const part = (text: string, style?: RowPart["style"], id?: string): RowPart =>
    ({ text, ...(style === undefined ? {} : { style }), ...(id === undefined ? {} : { id }) });
