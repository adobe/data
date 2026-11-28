// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ESTree } from 'vite';
import type { SystemSummary } from '../../map.js';
import { exportedVariables, textOf, type Module, type Node } from '../syntax.js';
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

/** The systems a file exports, each made by a call of `System.create`, `render`, `entered`, `exited` or `changes`. */
export const systemsOf = (module: Module, file: string, accessOf?: AccessOf, keysOf?: KeysOf): SystemSummary[] =>
    exportedVariables(module).flatMap(variable => variable.declarations.flatMap((declarator): SystemSummary[] => {
        const call = declarator.init;
        if (declarator.id.type !== 'Identifier' || call?.type !== 'CallExpression' || call.callee.type !== 'MemberExpression') return [];
        const { object, property } = call.callee;
        if (object.type !== 'Identifier' || object.name !== 'System' || property.type !== 'Identifier') return [];
        const first = call.arguments[0];
        const declaration = first?.type === 'ObjectExpression' ? first : undefined;
        const annotation = declarator.id.typeAnnotation?.typeAnnotation;
        const input = annotation?.type === 'TSTypeReference' ? annotation.typeArguments?.params[0] : undefined;
        const match = declaration === undefined ? undefined : matchOf(module, declaration);
        const systems = declaration === undefined ? undefined : propertyOf(declaration, 'systems');
        const used = systems === undefined && keysOf !== undefined ? accessOf?.(module.program, call, property.name) : undefined;
        return [{
            name: declarator.id.name,
            runs: runsOf(property.name, declaration),
            ...(match === undefined ? {} : { query: queryOf(module, match) }),
            ...(systems === undefined ? {} : { systems: elementsOf(module, systems) }),
            ...(input === undefined ? {} : { input: textOf(module, input) }),
            ...(used === undefined || keysOf === undefined ? {} : {
                access: { read: keysOf(used.read), write: keysOf(used.write), add: keysOf(used.add), remove: keysOf(used.remove) },
            }),
            file,
        }];
    }));
