// © 2026 Adobe. MIT License. See /LICENSE for details.

/** A node's place in its document's list of nodes, which lists a folder's or element's parts in the order the source has them. */
export const sequence = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [sequence]: { type: number };
    }
}
