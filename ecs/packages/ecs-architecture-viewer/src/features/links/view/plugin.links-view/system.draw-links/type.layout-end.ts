// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Point } from "./type.point.js";

/**
 * A link's end: the point on its thing's side it joins, the box holding it, if any, whether it's bundled there, hidden
 * in the box or the box folded, the heights at which a link from it reaches the box's border, nearest first, and how a
 * port for it is styled.
 */
export type LayoutEnd<Style> = {
    readonly point: Point; readonly box: string | null; readonly bundled: boolean; readonly lanes: readonly number[]; readonly style: Style;
};
