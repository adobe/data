// © 2026 Adobe. MIT License. See /LICENSE for details.

/** Where a link leaves or enters a port, and its way out of it: -1 to the left, 1 to the right. */
export type End = { readonly x: number; readonly y: number; readonly side: -1 | 1 };
