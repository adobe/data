// © 2026 Adobe. MIT License. See /LICENSE for details.

/** Takes back every widening of the gaps in `map`. */
export const unwiden = (map: HTMLElement): void => {
    for (const element of map.querySelectorAll<HTMLElement>("[style*='--widen']")) for (const property of widenings) element.style.removeProperty(property);
};

/**
 * The custom properties widening a gap: a folder's padding inside its left, right, top or bottom border; and a folder's
 * margin before or after it in a row of folders, or a folder's or box's above or below it in a column, or the header's below it.
 */
const widenings = ["--widen-left", "--widen-right", "--widen-top", "--widen-bottom", "--widen-before", "--widen-after", "--widen-above", "--widen-below"] as const;
