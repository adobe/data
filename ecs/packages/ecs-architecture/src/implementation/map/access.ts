// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ESTree } from 'vite';

/**
 * What a system's body reads, writes, adds and removes, by the module-scope names of the keys and lists of keys it uses,
 * and whether it despawns entities.
 */
export type Used = {
    readonly read: readonly string[];
    readonly write: readonly string[];
    readonly add: readonly string[];
    readonly remove: readonly string[];
    readonly despawns: boolean;
};

/**
 * What the system a `System.<factory>(...)` call in `program` creates uses, as the build infers it; undefined where it
 * can't tell, as for a group.
 */
export type AccessOf = (program: ESTree.Program, call: ESTree.CallExpression, factory: string) => Used | undefined;
