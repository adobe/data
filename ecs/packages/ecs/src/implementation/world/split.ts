// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Leaf } from '../../interface/system/leaf.js';
import { lookupWritesOf } from '../../interface/registry/index.js';

/**
 * Whether a system's rows may be split across workers: its declaration's own `split`, which only the implementation
 * gives, or by default unless a lookup of it writes, since rows run apart could write one entity at once.
 */
export const splitOf = (leaf: Leaf): boolean => {
    const declared: unknown = Reflect.get(leaf.declaration, "split");
    if (typeof declared === "boolean") return declared;
    const { lookup } = leaf.declaration;
    for (const name in lookup) if (lookupWritesOf(lookup[name]).length > 0) return false;
    return true;
};
