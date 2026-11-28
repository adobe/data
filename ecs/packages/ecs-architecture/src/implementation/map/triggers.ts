// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Trigger } from '../../map.js';
import { bindingOrigin } from '../check/systems.js';
import { isTest, type Graph } from '../graph.js';
import { walk, type Node } from '../syntax.js';

const isFunction = (node: Node | undefined): boolean => node?.type === 'ArrowFunctionExpression' || node?.type === 'FunctionExpression';

/**
 * The systems events run: for each call naming an event by a string and handling it with a function, as
 * `on(page, "todo-add", event => world.run(addTodo, ...))` does, each system the handler runs by name.
 */
export const triggersIn = (graph: Graph): Trigger[] => {
    const triggers = new Map<string, Trigger>();
    for (const file of graph.tsPaths) {
        if (isTest(file)) continue;
        const module = graph.moduleOf(file);
        walk(module, node => {
            if (node.type !== 'CallExpression') return;
            const at = node.arguments.findIndex(argument => argument.type === 'Literal' && typeof argument.value === 'string');
            const event = node.arguments[at];
            const handler = node.arguments.slice(at + 1).find(isFunction);
            if (at < 0 || event?.type !== 'Literal' || typeof event.value !== 'string' || handler === undefined) return;
            const name = event.value;
            walk(module, inner => {
                if (inner.type !== 'CallExpression' || inner.callee.type !== 'MemberExpression' || inner.callee.property.type !== 'Identifier' || inner.callee.property.name !== 'run') return;
                const system = inner.arguments[0];
                const origin = system?.type === 'Identifier' ? bindingOrigin(graph, file, system.name) : undefined;
                if (origin !== undefined) triggers.set(`${name}>${origin.file}#${origin.name}`, { event: name, system: `${origin.file}#${origin.name}` });
            }, handler);
        });
    }
    return [...triggers.values()];
};
