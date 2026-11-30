// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Box } from "./type.box.js";

/**
 * Where links run alongside borders: the lines down (`xs`) and across (`ys`) at the clearances they keep, of them the
 * `midlines` across the gaps between borders stacked close, and the areas runs across (`horizontal`) and down
 * (`vertical`) keep out of, strictly between their sides.
 */
export type Clearances = {
    readonly xs: readonly number[]; readonly ys: readonly number[]; readonly midlines: readonly number[];
    readonly horizontal: readonly Box[]; readonly vertical: readonly Box[];
};
