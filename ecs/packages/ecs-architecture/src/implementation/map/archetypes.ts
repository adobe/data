// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ESTree } from 'vite';
import type { ArchetypeSummary } from './folders.js';
import { bindingOrigin } from '../check/systems.js';
import type { Graph } from '../graph.js';
import { basename } from '../path.js';
import { docOf, exportedVariables, lineOf, statementOf, textOf, walk, type Module, type Node } from '../syntax.js';
import { keysIn } from './keys.js';

/** An expression without the `as const` or `satisfies` around it. */
const unwrapped = (value: ESTree.Expression): ESTree.Expression =>
    value.type === 'TSAsExpression' || value.type === 'TSSatisfiesExpression' ? unwrapped(value.expression) : value;

/**
 * The archetypes an `archetype.<name>.ts` file exports: each constant holding a list of components, by its components
 * in order, `[todo, label, done, order]`, a spread or named list standing for its own.
 */
export const archetypesOf = (graph: Graph, file: string): ArchetypeSummary[] => {
    if (!basename(file).startsWith('archetype.')) return [];
    const module = graph.moduleOf(file);
    const keysOf = keysIn(graph)(file);
    return exportedVariables(module).flatMap(variable => variable.declarations.flatMap((declarator): ArchetypeSummary[] => {
        const init = declarator.init === null || declarator.init === undefined ? undefined : unwrapped(declarator.init);
        if (declarator.id.type !== 'Identifier' || init?.type !== 'ArrayExpression') return [];
        const members = [...new Set(init.elements.flatMap(element => {
            const named = element?.type === 'SpreadElement' ? element.argument : element;
            return named?.type === 'Identifier' ? keysOf([named.name]) : [];
        }))];
        const statement = statementOf(module, declarator);
        return [{ name: declarator.id.name, members, doc: docOf(module, statement), source: textOf(module, statement), file, line: lineOf(module, statement) }];
    }));
};

/**
 * The constants, by `file#name`, a node's code spawns entities with: `spawn(Todo)`, and each spread of
 * `spawn([...Material, isPaint])`, followed through imports.
 */
export const spawnsIn = (graph: Graph, file: string, module: Module, node: Node): string[] => {
    const spawned = new Set<string>();
    const add = (name: string): void => {
        const origin = bindingOrigin(graph, file, name);
        if (origin !== undefined) spawned.add(`${origin.file}#${origin.name}`);
    };
    walk(module, each => {
        if (each.type !== 'CallExpression' || each.callee.type !== 'MemberExpression' || each.callee.property.type !== 'Identifier' || each.callee.property.name !== 'spawn') return;
        const argument = each.arguments[0];
        if (argument?.type === 'Identifier') add(argument.name);
        if (argument?.type === 'ArrayExpression') for (const element of argument.elements) if (element?.type === 'SpreadElement' && element.argument.type === 'Identifier') add(element.argument.name);
    }, node);
    return [...spawned];
};
