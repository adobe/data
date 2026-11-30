// © 2026 Adobe. MIT License. See /LICENSE for details.

/** The document the world holds as nodes: its app's name, its template of links to the source and its root's id; null before one is loaded. */
export const loaded = Symbol();

declare module "@adobe/ecs" {
    interface Resources {
        [loaded]: { type: { readonly name: string; readonly links?: { readonly source: string }; readonly root: string } | null; default: null; thread: "main" };
    }
}
