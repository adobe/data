// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { MapNode } from "../../../model/index.js";

/** What an index is built from: the components it's keyed by, in order, then those its query matches with and without. */
export const indexedBy = (index: MapNode): readonly string[] =>
    index.kind === "index" ? [...index.key ?? [], ...index.query?.with ?? [], ...index.query?.not ?? []] : [];
