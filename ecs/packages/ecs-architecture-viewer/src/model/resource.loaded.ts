// © 2026 Adobe. MIT License. See /LICENSE for details.

/** The document the world holds as nodes: its app's name, its source folder's path and its root's id; null before one is loaded. */
export const loaded = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [loaded]: { type: { readonly name: string; readonly source?: string; readonly root: string } | null; default: null; thread: "main" };
    }
}
