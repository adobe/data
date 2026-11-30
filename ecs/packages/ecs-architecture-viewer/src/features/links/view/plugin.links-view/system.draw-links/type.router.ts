// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Point } from "./type.point.js";

/** A router: the path it finds between two ends, and whether a point is on its grid, as each end must be. */
export type Router = { readonly route: (from: Point, to: Point) => readonly Point[]; readonly covers: (point: Point) => boolean };
