// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ESTree } from 'vite';
import type { ArchetypeSummary } from './folders.js';
import { bindingOrigin, memberOrigin } from '../check/systems.js';
import type { Graph } from '../graph.js';
import { dirname } from '../path.js';
import { docOf, exportedVariables, lineOf, statementOf, textOf, walk, type Module, type Node } from '../syntax.js';
import { keysInNode } from './keys.js';

/** An expression without the `as const` or `satisfies` around it. */
const unwrapped = (value: ESTree.Expression): ESTree.Expression =>
    value.type === 'TSAsExpression' || value.type === 'TSSatisfiesExpression' ? unwrapped(value.expression) : value;

/**
 * The archetype a TypeSpace's `components` member is, when `file` is it: the list of components the TypeSpace's
 * entities spawn with, by its components in order, `[todo, label, done, order]`, a spread or named list standing for its
 * own, named for the TypeSpace.
 */
export const archetypesOf = (graph: Graph, file: string): ArchetypeSummary[] => {
    const typeSpace = graph.typeSpaceOf(dirname(file));
    if (typeSpace === undefined) return [];
    const module = graph.moduleOf(file);
    const keysOf = keysInNode(graph);
    return exportedVariables(module).flatMap(variable => variable.declarations.flatMap((declarator): ArchetypeSummary[] => {
        const init = declarator.init === null || declarator.init === undefined ? undefined : unwrapped(declarator.init);
        if (declarator.id.type !== 'Identifier' || declarator.id.name !== 'components' || init?.type !== 'ArrayExpression') return [];
        const statement = statementOf(module, declarator);
        return [{
            name: typeSpace.name, constant: declarator.id.name, typeSpace: typeSpace.component, members: keysOf(file, init),
            doc: docOf(module, statement), source: textOf(module, statement), file, line: lineOf(module, statement),
        }];
    }));
};

/**
 * The constants, by `file#name`, a node's code spawns entities with: `spawn(Todo.components)`, and each spread of
 * `spawn([...Material.components, isPaint])`, followed through imports.
 */
export const spawnsIn = (graph: Graph, file: string, module: Module, node: Node): string[] => {
    const spawned = new Set<string>();
    const add = (named: Node): void => {
        const origin = named.type === 'Identifier' ? bindingOrigin(graph, file, named.name)
            : named.type === 'MemberExpression' && !named.computed && named.object.type === 'Identifier' && named.property.type === 'Identifier'
                ? memberOrigin(graph, file, named.object.name, named.property.name) : undefined;
        if (origin !== undefined) spawned.add(`${origin.file}#${origin.name}`);
    };
    walk(module, each => {
        if (each.type !== 'CallExpression' || each.callee.type !== 'MemberExpression' || each.callee.property.type !== 'Identifier' || each.callee.property.name !== 'spawn') return;
        const argument = each.arguments[0];
        if (argument?.type === 'Identifier' || argument?.type === 'MemberExpression') add(argument);
        if (argument?.type === 'ArrayExpression') for (const element of argument.elements) if (element?.type === 'SpreadElement') add(element.argument);
    }, node);
    return [...spawned];
};
