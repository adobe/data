// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * A view of a document, by ids, as `showView` takes it: the folder shown alone, or null for the whole app, the features
 * expanded, the layers closed and the folds toggled, as `toggledFolds` names them.
 */
export type View = { readonly focus: string | null; readonly expanded: readonly string[]; readonly closed: readonly string[]; readonly toggled: readonly string[] };
