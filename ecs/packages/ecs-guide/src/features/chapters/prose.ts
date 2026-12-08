// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Marked } from "marked";

/**
 * A chapter's prose as HTML. A link out of the guide opens with `target="_top"`, in the window rather than the frame
 * the guide may be shown in, where most sites refuse to load.
 */
const markdown = new Marked({
    hooks: { postprocess: html => html.replace(/<a href="(https?:[^"]*)"/g, '<a href="$1" target="_top"') },
});

export const renderProse = (prose: string): string => markdown.parse(prose, { async: false });
