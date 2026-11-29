// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ESTree } from 'vite';
import type { ConnectSummary } from './folders.js';
import { bindingOrigin } from '../check/systems.js';
import type { Graph } from '../graph.js';
import { docOf, lineOf, statementOf, textOf, walk, type Module, type Node } from '../syntax.js';
import { declaratorIn } from './systems.js';

const isFunction = (node: Node | undefined): node is ESTree.ArrowFunctionExpression | ESTree.Function =>
    node?.type === 'ArrowFunctionExpression' || node?.type === 'FunctionExpression';

/** The names of functions and methods that add an event listener. */
const listening = new Set(['on', 'once', 'listen', 'addEventListener']);

/**
 * An event a call listens for, by the string naming it, and the function handling it: a call of `on`, `once`, `listen`
 * or `addEventListener`, as `on(page, "todo-add", event => ...)` or `target.addEventListener("click", ...)`.
 */
export const listenerOf = (node: Node): { readonly event: string; readonly handler: Node } | undefined => {
    if (node.type !== 'CallExpression') return undefined;
    const callee = node.callee.type === 'Identifier' ? node.callee.name
        : node.callee.type === 'MemberExpression' && node.callee.property.type === 'Identifier' ? node.callee.property.name : undefined;
    if (callee === undefined || !listening.has(callee)) return undefined;
    const at = node.arguments.findIndex(argument => argument.type === 'Literal' && typeof argument.value === 'string');
    const event = node.arguments[at];
    const handler = node.arguments.slice(at + 1).find(isFunction);
    return at < 0 || event?.type !== 'Literal' || typeof event.value !== 'string' || handler === undefined ? undefined : { event: event.value, handler };
};

/** Each `.run(system, input)` call under a node: the call and its system's name. */
export const runsIn = (module: Module, node: Node): { readonly call: ESTree.CallExpression; readonly system: string }[] => {
    const runs: { readonly call: ESTree.CallExpression; readonly system: string }[] = [];
    walk(module, each => {
        if (each.type !== 'CallExpression' || each.callee.type !== 'MemberExpression' || each.callee.property.type !== 'Identifier' || each.callee.property.name !== 'run') return;
        const system = each.arguments[0];
        if (system?.type === 'Identifier') runs.push({ call: each, system: system.name });
    }, node);
    return runs;
};

/** A run's input as the map shows it: an object literal by its fields' names, `{ entity, label }`, any other as written. */
const inputOf = (module: Module, input: Node | undefined): string => {
    if (input === undefined) return '';
    if (input.type !== 'ObjectExpression') return textOf(module, input);
    const names = input.properties.map(property => property.type === 'Property' && !property.computed && property.key.type === 'Identifier' ? property.key.name : '...');
    return `{ ${names.join(', ')} }`;
};

/** An object literal input's fields, each with the event detail field it's given, `label` of `event.detail.label`, or else its value as written. */
const fieldsGiven = (module: Module, input: Node | undefined): { readonly name: string; readonly detail?: string; readonly value: string }[] =>
    input?.type !== 'ObjectExpression' ? [] : input.properties.flatMap(property => {
        if (property.type !== 'Property' || property.computed || property.key.type !== 'Identifier') return [];
        const value = property.value;
        const detail = value.type === 'MemberExpression' && !value.computed && value.property.type === 'Identifier'
            && value.object.type === 'MemberExpression' && !value.object.computed && value.object.property.type === 'Identifier' && value.object.property.name === 'detail'
            ? value.property.name : undefined;
        return [{ name: property.key.name, ...(detail === undefined ? {} : { detail }), value: textOf(module, value) }];
    });

/**
 * What a plugin's `connect` does, in `file`: the events it listens for and the systems each runs, with what input; the
 * tags it defines elements as, and the elements layers' constants naming them; and the other plugins it connects, by
 * `file#name`, as `isPlugin` tells them.
 */
export const connectOf = (graph: Graph, file: string, connect: Node, isPlugin: (id: string) => boolean, self: string): ConnectSummary => {
    const module = graph.moduleOf(file);
    const listeners: ConnectSummary['listeners'][number][] = [];
    const defines = new Set<string>();
    const connects = new Set<string>();
    const definitions = new Map<string, ConnectSummary['definitions'][number]>();
    walk(module, node => {
        const listener = listenerOf(node);
        if (listener !== undefined) {
            listeners.push({
                event: listener.event,
                runs: runsIn(module, listener.handler).flatMap(({ call, system }) => {
                    const origin = bindingOrigin(graph, file, system);
                    return origin === undefined ? [] : [{ system: `${origin.file}#${origin.name}`, name: system, input: inputOf(module, call.arguments[1]), fields: fieldsGiven(module, call.arguments[1]) }];
                }),
                source: textOf(module, node),
                line: lineOf(module, node),
            });
        }
        if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'define') {
            const given = node.arguments[0];
            const origin = given?.type === 'Identifier' ? bindingOrigin(graph, file, given.name) : undefined;
            const declarator = origin === undefined ? undefined : declaratorIn(graph.moduleOf(origin.file), origin.name);
            const value = origin === undefined ? given : declarator?.init ?? undefined;
            const tags = value?.type === 'ObjectExpression' ? value.properties.flatMap(property =>
                property.type === 'Property' && property.key.type === 'Literal' && typeof property.key.value === 'string' ? [property.key.value] : []) : [];
            for (const tag of tags) defines.add(tag);
            if (origin !== undefined && declarator !== undefined) {
                const declaring = graph.moduleOf(origin.file);
                const statement = statementOf(declaring, declarator);
                definitions.set(origin.name, { name: origin.name, tags, doc: docOf(declaring, statement), source: textOf(declaring, statement), file: origin.file, line: lineOf(declaring, statement) });
            }
        }
        if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && textOf(module, node.callee) === 'customElements.define'
            && node.arguments[0]?.type === 'Literal' && typeof node.arguments[0].value === 'string') defines.add(node.arguments[0].value);
        if (node.type === 'Identifier') {
            const origin = bindingOrigin(graph, file, node.name);
            const id = origin === undefined ? undefined : `${origin.file}#${origin.name}`;
            if (id !== undefined && id !== self && isPlugin(id)) connects.add(id);
        }
    }, connect);
    return { listeners, defines: [...defines], definitions: [...definitions.values()], connects: [...connects], source: textOf(module, connect), line: lineOf(module, connect) };
};
