// © 2026 Adobe. MIT License. See /LICENSE for details.
import { borderClearance } from "./constant.border-clearance.js";
import { margin } from "./constant.margin.js";
import { wallClearance } from "./constant.wall-clearance.js";
import type { Box } from "./type.box.js";
import type { Face } from "./type.face.js";

/**
 * The faces of what links run alongside, each owned by the index of its outline: a `box`'s outer sides, `margin` off;
 * a `wall`'s, `wallClearance` off outside, reaching as far past its corners, and `margin` off inside; and a dashed
 * `border`'s, `borderClearance` off both sides. Boxes' and walls' faces pair across narrow gaps; dashed borders' don't.
 */
export const facesOf = (outlines: readonly { readonly box: Box; readonly kind: "box" | "wall" | "border" }[]): Face[] => outlines.flatMap(({ box, kind }, owner) => {
    const faces: Face[] = [];
    for (const vertical of [true, false]) {
        const add = (inner: boolean, clearance: number, pairs: boolean, reach: number): void => {
            const from = (vertical ? box.top : box.left) - reach, to = (vertical ? box.bottom : box.right) + reach;
            const low = vertical ? box.left : box.top, high = vertical ? box.right : box.bottom;
            faces.push(
                { vertical, line: low, from, to, facing: inner ? 1 : -1, clearance, pairs, owner, inner },
                { vertical, line: high, from, to, facing: inner ? -1 : 1, clearance, pairs, owner, inner },
            );
        };
        if (kind === "box") add(false, margin, true, 0);
        else if (kind === "wall") {
            add(false, wallClearance, true, wallClearance);
            add(true, margin, true, 0);
        }
        else {
            add(false, borderClearance, false, 0);
            add(true, borderClearance, false, 0);
        }
    }
    return faces;
});
