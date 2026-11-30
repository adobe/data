// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ESTree } from 'vite';
import type { SystemSummary } from './folders.js';
import type { Graph } from '../graph.js';
import { fieldsOf, namedTypeOf, plain } from './types.js';
import { docOf, exportedVariables, lineOf, statementOf, textOf, walk, type Module, type Node } from '../syntax.js';
import type { AccessOf } from './access.js';
import { bindingOrigin } from '../check/systems.js';
import { keysIn } from './keys.js';
import { indexNamed } from './indexes.js';
import { spawnsIn } from './archetypes.js';

/** The declarations, by `file#name`, that module-scope names of a file's keys and lists of keys stand for. */
export type KeysOf = (names: readonly string[]) => string[];

type Expression = ESTree.Expression;
type ObjectExpression = Extract<Node, { readonly type: 'ObjectExpression' }>;

/** The value of property `key` of an object literal, if it has one written plainly. */
const propertyOf = (object: ObjectExpression, key: string): Expression | undefined => {
    for (const property of object.properties) {
        if (property.type !== 'Property' || property.computed || property.key.type !== 'Identifier' || property.key.name !== key) continue;
        return property.value;
    }
    return undefined;
};

/** The texts of an array literal's elements, or the expression's text when it isn't one. */
const elementsOf = (module: Module, value: Expression): string[] =>
    value.type === 'ArrayExpression' ? value.elements.flatMap(element => (element === null ? [] : [textOf(module, element)])) : [textOf(module, value)];

/** What a query matches: `Query.create({ with, not, where })` written in place as its lists, any other as its text. */
const queryOf = (module: Module, value: Expression): SystemSummary['query'] => {
    const argument = value.type === 'CallExpression' && textOf(module, value.callee) === 'Query.create' ? value.arguments[0] : undefined;
    if (argument?.type !== 'ObjectExpression') return { with: [textOf(module, value)], not: [], where: false };
    const list = (key: string): string[] => {
        const found = propertyOf(argument, key);
        return found === undefined ? [] : elementsOf(module, found);
    };
    return { with: list('with'), not: list('not'), where: propertyOf(argument, 'where') !== undefined };
};

/** How a system created by `System.<factory>` with `declaration` runs. */
const runsOf = (factory: string, declaration: ObjectExpression | undefined): SystemSummary['runs'] => {
    if (factory === 'render' || factory === 'entered' || factory === 'exited' || factory === 'changes') return factory;
    if (declaration === undefined) return 'system';
    if (propertyOf(declaration, 'systems') !== undefined) return 'group';
    const kernel = propertyOf(declaration, 'kernel');
    if (kernel?.type === 'Literal' && kernel.value === 'gpu') return 'gpu kernel';
    if (kernel?.type === 'Literal' && kernel.value === true) return 'kernel';
    return propertyOf(declaration, 'readonly') === undefined ? 'system' : 'readonly';
};

/** The query a declaration matches by: its components', or a render system's own. */
const matchOf = (module: Module, declaration: ObjectExpression): Expression | undefined => {
    const components = propertyOf(declaration, 'components');
    return components?.type === 'ObjectExpression' ? propertyOf(components, 'query') : propertyOf(declaration, 'query');
};

/** The indexes a declaration's lookups name, each once, with whether it's `changed: true`, or once with each where both. */
const lookupsOf = (graph: Graph, file: string, declaration: ObjectExpression | undefined): NonNullable<SystemSummary['lookups']> => {
    const lookups = declaration === undefined ? undefined : propertyOf(declaration, 'lookup');
    if (lookups?.type !== 'ObjectExpression') return [];
    const found = lookups.properties.flatMap(property => {
        const lookup = property.type === 'Property' ? property.value : undefined;
        const named = lookup?.type === 'ObjectExpression' ? propertyOf(lookup, 'index') : undefined;
        const index = named?.type === 'Identifier' ? indexNamed(graph, file, named.name) : undefined;
        const changed = lookup?.type === 'ObjectExpression' ? propertyOf(lookup, 'changed') : undefined;
        return index === undefined ? [] : [{ index, changed: changed?.type === 'Literal' && changed.value === true }];
    });
    return found.filter((lookup, at) => found.findIndex(each => each.index.file === lookup.index.file && each.index.name === lookup.index.name && each.changed === lookup.changed) === at);
};

/** The element properties, `file#Class.property`, a system's code gets or sets, from the property names it reads or assigns. */
export type ElementAccess = (names: readonly string[], how: 'get' | 'set') => string[];

/** The property names a node's code assigns, `name` of each `x.name = ...`, and those it reads otherwise, as `x.name`. */
const propertiesUsedIn = (module: Module, node: Node): { readonly get: string[]; readonly set: string[] } => {
    const get = new Set<string>(), set = new Set<string>();
    walk(module, each => {
        if (each.type !== 'MemberExpression' || each.computed || each.property.type !== 'Identifier') return;
        const parent = module.parents.get(each);
        const assigned = parent?.type === 'AssignmentExpression' && parent.left === each;
        const called = parent?.type === 'CallExpression' && parent.callee === each;
        if (assigned) set.add(each.property.name);
        else if (!called) get.add(each.property.name);
    }, node);
    return { get: [...get], set: [...set] };
};

/** The names a `Query.create({ with })` written in place lists with, or undefined for any other expression. */
const withOf = (value: Node | undefined | null): string[] | undefined => {
    if (value?.type !== 'CallExpression' || value.callee.type !== 'MemberExpression' || value.callee.property.type !== 'Identifier' || value.callee.property.name !== 'create') return undefined;
    const argument = value.arguments[0];
    const found = argument?.type === 'ObjectExpression' ? propertyOf(argument, 'with') : undefined;
    return found?.type === 'ArrayExpression' ? found.elements.flatMap(element => element?.type === 'Identifier' ? [element.name] : []) : undefined;
};

/** The keys, by `file#name`, a query `name` bound in `file` matches with, the query of an index `name` too. */
const queryKeys = (graph: Graph, file: string, name: string): string[] => {
    const origin = bindingOrigin(graph, file, name);
    const init = origin === undefined ? undefined : declaratorIn(graph.moduleOf(origin.file), origin.name)?.init;
    if (origin === undefined || init === undefined || init === null) return [];
    const argument = init.type === 'CallExpression' ? init.arguments[0] : undefined;
    const indexed = argument?.type === 'ObjectExpression' ? propertyOf(argument, 'query') : undefined;
    const names = withOf(init) ?? withOf(indexed);
    if (names !== undefined) return keysIn(graph)(origin.file)(names);
    return indexed?.type === 'Identifier' ? queryKeys(graph, origin.file, indexed.name) : [];
};

/**
 * The keys, by `file#name`, of the entities a system despawns, by the query they're found by: `despawnWhere`'s own;
 * for `despawn`, the lookup whose rows it despawns, followed through the constants holding them, else the system's
 * own query.
 */
const deletedBy = (graph: Graph, file: string, call: ESTree.CallExpression, declaration: ObjectExpression | undefined, match: Expression | undefined): string[] => {
    const module = graph.moduleOf(file);
    const keysOf = keysIn(graph)(file);
    const lookups = declaration === undefined ? undefined : propertyOf(declaration, 'lookup');
    const constants = new Map<string, Node>();
    walk(module, node => {
        if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && node.init !== null && node.init !== undefined) constants.set(node.id.name, node.init);
    }, call);
    /** The keys a query or an index, written in place or named, matches with. */
    const matched = (value: Node | undefined): string[] => {
        if (value === undefined) return [];
        const names = withOf(value);
        if (names !== undefined) return keysOf(names);
        return value.type === 'Identifier' ? queryKeys(graph, file, value.name) : [];
    };
    /** The keys of the lookup an expression's rows come from, through members, calls of them and constants. */
    const lookedUp = (value: Node | undefined, depth: number): string[] | undefined => {
        if (value === undefined || depth > 8) return undefined;
        if (value.type === 'MemberExpression') return lookedUp(value.object, depth + 1);
        if (value.type === 'Identifier') return lookedUp(constants.get(value.name), depth + 1);
        if (value.type !== 'CallExpression') return undefined;
        const callee = value.callee;
        if (callee.type === 'MemberExpression' && callee.property.type === 'Identifier' && textOf(module, callee.object).endsWith('lookup') && lookups?.type === 'ObjectExpression') {
            const lookup = propertyOf(lookups, callee.property.name);
            if (lookup?.type !== 'ObjectExpression') return undefined;
            return matched(propertyOf(lookup, 'query') ?? propertyOf(lookup, 'index'));
        }
        return callee.type === 'MemberExpression' ? lookedUp(callee.object, depth + 1) : undefined;
    };
    const deleted = new Set<string>();
    walk(module, node => {
        if (node.type !== 'CallExpression' || node.callee.type !== 'MemberExpression' || node.callee.property.type !== 'Identifier') return;
        const command = node.callee.property.name, target = node.arguments[0];
        if (command === 'despawnWhere') for (const key of matched(target)) deleted.add(key);
        if (command === 'despawn') for (const key of lookedUp(target, 0) ?? matched(match)) deleted.add(key);
    }, call);
    return [...deleted];
};

/** The system a variable declares, made by a call of `System.create`, `render`, `entered`, `exited` or `changes`; undefined for anything else. */
export const systemAt = (graph: Graph, file: string, declarator: ESTree.VariableDeclarator, accessOf?: AccessOf, keysOf?: KeysOf, setsOf?: ElementAccess): SystemSummary | undefined => {
    const module = graph.moduleOf(file);
    const call = declarator.init;
    if (declarator.id.type !== 'Identifier' || call?.type !== 'CallExpression' || call.callee.type !== 'MemberExpression') return undefined;
    const { object, property } = call.callee;
    if (object.type !== 'Identifier' || object.name !== 'System' || property.type !== 'Identifier') return undefined;
    const first = call.arguments[0];
    const declaration = first?.type === 'ObjectExpression' ? first : undefined;
    const annotation = declarator.id.typeAnnotation?.typeAnnotation;
    const input = annotation?.type === 'TSTypeReference' ? annotation.typeArguments?.params[0] : undefined;
    const named = input === undefined ? undefined : namedTypeOf(graph, file, input);
    const match = declaration === undefined ? undefined : matchOf(module, declaration);
    const systems = declaration === undefined ? undefined : propertyOf(declaration, 'systems');
    const used = systems === undefined && keysOf !== undefined ? accessOf?.(module.program, call, property.name) : undefined;
    const elementUse = systems === undefined && setsOf !== undefined ? propertiesUsedIn(module, call) : { get: [], set: [] };
    const sets = setsOf?.(elementUse.set, 'set') ?? [], gets = setsOf?.(elementUse.get, 'get') ?? [];
    const statement = statementOf(module, declarator);
    const lookups = lookupsOf(graph, file, declaration);
    const spawns = systems === undefined ? spawnsIn(graph, file, module, call) : [];
    return {
        name: declarator.id.name,
        runs: runsOf(property.name, declaration),
        doc: docOf(module, statement),
        line: lineOf(module, statement),
        source: textOf(module, statement),
        ...(match === undefined ? {} : { query: queryOf(module, match) }),
        ...(systems === undefined ? {} : { systems: elementsOf(module, systems) }),
        ...(lookups.length === 0 ? {} : { lookups }),
        ...(spawns.length === 0 ? {} : { spawns }),
        ...(input === undefined ? {} : { input: plain(textOf(module, input)) }),
        ...(named === undefined ? {} : { expanded: named.expanded }),
        ...(input?.type === 'TSTypeLiteral' ? { fields: fieldsOf(graph, file, input.members) } : named === undefined ? {} : { fields: named.fields }),
        ...(used === undefined || keysOf === undefined ? {} : {
            access: {
                read: [...keysOf(used.read), ...gets], write: [...keysOf(used.write), ...sets], add: keysOf(used.add), remove: keysOf(used.remove),
                delete: used.despawns ? deletedBy(graph, file, call, declaration, match) : [],
            },
        }),
        file,
    };
};

/** The variable `name` a module declares, exported or not. */
export const declaratorIn = (module: Module, name: string): ESTree.VariableDeclarator | undefined => {
    for (const statement of module.program.body) {
        const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
        if (declaration?.type !== 'VariableDeclaration') continue;
        const found = declaration.declarations.find(each => each.id.type === 'Identifier' && each.id.name === name);
        if (found !== undefined) return found;
    }
    return undefined;
};

/** The systems a file exports. */
export const systemsOf = (graph: Graph, file: string, accessOf?: AccessOf, keysOf?: KeysOf, setsOf?: ElementAccess): SystemSummary[] =>
    exportedVariables(graph.moduleOf(file)).flatMap(variable => variable.declarations.flatMap(declarator => systemAt(graph, file, declarator, accessOf, keysOf, setsOf) ?? []));
