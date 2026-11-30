// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * A port on a box's border, `left` an input, `right` an output, styled as the end it serves, null for a bundled one,
 * and the indexes of the links through it.
 */
export type BoundaryPort<Style> = {
    readonly box: string;
    readonly side: "left" | "right";
    readonly x: number;
    readonly y: number;
    readonly style: Style | null;
    readonly links: readonly number[];
};
