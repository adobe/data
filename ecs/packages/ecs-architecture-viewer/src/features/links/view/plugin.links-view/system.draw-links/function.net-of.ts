// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Point } from "./type.point.js";

/**
 * The net a link is in: links of one kind from one source port share it, and so share a track along their common
 * trunk; links of different kinds, or from different ports, never do.
 */
export const netOf = (link: { readonly kind: string; readonly points: readonly Point[] }): string => {
    const source = link.points[0];
    return `${link.kind} ${source?.x ?? ""},${source?.y ?? ""}`;
};
