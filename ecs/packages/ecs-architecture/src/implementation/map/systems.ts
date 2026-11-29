// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ESTree } from 'vite';
import type { FieldSummary, SystemSummary } from './nested.js';
import { docOf, exportedVariables, lineOf, statementOf, textOf, walk, type Module, type Node } from '../syntax.js';
import type { AccessOf } from './access.js';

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

/** The system a variable declares, made by a call of `System.create`, `render`, `entered`, `exited` or `changes`; undefined for anything else. */
export const systemAt = (module: Module, file: string, declarator: ESTree.VariableDeclarator, accessOf?: AccessOf, keysOf?: KeysOf, setsOf?: ElementAccess): SystemSummary | undefined => {
    const call = declarator.init;
    if (declarator.id.type !== 'Identifier' || call?.type !== 'CallExpression' || call.callee.type !== 'MemberExpression') return undefined;
    const { object, property } = call.callee;
    if (object.type !== 'Identifier' || object.name !== 'System' || property.type !== 'Identifier') return undefined;
    const first = call.arguments[0];
    const declaration = first?.type === 'ObjectExpression' ? first : undefined;
    const annotation = declarator.id.typeAnnotation?.typeAnnotation;
    const input = annotation?.type === 'TSTypeReference' ? annotation.typeArguments?.params[0] : undefined;
    const match = declaration === undefined ? undefined : matchOf(module, declaration);
    const systems = declaration === undefined ? undefined : propertyOf(declaration, 'systems');
    const used = systems === undefined && keysOf !== undefined ? accessOf?.(module.program, call, property.name) : undefined;
    const elementUse = systems === undefined && setsOf !== undefined ? propertiesUsedIn(module, call) : { get: [], set: [] };
    const sets = setsOf?.(elementUse.set, 'set') ?? [], gets = setsOf?.(elementUse.get, 'get') ?? [];
    const statement = statementOf(module, declarator);
    return {
        name: declarator.id.name,
        runs: runsOf(property.name, declaration),
        doc: docOf(module, statement),
        line: lineOf(module, statement),
        source: textOf(module, statement),
        ...(match === undefined ? {} : { query: queryOf(module, match) }),
        ...(systems === undefined ? {} : { systems: elementsOf(module, systems) }),
        ...(input === undefined ? {} : { input: textOf(module, input) }),
        ...(input?.type === 'TSTypeLiteral' ? { fields: fieldsOf(module, input.members) } : {}),
        ...(used === undefined || keysOf === undefined ? {} : {
            access: { read: [...keysOf(used.read), ...gets], write: [...keysOf(used.write), ...sets], add: keysOf(used.add), remove: keysOf(used.remove) },
        }),
        file,
    };
};

/** The fields of a type literal's members, each by its type as written, without `readonly`. */
export const fieldsOf = (module: Module, members: readonly ESTree.TSSignature[]): FieldSummary[] => members.flatMap(member => {
    if (member.type !== 'TSPropertySignature' || member.typeAnnotation === null) return [];
    const name = member.key.type === 'Identifier' ? member.key.name : member.key.type === 'Literal' ? String(member.key.value) : undefined;
    return name === undefined ? [] : [{ name, type: textOf(module, member.typeAnnotation.typeAnnotation), doc: docOf(module, member), line: lineOf(module, member) }];
});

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
export const systemsOf = (module: Module, file: string, accessOf?: AccessOf, keysOf?: KeysOf, setsOf?: ElementAccess): SystemSummary[] =>
    exportedVariables(module).flatMap(variable => variable.declarations.flatMap(declarator => systemAt(module, file, declarator, accessOf, keysOf, setsOf) ?? []));
