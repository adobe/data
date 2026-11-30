// © 2026 Adobe. MIT License. See /LICENSE for details.
import { crossingsAmong } from "./function.crossings-among.js";
import { shapeOf } from "./function.shape-of.js";
import type { Point } from "./type.point.js";

/**
 * How many times the links `among`, or all of `links` where not given, cross links of other nets: a run down crossing
 * a run across strictly inside both, so links of one net touching, and links meeting at a port or an end, don't count.
 * A pair of links among `among` is counted once.
 */
export const crossingsOf = (links: readonly { readonly points: readonly Point[]; readonly net: string }[], among?: readonly number[]): number =>
    crossingsAmong(links.map(link => shapeOf(link.points)), links.map(link => link.net), among ?? links.map((_, index) => index));
