// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Index } from "@adobe/ecs";

/** A chapter of the guide. */
export const chapter = Symbol();
/** Its place in the guide's order. */
export const chapterOrder = Symbol();
/** Its address: its title's anchor, as `resources`. */
export const slug = Symbol();
export const title = Symbol();
/** The part of the guide it's in, empty for one before the index's first part. */
export const part = Symbol();
/** The package it's a chapter of, whose examples its files are. */
export const owner = Symbol();
/** Its prose, as HTML. */
export const prose = Symbol();
/** The chapter the page shows: one at a time. */
export const shown = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [chapter]: { type: true };
        [chapterOrder]: { type: number };
        [slug]: { type: string };
        [title]: { type: string };
        [part]: { type: string };
        [owner]: { type: string };
        [prose]: { type: string };
        [shown]: { type: true };
    }
}

export const Chapter = [chapter, chapterOrder, slug, title, part, owner, prose] as const;

/** Every chapter, in the guide's order. */
export const inOrder = Index.create({ key: [chapterOrder], sorted: true, with: [chapter, slug, title, part] });
