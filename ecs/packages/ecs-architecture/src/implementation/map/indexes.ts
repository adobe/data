// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ESTree } from 'vite';
import type { IndexSummary } from './folders.js';
import { bindingOrigin } from '../check/systems.js';
import type { Graph } from '../graph.js';
import { docOf, exportedVariables, lineOf, statementOf, textOf, walk, type Module, type Node } from '../syntax.js';
import { keysIn } from './keys.js';
import { declaratorIn } from './systems.js';

type ObjectExpression = Extract<Node, { readonly type: 'ObjectExpression' }>;

/** The value of property `key` of an object literal, if it has one written plainly. */
const propertyOf = (object: ObjectExpression, key: string): ESTree.Expression | undefined => {
    for (const property of object.properties) {
        if (property.type === 'Property' && !property.computed && property.key.type === 'Identifier' && property.key.name === key) return property.value;
    }
    return undefined;
};

/** The argument of a call of `<callee>.create`, when it's an object literal. */
const createdBy = (module: Module, value: Node | null | undefined, callee: string): ObjectExpression | undefined => {
    if (value?.type !== 'CallExpression' || textOf(module, value.callee) !== `${callee}.create`) return undefined;
    const argument = value.arguments[0];
    return argument?.type === 'ObjectExpression' ? argument : undefined;
};

/** The names a node holds, in order, each once. */
const namesIn = (module: Module, node: Node | undefined): string[] => {
    const names: string[] = [];
    if (node !== undefined) walk(module, each => { if (each.type === 'Identifier' && !names.includes(each.name)) names.push(each.name); }, node);
    return names;
};

/** The keys, by `file#name`, a query's `with` and `not` list: one written in place, or a constant holding one, followed through imports. */
const queryKeysOf = (graph: Graph, file: string, value: Node | undefined): IndexSummary['query'] => {
    const module = graph.moduleOf(file);
    const query = createdBy(module, value, 'Query');
    if (query !== undefined) {
        const keysOf = keysIn(graph)(file);
        const listed = (key: string): string[] => keysOf(namesIn(module, propertyOf(query, key)));
        return { with: listed('with'), not: listed('not') };
    }
    const origin = value?.type === 'Identifier' ? bindingOrigin(graph, file, value.name) : undefined;
    const declarator = origin === undefined ? undefined : declaratorIn(graph.moduleOf(origin.file), origin.name);
    return origin === undefined || declarator === undefined ? { with: [], not: [] } : queryKeysOf(graph, origin.file, declarator.init ?? undefined);
};

/** The index a variable of `file` declares by `Index.create`; undefined for anything else. */
export const indexAt = (graph: Graph, file: string, declarator: ESTree.VariableDeclarator, isPublic: boolean): IndexSummary | undefined => {
    const module = graph.moduleOf(file);
    const declaration = createdBy(module, declarator.init, 'Index');
    if (declarator.id.type !== 'Identifier' || declaration === undefined) return undefined;
    const flag = (key: string): boolean => { const value = propertyOf(declaration, key); return value?.type === 'Literal' && value.value === true; };
    const statement = statementOf(module, declarator);
    return {
        name: declarator.id.name, key: keysIn(graph)(file)(namesIn(module, propertyOf(declaration, 'key'))),
        query: queryKeysOf(graph, file, propertyOf(declaration, 'query')), sorted: flag('sorted'), unique: flag('unique'), public: isPublic,
        doc: docOf(module, statement), source: textOf(module, statement), file, line: lineOf(module, statement),
    };
};

/** The indexes a file exports. */
export const indexesOf = (graph: Graph, file: string): IndexSummary[] =>
    exportedVariables(graph.moduleOf(file)).flatMap(variable => variable.declarations.flatMap(declarator => indexAt(graph, file, declarator, true) ?? []));

/** The index a name bound in `file` stands for, followed through imports, wherever it's declared; undefined when it isn't one. */
export const indexNamed = (graph: Graph, file: string, name: string): IndexSummary | undefined => {
    const origin = bindingOrigin(graph, file, name);
    const declarator = origin === undefined ? undefined : declaratorIn(graph.moduleOf(origin.file), origin.name);
    return origin === undefined || declarator === undefined ? undefined : indexAt(graph, origin.file, declarator, false);
};
