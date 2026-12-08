// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ESTree } from 'vite';
import { bindingOrigin, memberOrigin, type Origin } from '../check/systems.js';
import type { Graph } from '../graph.js';
import { textOf, walk, type Node } from '../syntax.js';
import { keysInNode } from './keys.js';
import { declaratorIn } from './systems.js';

type ObjectExpression = Extract<Node, { readonly type: 'ObjectExpression' }>;

/** What a declaration matches: the keys, by `file#name`, of its `with` and `not`, and whether it has a `where`. */
export type Matched = { readonly with: readonly string[]; readonly not: readonly string[]; readonly where: boolean };

const none: Matched = { with: [], not: [], where: false };

/** The value of property `key` of an object literal, if it has one written plainly. */
export const propertyOf = (object: ObjectExpression, key: string): ESTree.Expression | undefined => {
    for (const property of object.properties) {
        if (property.type === 'Property' && !property.computed && property.key.type === 'Identifier' && property.key.name === key) return property.value;
    }
    return undefined;
};

/** Whether an object literal says what it matches: by `with`, `not` or `where`, or a spread of a query. */
export const declaresMatching = (object: ObjectExpression): boolean => object.properties.some(property => property.type === 'SpreadElement'
    || (!property.computed && property.key.type === 'Identifier' && ['with', 'not', 'where'].includes(property.key.name)));

/** The names a node holds, in order, each once. */
const namesIn = (graph: Graph, file: string, node: Node): string[] => {
    const names: string[] = [];
    walk(graph.moduleOf(file), each => { if (each.type === 'Identifier' && !names.includes(each.name)) names.push(each.name); }, node);
    return names;
};

/**
 * What `node` of `file` matches: a declaration written in place, by its `with`, `not` and `where` and the queries it
 * spreads, a later field replacing an earlier one; a `Query.create` or `Query.and`, both queries' together; an
 * `Index.create`, by its `with` and `not`; or a constant holding one, followed through imports.
 */
export const matchedBy = (graph: Graph, file: string, node: Node | null | undefined, depth = 0): Matched => {
    if (node === null || node === undefined || depth > 8) return none;
    const module = graph.moduleOf(file);
    if (node.type === 'ObjectExpression') {
        const keysOf = keysInNode(graph);
        let found: { with: readonly string[]; not: readonly string[]; where: boolean } = { ...none };
        for (const property of node.properties) {
            if (property.type === 'SpreadElement') { found = { ...matchedBy(graph, file, property.argument, depth + 1) }; continue; }
            if (property.computed || property.key.type !== 'Identifier') continue;
            const { name } = property.key;
            if (name === 'with' || name === 'not') found[name] = keysOf(file, property.value);
            else if (name === 'where') found.where = true;
        }
        return found;
    }
    if (node.type === 'CallExpression') {
        const callee = textOf(module, node.callee);
        const [first, second] = node.arguments;
        if (callee.endsWith('Query.and') && first !== undefined && second !== undefined && first.type !== 'SpreadElement' && second.type !== 'SpreadElement') {
            const a = matchedBy(graph, file, first, depth + 1), b = matchedBy(graph, file, second, depth + 1);
            return { with: [...new Set([...a.with, ...b.with])], not: [...new Set([...a.not, ...b.not])], where: a.where || b.where };
        }
        if ((callee.endsWith('Query.create') || callee.endsWith('Index.create')) && first?.type === 'ObjectExpression') return matchedBy(graph, file, first, depth + 1);
        return none;
    }
    const origin: Origin | undefined = node.type === 'Identifier' ? bindingOrigin(graph, file, node.name)
        : node.type === 'MemberExpression' && !node.computed && node.object.type === 'Identifier' && node.property.type === 'Identifier'
            ? memberOrigin(graph, file, node.object.name, node.property.name) : undefined;
    const declarator = origin === undefined ? undefined : declaratorIn(graph.moduleOf(origin.file), origin.name);
    return origin === undefined || declarator === undefined ? none : matchedBy(graph, origin.file, declarator.init, depth + 1);
};
