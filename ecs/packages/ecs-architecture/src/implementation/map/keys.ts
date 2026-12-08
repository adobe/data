// © 2026 Adobe. MIT License. See /LICENSE for details.
import { bindingOrigin, memberOrigin, type Origin } from '../check/systems.js';
import type { Graph } from '../graph.js';
import { walk, type Node } from '../syntax.js';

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
            if (each.type === 'MemberExpression' && !each.computed && each.object.type === 'Identifier' && each.property.type === 'Identifier') {
                const origin = memberOrigin(graph, file, each.object.name, each.property.name);
                if (origin !== undefined) {
                    for (const key of keysAt(origin, 2)) found.add(key);
                    skipped.add(each.object).add(each.property);
                    return;
                }
                skipped.add(each.property);
                return;
            }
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
                walk(graph.moduleOf(origin.file), node => {
                    if (skipped.has(node) || node === declarator.id) return;
                    if (node.type === 'MemberExpression' && !node.computed && node.object.type === 'Identifier' && node.property.type === 'Identifier') {
                        const member = memberOrigin(graph, origin.file, node.object.name, node.property.name);
                        if (member !== undefined) members.push(member);
                        skipped.add(node.object).add(node.property);
                        return;
                    }
                    if (node.type === 'Identifier') names.add(node.name);
                }, init);
                return [...[...names].flatMap(each => keysNamed(origin.file, each, depth - 1)), ...members.flatMap(member => keysAt(member, depth - 1))];
            }
        }
        return [];
    };
    const keysNamed = (file: string, local: string, depth: number): string[] => {
        const origin = bindingOrigin(graph, file, local);
        return origin === undefined ? [] : keysAt(origin, depth);
    };
    return { keysAt, keysNamed };
};
