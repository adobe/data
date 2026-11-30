// © 2026 Adobe. MIT License. See /LICENSE for details.
import { isTest } from '../graph.js';
import { listenerOf, runsIn } from '../map/connect.js';
import { exportedVariables, textOf, walk, type Module, type Node } from '../syntax.js';
import type { Context } from './context.js';

/** The layers whose plugins connect the world to what's outside it. */
const connecting = new Set(['view', 'ports']);

/** Whether a node is inside the function a `connect` property holds. */
const inConnect = (module: Module, node: Node): boolean => {
    for (let at = module.parents.get(node); at !== undefined; at = module.parents.get(at)) {
        if (at.type === 'Property' && !at.computed && at.key.type === 'Identifier' && at.key.name === 'connect') return true;
    }
    return false;
};

/**
 * `connect-layer`: only a view's or ports' plugin has a `connect`, as only they connect the world to what's outside it.
 * `run-in-connect`: an event handler that runs a system is in a plugin's `connect`, which defines what disconnects it.
 * `elements-defined`: outside an elements layer, elements are defined by an elements layer's constant naming them by
 * their tags, `define(todosElements)`, never by writing a tag: the elements layer owns its tags.
 */
export const checkConnect = (context: Context): void => {
    const { graph, violate } = context;
    for (const file of graph.tsPaths) {
        if (isTest(file)) continue;
        const module = graph.moduleOf(file);
        const owner = graph.componentOf(file);
        const layer = owner === undefined ? undefined : graph.layerOf(owner);
        if (layer !== undefined && !connecting.has(layer)) {
            for (const variable of exportedVariables(module)) {
                for (const declarator of variable.declarations) {
                    const init = declarator.init;
                    if (init?.type !== 'ObjectExpression') continue;
                    const connect = init.properties.some(property => property.type === 'Property' && !property.computed && property.key.type === 'Identifier' && property.key.name === 'connect');
                    if (!connect) continue;
                    const name = declarator.id.type === 'Identifier' ? declarator.id.name : 'A plugin';
                    violate(file, 'connect-layer', `${name}, of the ${layer} layer, has a connect: only a view's or ports' plugin connects the world to what's outside it.`,
                        `Move the connect to the feature's view, for the DOM, or its ports, for anything else outside the world.`);
                }
            }
        }
        walk(module, node => {
            if (layer !== 'elements' && node.type === 'CallExpression') {
                const callee = textOf(module, node.callee);
                const first = node.arguments[0];
                const writesTags = (callee === 'define' && first?.type === 'ObjectExpression')
                    || (callee === 'customElements.define' && first?.type === 'Literal' && typeof first.value === 'string');
                if (writesTags) {
                    violate(file, 'elements-defined', `${callee} names elements by tags of its own: the elements layer owns its tags.`,
                        'Export the elements, by their tags, as a constant of their elements layer, `constant.<feature>-elements.ts` exporting `<feature>Elements`, and define that.');
                }
            }
            const listener = listenerOf(node);
            if (listener === undefined || inConnect(module, node)) return;
            const runs = runsIn(module, listener.handler);
            if (runs.length === 0) return;
            violate(file, 'run-in-connect', `The handler for "${listener.event}" runs ${runs.map(run => run.system).join(', ')} outside a plugin's connect.`,
                `Listen for "${listener.event}" in the connect of the feature's view or ports plugin, which returns what removes the listener.`);
        });
    }
};
