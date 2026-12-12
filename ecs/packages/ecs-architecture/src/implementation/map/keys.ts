// © 2026 Adobe. MIT License. See /LICENSE for details.
import { chainOrigin, type Origin } from '../check/systems.js';
import type { Graph } from '../graph.js';
import { chainOf, walk, type Node } from '../syntax.js';

/**
 * The keys, each its declaration by `file#name`, that names bound in a file stand for: a key's `Symbol()` constant
 * itself, or the keys a constant's initializer names, as a list of keys or a query does, two constants deep.
 */
export const keysIn = (graph: Graph) => {
    const { keysNamed } = keysOf(graph);
    return (file: string) => (names: readonly string[]): string[] => [...new Set(names.flatMap(each => keysNamed(file, each, 2)))];
};

/**
 * The keys an expression of a file names, as `keysIn` finds them for its names, a member of a namespace or TypeSpace,
 * `Todo.components`, standing for what it names.
 */
export const keysInNode = (graph: Graph) => {
    const { keysAt, keysNamed } = keysOf(graph);
    return (file: string, node: Node): string[] => {
        const module = graph.moduleOf(file);
        const found = new Set<string>();
        const skipped = new Set<Node>();
        walk(module, each => {
            if (skipped.has(each)) return;
            const names = each.type === 'MemberExpression' ? chainOf(each) : null;
            if (names !== null) {
                // A member chain, `Model.Todo.done`, is the key it names; its parts name nothing of their own.
                walk(module, part => { if (part !== each) skipped.add(part); }, each);
                const origin = chainOrigin(graph, file, names);
                if (origin !== undefined) for (const key of keysAt(origin, 2)) found.add(key);
                return;
            }
            if (each.type === 'MemberExpression' && !each.computed) skipped.add(each.property);
            if (each.type === 'Identifier') for (const key of keysNamed(file, each.name, 2)) found.add(key);
        }, node);
        return [...found];
    };
};

const keysOf = (graph: Graph) => {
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
                const members: Origin[] = [];
                const skipped = new Set<Node>();
                const module = graph.moduleOf(origin.file);
                walk(module, node => {
                    if (skipped.has(node) || node === declarator.id) return;
                    const chain = node.type === 'MemberExpression' ? chainOf(node) : null;
                    if (chain !== null) {
                        walk(module, part => { if (part !== node) skipped.add(part); }, node);
                        const member = chainOrigin(graph, origin.file, chain);
                        if (member !== undefined) members.push(member);
                        return;
                    }
                    if (node.type === 'MemberExpression' && !node.computed) skipped.add(node.property);
                    if (node.type === 'Identifier') names.add(node.name);
                }, init);
                return [...[...names].flatMap(each => keysNamed(origin.file, each, depth - 1)), ...members.flatMap(member => keysAt(member, depth - 1))];
            }
        }
        return [];
    };
    /** The keys a name of a file stands for: a binding, or a member chain as the build writes it, `Todo.done`. */
    const keysNamed = (file: string, local: string, depth: number): string[] => {
        const origin = chainOrigin(graph, file, local.split('.'));
        return origin === undefined ? [] : keysAt(origin, depth);
    };
    return { keysAt, keysNamed };
};
