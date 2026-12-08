// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from 'vitest';
import { architectureOf, type ArchitectureDocument, type ArchitectureNode } from './map.js';
import type { AccessOf } from './implementation/map/access.js';

const component = (name: string, type: string): string =>
    `export const ${name} = Symbol();\n\ndeclare module '@adobe/ecs' {\n    interface Components {\n        [${name}]: { type: ${type} };\n    }\n}\n`;

/** A node's facts but where it comes from, to compare. */
const factsOf = (document: ArchitectureDocument, id: string): Omit<ArchitectureNode, 'doc' | 'source' | 'file' | 'line'> | undefined => {
    const node = document.nodes[id];
    if (node === undefined) return undefined;
    const { doc: _, source: __, file: ___, line: ____, ...facts } = node;
    return facts;
};

const childrenOf = (document: ArchitectureDocument, parent: string): string[] =>
    Object.entries(document.nodes).filter(([, node]) => node.parent === parent).map(([id]) => id);

describe('architectureOf', () => {
    it('lists folders holding modules, ordered, and the components and resources each module declares', async () => {
        const document = await architectureOf({
            'features/thing/model/index.ts': "export * from './component.size.js';\n",
            'features/thing/model/component.size.ts': `/** How big. */\n${component('size', 'number')}`,
            'features/thing/model/internal/component.hidden.ts': component('hidden', 'true'),
            'features/thing/model/part/index.ts': "export * from './resource.count.js';\n",
            'features/thing/model/part/resource.count.ts':
                "export const count = Symbol();\n\ndeclare module '@adobe/ecs' {\n    interface Resources {\n        [count]: { type: 0 | 1; default: 0; public: 'read' };\n    }\n}\n",
            'notes/README.md': '# notes\n',
        }, 'app');
        expect(document.format).toBe(1);
        expect(document.root).toBe('folder:.');
        expect(factsOf(document, 'folder:.')).toEqual({ kind: 'folder', name: 'app', module: false, layer: false, order: 0 });
        expect(factsOf(document, 'folder:features/thing/model')).toEqual({ kind: 'folder', name: 'model', parent: 'folder:features/thing', module: true, layer: true, order: 0 });
        expect(document.nodes['component:features/thing/model/component.size.ts#size']).toEqual({
            kind: 'component', name: 'size', parent: 'folder:features/thing/model', type: 'number', public: true, exported: true,
            doc: 'How big.', source: '[size]: { type: number };', file: 'features/thing/model/component.size.ts', line: 6,
        });
        expect(factsOf(document, 'resource:features/thing/model/part/resource.count.ts#count'))
            .toEqual({ kind: 'resource', name: 'count', parent: 'folder:features/thing/model/part', type: '0 | 1', public: 'read', exported: true });
        expect(Object.keys(document.nodes).some(id => id.includes('hidden'))).toBe(false);
    });

    it('lists the components and resources no module exports that systems use, in the module holding their file', async () => {
        const accessOf: AccessOf = () => ({ read: ['velocity', 'mass'], write: ['summary'], add: [], remove: [], despawns: false });
        const document = await architectureOf({
            'model/index.ts': "export * from './system.move.js';\n",
            'model/internal/component.velocity.ts': component('velocity', 'number'),
            'model/internal/component.unused.ts': component('unused', 'number'),
            'model/plugin.view/resource.summary.ts': "export const summary = Symbol();\n\ndeclare module '@adobe/ecs' {\n    interface Resources {\n        [summary]: { type: string; default: '' };\n    }\n}\n",
            'model/system.move.ts': [
                "import { System } from '@adobe/ecs';",
                "import { velocity } from './internal/component.velocity.js';",
                "import { summary } from './plugin.view/resource.summary.js';",
                'const mass = Symbol();',
                "declare module '@adobe/ecs' {\n    interface Components {\n        [mass]: { type: number; public: false };\n    }\n}",
                'export const move = System.create({}, () => { void velocity; void mass; void summary; });',
            ].join('\n'),
        }, 'app', undefined, accessOf);
        expect(factsOf(document, 'component:model/internal/component.velocity.ts#velocity'))
            .toEqual({ kind: 'component', name: 'velocity', parent: 'folder:model', type: 'number', public: true, exported: false });
        expect(factsOf(document, 'component:model/system.move.ts#mass')).toMatchObject({ parent: 'folder:model', public: false, exported: false });
        expect(factsOf(document, 'resource:model/plugin.view/resource.summary.ts#summary')).toMatchObject({ parent: 'folder:model', exported: false });
        expect(Object.keys(document.nodes).some(id => id.includes('unused'))).toBe(false);
        expect(factsOf(document, 'system:model/system.move.ts#move')).toMatchObject({
            reads: ['component:model/internal/component.velocity.ts#velocity', 'component:model/system.move.ts#mass'],
            writes: ['resource:model/plugin.view/resource.summary.ts#summary'],
        });
    });

    it('lists systems, how each runs, what it matches and uses, its group\'s members and its input\'s fields', async () => {
        const accessOf: AccessOf = () => ({ read: ['velocity'], write: ['position'], add: [], remove: [], despawns: false });
        const document = await architectureOf({
            'model/index.ts': "export * from './component.position.js';\nexport * from './system.move.js';\n",
            'model/component.position.ts': component('position', 'number'),
            'model/system.move.ts': [
                "import { Query, System } from '@adobe/ecs';",
                "import { position } from './component.position.js';",
                "/** Moves. */",
                "export const move: System = System.create({ kernel: 'gpu', components: { with: [position], not: [hidden] } }, row => {});",
                "export const spawn: System<{ readonly count: number }> = System.create({}, () => {});",
                "export const frame = System.create({ systems: [move, spawn] });",
            ].join('\n'),
        }, 'app', undefined, accessOf);
        const move = document.nodes['system:model/system.move.ts#move'];
        expect(move).toMatchObject({
            kind: 'system', name: 'move', parent: 'folder:model', runs: 'gpu kernel', doc: 'Moves.', line: 4, file: 'model/system.move.ts',
            query: { with: ['position'], not: ['hidden'], where: false },
            reads: [], writes: ['component:model/component.position.ts#position'], adds: [], removes: [], deletes: [],
        });
        expect(factsOf(document, 'system:model/system.move.ts#spawn')).toMatchObject({ runs: 'system', input: ['field:model/system.move.ts#spawn.count'] });
        expect(factsOf(document, 'field:model/system.move.ts#spawn.count')).toEqual({ kind: 'field', name: 'count', parent: 'system:model/system.move.ts#spawn', type: 'number' });
        expect(factsOf(document, 'system:model/system.move.ts#frame')).toMatchObject({ runs: 'group', group: ['system:model/system.move.ts#move', 'system:model/system.move.ts#spawn'] });
    });

    it('lists the components of the entities a system deletes, by the query it finds them by', async () => {
        const accessOf: AccessOf = () => ({ read: [], write: [], add: [], remove: [], despawns: true });
        const document = await architectureOf({
            'model/index.ts': [
                "export * from './component.todo.js';", "export * from './component.done.js';", "export * from './index.by-done.js';",
                "export * from './system.delete-todo.js';", "export * from './system.clear-done.js';", "export * from './system.bury.js';",
                "export * from './system.sweep.js';", "export * from './system.drop.js';",
            ].join('\n'),
            'model/component.todo.ts': component('todo', 'true'),
            'model/component.done.ts': component('done', 'boolean'),
            'model/index.by-done.ts': [
                "import { Index, Query } from '@adobe/ecs';", "import { done } from './component.done.js';", "import { todo } from './component.todo.js';",
                "export const byDone = Index.create({ key: [done], with: [todo] });",
            ].join('\n'),
            // Its own query's: despawning the row it runs on.
            'model/system.delete-todo.ts': [
                "import { Query, System } from '@adobe/ecs';", "import { todo } from './component.todo.js';",
                "export const deleteTodo = System.create({ target: 'entity', components: { with: [todo] } }, (row, { commands }) => {",
                "    commands.despawn(row.entity);", "});",
            ].join('\n'),
            // A lookup's index's: despawning the rows a constant holds.
            'model/system.clear-done.ts': [
                "import { System } from '@adobe/ecs';", "import { byDone } from './index.by-done.js';",
                "export const clearDone = System.create({ lookup: { byDone: { index: byDone } } }, ({ lookup, commands }) => {",
                "    const found = lookup.byDone(true);", "    for (let i = 0; i < found.length; i++) commands.despawn(found.at(i).entity);", "});",
            ].join('\n'),
            // despawnWhere's, written in place and named.
            'model/system.bury.ts': [
                "import { Query, System } from '@adobe/ecs';", "import { done } from './component.done.js';",
                "export const bury = System.create({}, ({ commands }) => { commands.despawnWhere({ with: [done] }); });",
            ].join('\n'),
            'model/system.sweep.ts': [
                "import { Query, System } from '@adobe/ecs';", "import { todo } from './component.todo.js';", "const all = Query.create({ with: [todo] });",
                "export const sweep = System.create({}, ({ commands }) => { commands.despawnWhere(all); });",
            ].join('\n'),
            // A query its own declaration spreads.
            'model/system.drop.ts': [
                "import { Query, System } from '@adobe/ecs';", "import { done } from './component.done.js';", "const finished = Query.create({ with: [done] });",
                "export const drop = System.create({ components: { ...finished } }, (row, { commands }) => { commands.despawn(row.entity); });",
            ].join('\n'),
        }, 'app', undefined, accessOf);
        const todo = 'component:model/component.todo.ts#todo', done = 'component:model/component.done.ts#done';
        expect(document.nodes['system:model/system.delete-todo.ts#deleteTodo']).toMatchObject({ deletes: [todo] });
        expect(document.nodes['system:model/system.clear-done.ts#clearDone']).toMatchObject({ deletes: [todo] });
        expect(document.nodes['system:model/system.bury.ts#bury']).toMatchObject({ deletes: [done] });
        expect(document.nodes['system:model/system.sweep.ts#sweep']).toMatchObject({ deletes: [todo] });
        expect(document.nodes['system:model/system.drop.ts#drop']).toMatchObject({ query: { with: ['finished'], not: [], where: false }, deletes: [done] });
    });

    it('lists no deletes for a system that despawns nothing', async () => {
        const accessOf: AccessOf = () => ({ read: [], write: [], add: [], remove: [], despawns: false });
        const document = await architectureOf({
            'model/index.ts': "export * from './component.todo.js';\nexport * from './system.keep.js';\n",
            'model/component.todo.ts': component('todo', 'true'),
            'model/system.keep.ts': [
                "import { Query, System } from '@adobe/ecs';", "import { todo } from './component.todo.js';",
                "export const keep = System.create({ components: { with: [todo] } }, row => {});",
            ].join('\n'),
        }, 'app', undefined, accessOf);
        expect(document.nodes['system:model/system.keep.ts#keep']).toMatchObject({ deletes: [] });
    });

    it('orders features by what they depend on, and a feature\'s layers model, elements, view', async () => {
        const layer = (path: string, imports = ''): Record<string, string> => ({ [`${path}/index.ts`]: `${imports}export {};\n` });
        const document = await architectureOf({
            ...layer('features/a/view', "import '../../b/model/index.js';\n"),
            ...layer('features/a/elements'),
            ...layer('features/a/model'),
            ...layer('features/b/model', "import '../../c/model/index.js';\n"),
            ...layer('features/c/model'),
            ...layer('test/helpers/model'),
        }, 'app');
        const ordered = (parent: string): string[] => childrenOf(document, parent)
            .sort((a, b) => (document.nodes[a]?.kind === 'folder' && document.nodes[b]?.kind === 'folder' ? document.nodes[a].order - document.nodes[b].order : 0));
        expect(ordered('folder:.')).toEqual(['folder:features', 'folder:test']);
        expect(ordered('folder:features')).toEqual(['folder:features/c', 'folder:features/b', 'folder:features/a']);
        expect(ordered('folder:features/a')).toEqual(['folder:features/a/model', 'folder:features/a/elements', 'folder:features/a/view']);
    });

    it('lists elements, their properties and events with detail fields, plugins, connects, definitions and listeners mapping event fields to inputs', async () => {
        const accessOf: AccessOf = () => ({ read: [], write: [], add: [], remove: [], despawns: false });
        const document = await architectureOf({
            'elements/index.ts': "export * from './element.base-list.js';\nexport * from './element.todo-list.js';\nexport * from './elements.lists.js';\n",
            'elements/element.base-list.ts': [
                'export class BaseList extends HTMLElement {',
                '    /** Rows shown. */',
                '    count: number = 0;',
                '    get range(): number { return 0; }',
                '}',
                "type BaseListEvents = { readonly 'list-range': CustomEvent<number> };",
                'declare global {',
                "    interface HTMLElementTagNameMap { 'base-list': BaseList }",
                '    interface HTMLElementEventMap extends BaseListEvents {}',
                '}',
            ].join('\n'),
            'elements/element.todo-list.ts': [
                "import { BaseList } from './element.base-list.js';",
                'export class TodoList extends BaseList {}',
                'type Added = { readonly label: string };',
                'declare global {',
                "    interface HTMLElementTagNameMap { 'todo-list': TodoList }",
                "    interface HTMLElementEventMap { 'todo-add': CustomEvent<Added>; 'todo-clear': CustomEvent<{ readonly all: boolean }> }",
                '}',
            ].join('\n'),
            'elements/elements.lists.ts': [
                "import { TodoList } from './element.todo-list.js';",
                '/** The lists. */',
                "export const lists = { 'todo-list': TodoList };",
            ].join('\n'),
            'view/index.ts': "export * from './plugin.js';\n",
            'view/plugin.ts': [
                "import { System } from '@adobe/ecs';",
                "import { BaseList, lists } from '../elements/index.js';",
                'const list = (): BaseList => new BaseList();',
                '/** Draws. */',
                'const draw: System = System.create(() => { const element = list(); element.count = element.range; });',
                'const add: System<{ readonly label: string; readonly at: number }> = System.create({}, () => {});',
                'export const listView = { systems: [draw, add], connect: (world: { run: (system: System, input?: object) => void }) => {',
                '    define(lists);',
                '    on(document, "list-range", () => world.run(draw));',
                '    on(document, "todo-add", e => world.run(add, { label: e.detail.label, at: entityOf(e) }));',
                '} };',
                'declare const on: (target: unknown, type: string, handler: (e: CustomEvent) => void) => void;',
            ].join('\n'),
        }, 'app', undefined, accessOf);
        const base = 'elements/element.base-list.ts#BaseList', todo = 'elements/element.todo-list.ts#TodoList', view = 'view/plugin.ts#listView';
        expect(factsOf(document, `element:${base}`)).toEqual({ kind: 'element', name: 'BaseList', parent: 'folder:elements', tag: 'base-list' });
        expect(factsOf(document, `element:${todo}`)).toEqual({ kind: 'element', name: 'TodoList', parent: 'folder:elements', tag: 'todo-list', extends: `element:${base}` });
        expect(factsOf(document, `property:${base}.count`)).toEqual({ kind: 'property', name: 'count', parent: `element:${base}`, type: 'number', get: true, set: true });
        expect(document.nodes[`property:${base}.count`]?.doc).toBe('Rows shown.');
        expect(factsOf(document, `property:${todo}.range`)).toEqual({ kind: 'property', name: 'range', parent: `element:${todo}`, type: 'number', get: true, set: false });
        expect(factsOf(document, `event:${base}.list-range`)).toEqual({ kind: 'event', name: 'list-range', eventName: 'list-range', parent: `element:${base}`, type: 'CustomEvent<number>' });
        expect(factsOf(document, `event:${todo}.todo-add`)).toEqual({ kind: 'event', name: 'todo-add', eventName: 'todo-add', parent: `element:${todo}`, type: 'CustomEvent<Added>', expanded: '{ label: string }', fields: [`field:${todo}.todo-add.label`] });
        expect(factsOf(document, `field:${todo}.todo-clear.all`)).toEqual({ kind: 'field', name: 'all', parent: `event:${todo}.todo-clear`, type: 'boolean' });
        expect(factsOf(document, `plugin:${view}`)).toEqual({ kind: 'plugin', name: 'listView', parent: 'folder:view' });
        expect(factsOf(document, 'system:view/plugin.ts#draw')).toMatchObject({
            parent: `plugin:${view}`, reads: [`property:${base}.range`], writes: [`property:${base}.count`],
        });
        expect(factsOf(document, `connect:${view}`)).toEqual({ kind: 'connect', name: 'connect', parent: `plugin:${view}`, defines: ['definitions:elements/elements.lists.ts#lists'], connects: [] });
        expect(factsOf(document, 'definitions:elements/elements.lists.ts#lists')).toEqual({ kind: 'definitions', name: 'lists', parent: 'folder:elements', tags: [`element:${todo}`] });
        expect(document.nodes['definitions:elements/elements.lists.ts#lists']?.doc).toBe('The lists.');
        expect(factsOf(document, `listener:${view}.list-range`)).toEqual({
            kind: 'listener', name: 'list-range', parent: `connect:${view}`, event: 'list-range',
            events: [`event:${base}.list-range`, `event:${todo}.list-range`], runs: [{ system: 'system:view/plugin.ts#draw', fields: {} }],
        });
        expect(factsOf(document, `listener:${view}.todo-add`)).toMatchObject({
            events: [`event:${todo}.todo-add`],
            runs: [{ system: 'system:view/plugin.ts#add', fields: { 'field:view/plugin.ts#add.label': `field:${todo}.todo-add.label`, 'field:view/plugin.ts#add.at': 'entityOf(e)' } }],
        });
        const dangling = Object.entries(document.nodes).filter(([, node]) => node.parent !== undefined && document.nodes[node.parent] === undefined);
        expect(dangling).toEqual([]);
    });

    it('shows a named type as written and its expansion, through aliases, interfaces and imports, its fields as nodes', async () => {
        const document = await architectureOf({
            'model/index.ts': "export * from './system.select.js';\n",
            'model/types.ts': [
                'export interface Range { readonly start: number; readonly end?: number }',
                'export type Span = Range;',
                'export type Box = { readonly range: Range };',
            ].join('\n'),
            'model/system.select.ts': [
                "import { System } from '@adobe/ecs';",
                "import type { Span, Box } from './types.js';",
                'type Local = { readonly at: number };',
                'export const select: System<Span> = System.create({}, () => {});',
                'export const place: System<Local> = System.create({}, () => {});',
                'export const frame: System<Box> = System.create({}, () => {});',
                'export const inline: System<{ readonly count: number }> = System.create({}, () => {});',
                'export const outside: System<Element> = System.create({}, () => {});',
            ].join('\n'),
        }, 'app');
        const at = 'model/system.select.ts';
        expect(factsOf(document, `system:${at}#select`)).toMatchObject({ inputType: 'Span', expanded: '{ start: number; end?: number }', input: [`field:${at}#select.start`, `field:${at}#select.end`] });
        expect(document.nodes[`field:${at}#select.start`]).toMatchObject({ type: 'number', file: 'model/types.ts', line: 1 });
        expect(factsOf(document, `system:${at}#place`)).toMatchObject({ inputType: 'Local', expanded: '{ at: number }' });
        expect(factsOf(document, `system:${at}#frame`)).toMatchObject({ inputType: 'Box', expanded: '{ range: Range }' });
        expect(factsOf(document, `field:${at}#frame.range`)).toMatchObject({ type: 'Range', expanded: '{ start: number; end?: number }' });
        const inline = factsOf(document, `system:${at}#inline`);
        expect(inline).toMatchObject({ inputType: '{ count: number }', input: [`field:${at}#inline.count`] });
        expect(inline).not.toHaveProperty('expanded');
        expect(factsOf(document, `system:${at}#outside`)).toMatchObject({ inputType: 'Element' });
        expect(factsOf(document, `system:${at}#outside`)).not.toHaveProperty('input');
    });

    it('connects the plugins a connect names through a namespace of their layer\'s index', async () => {
        const document = await architectureOf({
            'features/a/view/index.ts': "export * from './plugin.js';\n",
            'features/a/view/plugin.ts': [
                "import * as BView from '../../b/view/index.js';",
                'export const plugin = { systems: [], connect: (world: unknown) => BView.plugin.connect(world) };',
            ].join('\n'),
            'features/b/view/index.ts': "export * from './plugin.js';\n",
            'features/b/view/plugin.ts': 'export const plugin = { systems: [], connect: (world: unknown) => () => world };\n',
        }, 'app');
        expect(factsOf(document, 'plugin:features/a/view/plugin.ts#plugin')).toEqual({ kind: 'plugin', name: 'plugin', parent: 'folder:features/a/view' });
        expect(factsOf(document, 'connect:features/a/view/plugin.ts#plugin')).toMatchObject({ connects: ['plugin:features/b/view/plugin.ts#plugin'] });
    });

    it('names a listener\'s run whose system isn\'t a node', async () => {
        const document = await architectureOf({
            'view/index.ts': "export * from './plugin.js';\n",
            'view/plugin.ts': [
                "import { System } from '@adobe/ecs';",
                'const hidden = System.create(() => {});',
                'export const pageView = { systems: [], connect: (world: { run: (system: System) => void }) => {',
                '    on(document, "page-open", () => world.run(hidden));',
                '} };',
                'declare const on: (target: unknown, type: string, handler: () => void) => void;',
            ].join('\n'),
        }, 'app');
        expect(factsOf(document, 'listener:view/plugin.ts#pageView.page-open')).toMatchObject({
            runs: [{ system: 'system:view/plugin.ts#hidden', name: 'hidden', fields: {} }],
        });
    });

    it('lists indexes, their keys and queries, and the lookups of systems on them, each index once, watched or not', async () => {
        const document = await architectureOf({
            'model/index.ts': [
                "export * from './component.done.js';", "export * from './component.order.js';", "export * from './component.todo.js';",
                "export * from './component.hidden.js';", "export * from './query.shown.js';", "export * from './index.by-done.js';", "export * from './index.shown.js';",
            ].join('\n'),
            'model/component.done.ts': component('done', 'boolean'),
            'model/component.order.ts': component('order', 'number'),
            'model/component.todo.ts': component('todo', 'true'),
            'model/component.hidden.ts': component('hidden', 'true'),
            'model/query.shown.ts': "import { Query } from '@adobe/ecs';\nimport { todo } from './component.todo.js';\nimport { hidden } from './component.hidden.js';\nexport const shown = Query.create({ with: [todo], not: [hidden] });\n",
            'model/index.by-done.ts': [
                "import { Index, Query } from '@adobe/ecs';", "import { done } from './component.done.js';", "import { order } from './component.order.js';",
                "import { todo } from './component.todo.js';", '/** By done, in order. */',
                'export const byDone = Index.create({ key: [done, order], sorted: true, with: [todo] });',
            ].join('\n'),
            'model/index.shown.ts': "import { Index } from '@adobe/ecs';\nimport { order } from './component.order.js';\nimport { shown } from './query.shown.js';\nexport const byOrder = Index.create({ key: [order], unique: true, ...shown });\n",
            'view/index.ts': "export * from './system.bind.js';\n",
            'view/system.bind.ts': [
                "import { Index, System } from '@adobe/ecs';", "import { byDone, byOrder, done } from '../model/index.js';",
                'const flagged = Index.create({ key: [done] });',
                'export const bind = System.create({ lookup: { watched: { index: byDone, changed: true }, read: { index: byOrder }, again: { index: byOrder }, own: { index: flagged } } }, () => {});',
            ].join('\n'),
        }, 'app');
        const at = (file: string, name: string): string => `component:model/component.${file}.ts#${name}`;
        expect(document.nodes['index:model/index.by-done.ts#byDone']).toMatchObject({
            kind: 'index', name: 'byDone', parent: 'folder:model', key: [at('done', 'done'), at('order', 'order')], query: { with: [at('todo', 'todo')], not: [] },
            sorted: true, unique: false, exported: true, doc: 'By done, in order.', line: 6,
        });
        expect(factsOf(document, 'index:model/index.shown.ts#byOrder')).toMatchObject({
            key: [at('order', 'order')], query: { with: [at('todo', 'todo')], not: [at('hidden', 'hidden')] }, sorted: false, unique: true, exported: true,
        });
        expect(factsOf(document, 'index:view/system.bind.ts#flagged')).toMatchObject({ parent: 'folder:view', key: [at('done', 'done')], exported: false });
        expect(factsOf(document, 'system:view/system.bind.ts#bind')).toMatchObject({
            lookups: [
                { index: 'index:model/index.by-done.ts#byDone', changed: true },
                { index: 'index:model/index.shown.ts#byOrder', changed: false },
                { index: 'index:view/system.bind.ts#flagged', changed: false },
            ],
        });
    });

    it('lists archetypes, TypeSpaces\' components, in order through spreads and named lists, their operations and the systems spawning them', async () => {
        const typeSpace = (name: string, type: string): string =>
            `import type { Archetype } from '@adobe/ecs';\nimport type { components } from './components.js';\nexport type ${type} = Archetype.Row<typeof components>;\nexport * as ${type} from './index.js';\n`;
        const document = await architectureOf({
            'model/index.ts': "export * from './component.name.js';\nexport * from './thing/thing.js';\nexport * from './big-thing/big-thing.js';\n",
            'model/component.name.ts': component('name', 'string'),
            'model/internal/component.size.ts': component('size', 'number'),
            'model/internal/component.hidden.ts': component('hidden', 'true'),
            'model/internal/list.parts.ts': "import { size } from './component.size.js';\nexport const parts = [size];\n",
            'model/thing/thing.ts': typeSpace('thing', 'Thing'),
            'model/thing/index.ts': "export * from './components.js';\nexport * from './grow.js';\nexport * from './by-name.js';\n",
            'model/thing/components.ts': "import { name } from '../component.name.js';\nimport { parts } from '../internal/list.parts.js';\n/** A thing. */\nexport const components = [name, ...parts] as const;\n",
            'model/thing/grow.ts': "import { System } from '@adobe/ecs';\nimport { size } from '../internal/component.size.js';\nexport const grow = System.create({ components: { with: [size] } }, row => { row[size] += 1; });\n",
            'model/thing/by-name.ts': "import { Index } from '@adobe/ecs';\nimport { name } from '../component.name.js';\nexport const byName = Index.create({ key: [name] });\n",
            'model/big-thing/big-thing.ts': typeSpace('big-thing', 'BigThing'),
            'model/big-thing/index.ts': "export * from './components.js';\n",
            'model/big-thing/components.ts': "import { hidden } from '../internal/component.hidden.js';\nimport { Thing } from '../thing/thing.js';\nexport const components = [hidden, ...Thing.components] as const;\n",
            'act/index.ts': "export * from './system.add.js';\nexport * from './system.extend.js';\n",
            'act/system.add.ts': "import { System } from '@adobe/ecs';\nimport { Thing } from '../model/index.js';\nexport const add = System.create({}, ({ commands }) => { commands.spawn(Thing.components)({}); });\n",
            'act/system.extend.ts': "import { System } from '@adobe/ecs';\nimport { Thing } from '../model/index.js';\nimport { hidden } from '../model/internal/component.hidden.js';\nexport const extend = System.create({}, ({ commands }) => { commands.spawn([...Thing.components, hidden])({}); });\n",
        }, 'app');
        const size = 'component:model/internal/component.size.ts#size', name = 'component:model/component.name.ts#name', hidden = 'component:model/internal/component.hidden.ts#hidden';
        expect(document.nodes['archetype:model/thing/components.ts#components']).toEqual({
            kind: 'archetype', name: 'Thing', parent: 'folder:model/thing', typeSpace: 'folder:model/thing',
            operations: ['index:model/thing/by-name.ts#byName', 'system:model/thing/grow.ts#grow'], members: [name, size],
            spawnedBy: ['system:act/system.add.ts#add', 'system:act/system.extend.ts#extend'], exported: true,
            doc: 'A thing.', source: 'export const components = [name, ...parts] as const;', file: 'model/thing/components.ts', line: 4,
        });
        expect(factsOf(document, 'archetype:model/big-thing/components.ts#components')).toMatchObject({ name: 'BigThing', members: [hidden, name, size], spawnedBy: [], operations: [] });
        expect(factsOf(document, size)).toMatchObject({ parent: 'folder:model', exported: false });
    });

    it('takes a part named like a layer, a TypeSpace `model/model/`, for no layer', async () => {
        const document = await architectureOf({
            'model/index.ts': "export * from './model/model.js';\n",
            'model/model/model.ts': "export type Model = { readonly size: number };\nexport * as Model from './index.js';\n",
            'model/model/index.ts': "export * from './component.size.js';\n",
            'model/model/component.size.ts': component('size', 'number'),
        }, 'app');
        expect(factsOf(document, 'folder:model')).toMatchObject({ layer: true });
        expect(factsOf(document, 'folder:model/model')).toMatchObject({ module: true, layer: false });
    });
});
