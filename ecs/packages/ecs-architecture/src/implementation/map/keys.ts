// © 2026 Adobe. MIT License. See /LICENSE for details.
import { bindingOrigin, type Origin } from '../check/systems.js';
import type { Graph } from '../graph.js';
import { walk } from '../syntax.js';

/**
 * The keys, each its declaration by `file#name`, that names bound in a file stand for: a key's `Symbol()` constant
 * itself, or the keys a constant's initializer names, as a list of keys or a query does, two constants deep.
 */
export const keysIn = (graph: Graph) => {
    /** The keys an origin stands for: itself when it's a `Symbol()`, else the keys its initializer names, so far as they go. */
    const keysAt = (origin: Origin, depth: number): string[] => {
        for (const statement of graph.moduleOf(origin.file).program.body) {
            const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
            if (declaration?.type !== 'VariableDeclaration') continue;
            for (const declarator of declaration.declarations) {
                if (declarator.id.type !== 'Identifier' || declarator.id.name !== origin.name || declarator.init === null) continue;
                const init = declarator.init;
                if (init.type === 'CallExpression' && init.callee.type === 'Identifier' && init.callee.name === 'Symbol') return [`${origin.file}#${origin.name}`];
                if (depth === 0) return [];
                const names = new Set<string>();
                walk(graph.moduleOf(origin.file), node => { if (node.type === 'Identifier' && node !== declarator.id) names.add(node.name); }, init);
                return [...names].flatMap(each => keysNamed(origin.file, each, depth - 1));
            }
        }
        return [];
    };
    const keysNamed = (file: string, local: string, depth: number): string[] => {
        const origin = bindingOrigin(graph, file, local);
        return origin === undefined ? [] : keysAt(origin, depth);
    };
    return (file: string) => (names: readonly string[]): string[] => [...new Set(names.flatMap(each => keysNamed(file, each, 2)))];
};
