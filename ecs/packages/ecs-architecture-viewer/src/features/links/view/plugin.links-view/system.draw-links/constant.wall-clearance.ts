// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * How far outside a module's border links run: half again the step between nested folders' borders, 13 pixels, which
 * `viewer.css` sets as a folder's 4 pixel margin, 8 pixel padding and 1 pixel border. So a link outside a module runs
 * between the dashed borders of the folders around it, not on them.
 */
export const wallClearance = 20;
