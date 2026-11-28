// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from 'vitest';
import { map } from './map.js';

const component = (name: string, type: string): string =>
    `export const ${name} = Symbol();\n\ndeclare module '@adobe/ecs' {\n    interface Components {\n        [${name}]: { type: ${type} };\n    }\n}\n`;

describe('map', () => {
    it('nests folders holding modules, each module listing what it declares', async () => {
        const { root } = await map({
            'features/thing/model/index.ts': "export * from './component.size.js';\n",
            'features/thing/model/component.size.ts': `/** How big. */\n${component('size', 'number')}`,
            'features/thing/model/internal/component.hidden.ts': component('hidden', 'true'),
            'features/thing/model/system.grow.ts': component('mass', 'number').replace('export const', 'const'),
            'features/thing/model/part/index.ts': "export * from './resource.count.js';\n",
            'features/thing/model/part/resource.count.ts':
                "export const count = Symbol();\n\ndeclare module '@adobe/ecs' {\n    interface Resources {\n        [count]: { type: 0 | 1; default: 0 };\n    }\n}\n",
            'notes/README.md': '# notes\n',
        }, 'app');
        expect(root.name).toBe('app');
        const thing = root.folders[0]?.folders[0];
        expect(root.folders.map(folder => folder.path)).toEqual(['features']);
        expect(thing?.module).toBe(false);
        const model = thing?.folders[0];
        expect(model?.module).toBe(true);
        expect(model?.declarations).toEqual([{
            kind: 'component', name: 'size', type: 'number', public: true, doc: 'How big.', record: '[size]: { type: number };', file: 'features/thing/model/component.size.ts', line: 6,
        }]);
        expect(model?.folders.map(folder => [folder.name, folder.declarations.map(declaration => `${declaration.kind} ${declaration.name} : ${declaration.type}`)]))
            .toEqual([['part', ['resource count : 0 | 1']]]);
    });

    it('lists the systems a module exports, how each runs and what it matches', async () => {
        const { root } = await map({
            'model/index.ts': "export * from './system.move.js';\n",
            'model/system.move.ts': [
                "import { Query, System } from '@adobe/ecs';",
                "/** Moves. */",
                "export const move: System = System.create({ kernel: 'gpu', components: { query: Query.create({ with: [velocity, position], not: [hidden] }) } }, row => {});",
                "export const spawn: System<{ readonly count: number }> = System.create({}, () => {});",
                "export const frame = System.create({ systems: [move, spawn] });",
                "export const shown = System.entered({ query: visible }, () => {});",
                "const hiddenOne = System.create({}, () => {});",
            ].join('\n'),
        }, 'app');
        const systems = root.folders[0]?.systems ?? [];
        expect(systems[0]?.doc).toBe('Moves.');
        expect(systems[2]?.source).toBe('export const frame = System.create({ systems: [move, spawn] });');
        expect(systems[0]?.line).toBe(3);
        expect(systems.map(({ file: _, doc: __, source: ___, line: ____, ...system }) => system)).toEqual([
            { name: 'move', runs: 'gpu kernel', query: { with: ['velocity', 'position'], not: ['hidden'], where: false } },
            { name: 'spawn', runs: 'system', input: '{ readonly count: number }' },
            { name: 'frame', runs: 'group', systems: ['move', 'spawn'] },
            { name: 'shown', runs: 'entered', query: { with: ['visible'], not: [], where: false } },
        ]);
    });

    it('orders features by what they depend on, and a feature\'s layers model, elements, view', async () => {
        const layer = (path: string, imports = ''): Record<string, string> => ({ [`${path}/index.ts`]: `${imports}export {};\n` });
        const { root } = await map({
            ...layer('features/a/view', "import '../../b/model/index.js';\n"),
            ...layer('features/a/elements'),
            ...layer('features/a/model'),
            ...layer('features/b/model', "import '../../c/model/index.js';\n"),
            ...layer('features/c/model'),
            ...layer('test/helpers/model'),
        }, 'app');
        expect(root.folders.map(folder => folder.name)).toEqual(['features', 'test']);
        const features = root.folders[0]?.folders ?? [];
        expect(features.map(folder => folder.name)).toEqual(['c', 'b', 'a']);
        expect(features[2]?.folders.map(folder => [folder.name, folder.layer])).toEqual([['model', true], ['elements', true], ['view', true]]);
    });

    it('lists elements\' properties and events, the element properties view systems get and set, and the events a plugin\'s connect runs systems for', async () => {
        const { root } = await map({
            'elements/index.ts': "export * from './element.base-list.ts';\n".replace('.ts', '.js'),
            'elements/element.base-list.ts': [
                'export class BaseList extends HTMLElement {',
                '    /** Rows shown. */',
                '    count = 0;',
                '    get range(): number { return 0; }',
                '}',
                "type BaseListEvents = { readonly 'list-range': CustomEvent<number> };",
                'declare global {',
                "    interface HTMLElementTagNameMap { 'base-list': BaseList }",
                '    interface HTMLElementEventMap extends BaseListEvents {}',
                '}',
            ].join('\n'),
            'view/index.ts': "export * from './plugin.list-view.js';\n",
            'view/plugin.list-view.ts': [
                "import { System } from '@adobe/ecs';",
                "import { BaseList } from '../elements/index.js';",
                'const list = (): BaseList => new BaseList();',
                '/** Draws. */',
                'const draw: System = System.create(() => { const element = list(); element.count = element.range; });',
                'export const listView = { systems: [draw], connect: (world: { run: (system: System) => void }) => on(document, "list-range", () => world.run(draw)) };',
                'declare const on: (target: unknown, type: string, handler: () => void) => void;',
            ].join('\n'),
        }, 'app');
        const [elements, view] = root.folders;
        expect(elements?.elements.map(element => [element.tag, element.properties.map(property => [property.name, property.get, property.set]), element.events.map(event => [event.name, event.type])]))
            .toEqual([['base-list', [['count', true, true], ['range', true, false]], [['list-range', 'CustomEvent<number>']]]]);
        const draw = view?.plugins[0]?.systems[0];
        expect(draw?.name).toBe('draw');
        expect(view?.plugins[0]?.connect?.listeners.map(listener => [listener.event, listener.runs])).toEqual([['list-range', [{ system: 'view/plugin.list-view.ts#draw', name: 'draw', input: '' }]]]);
    });
});
