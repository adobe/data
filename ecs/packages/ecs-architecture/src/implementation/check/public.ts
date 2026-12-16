// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Declaration } from '../map/folders.js';
import type { AccessOf } from '../map/access.js';
import { declarationsOf } from '../map/declarations.js';
import { keysIn } from '../map/keys.js';
import { isTest } from '../graph.js';
import { chainOf, walk, type Node } from '../syntax.js';
import type { Context } from './context.js';

/** A declaration's properties that name other systems rather than what the system uses. */
const ordering = new Set(['systems', 'before', 'after', 'during']);

/** The names a system's declaration refers to, but those naming other systems. */
const namesIn = (declaration: Node | undefined): string[] => {
    if (declaration?.type !== 'ObjectExpression') return [];
    const names: string[] = [];
    const visit = (node: Node): void => {
        if (node.type === 'Property' && !node.computed && node.key.type === 'Identifier' && ordering.has(node.key.name)) return;
        // A member chain, `Todo.done`, names one declaration, as the build names it.
        const chain = node.type === 'MemberExpression' ? chainOf(node) : null;
        if (chain !== null) {
            names.push(chain.join('.'));
            return;
        }
        if (node.type === 'Identifier') names.push(node.name);
        for (const value of Object.values(node)) {
            if (Array.isArray(value)) { for (const item of value) if (typeof item === 'object' && item !== null && 'type' in item) visit(item); }
            else if (typeof value === 'object' && value !== null && 'type' in value && value !== node) visit(value);
        }
    };
    for (const property of declaration.properties) visit(property);
    return names;
};

/**
 * `public-access`: a system outside the module declaring a component or resource uses it only as its `public` trait
 * lets it. `"read"` lets other modules read it, `"write"` write it, adding and removing included, and `false` neither,
 * nor match by it; left out, it's `true`, both. What a system reads and writes is the build's inference, from
 * `accessOf`; without it, only what a declaration names is checked, against `false`.
 */
export const checkPublic = (context: Context, accessOf?: AccessOf): void => {
    const { graph, violate } = context;
    const declared = new Map<string, Declaration>();
    for (const file of graph.tsPaths) {
        if (isTest(file)) continue;
        for (const declaration of declarationsOf(graph.moduleOf(file), file, true)) {
            if (declaration.public !== true) declared.set(`${file}#${declaration.name}`, declaration);
        }
    }
    if (declared.size === 0) return;
    const keysOf = keysIn(graph);
    for (const file of graph.tsPaths) {
        if (isTest(file)) continue;
        const module = graph.moduleOf(file);
        const keys = keysOf(file);
        walk(module, node => {
            if (node.type !== 'CallExpression' || node.callee.type !== 'MemberExpression') return;
            const { object, property } = node.callee;
            if (object.type !== 'Identifier' || object.name !== 'System' || property.type !== 'Identifier') return;
            const parent = module.parents.get(node);
            const name = parent?.type === 'VariableDeclarator' && parent.id.type === 'Identifier' ? parent.id.name : 'A system';
            const used = accessOf?.(module.program, node, property.name);
            const named = keys(namesIn(node.arguments[0]));
            const reads = new Set(keys(used?.read ?? []));
            const writes = new Set(keys([...used?.write ?? [], ...used?.add ?? [], ...used?.remove ?? []]));
            for (const key of new Set([...named, ...reads, ...writes])) {
                const declaration = declared.get(key);
                if (declaration === undefined) continue;
                const owner = graph.componentOf(declaration.file) ?? '.';
                if (owner === '.' || file.startsWith(`${owner}/`)) continue;
                const access = declaration.public;
                const what = access === false ? 'uses' : access === 'read' && writes.has(key) ? 'writes' : access === 'write' && reads.has(key) ? 'reads' : undefined;
                if (what === undefined) continue;
                violate(file, 'public-access',
                    `${name} ${what} ${declaration.name}, which ${owner} declares \`public: ${JSON.stringify(access)}\`.`,
                    access === false
                        ? `Use ${owner}'s systems instead, or let other modules use ${declaration.name} with \`public\`.`
                        : `Go through ${owner}'s systems to ${what === 'writes' ? 'change' : 'read'} ${declaration.name}, or widen its \`public\`.`);
            }
        });
    }
};
