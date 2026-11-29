// © 2026 Adobe. MIT License. See /LICENSE for details.
import { margin } from "./constant.margin.js";
import type { Box } from "./type.box.js";
import type { Wall } from "./type.wall.js";

/**
 * The wall of a module with `border`, holding `content`, its heading's bottom at `heading`: its midlines halfway
 * across the gutters between them, or, holding nothing shown, `margin` inside its border.
 */
export const wallOf = (border: Box, content: Box | null, heading: number): Wall => ({
    border, content,
    midlines: content === null
        ? { left: border.left + margin, right: border.right - margin, top: border.top + margin, bottom: border.bottom - margin }
        : {
            left: Math.round((border.left + content.left) / 2), right: Math.round((content.right + border.right) / 2),
            top: Math.round((Math.max(border.top, heading) + content.top) / 2), bottom: Math.round((content.bottom + border.bottom) / 2),
        },
});
