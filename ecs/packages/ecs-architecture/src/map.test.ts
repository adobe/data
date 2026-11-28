// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from 'vitest';
import { map } from './map.js';

const component = (name: string, type: string): string =>
    `export const ${name} = Symbol();\n\ndeclare module '@adobe/ecs' {\n    interface Components {\n        [${name}]: { type: ${type} };\n    }\n}\n`;

describe('map', () => {
    it('nests folders holding modules, each module listing what it declares', async () => {
        const { root } = await map({
            'features/thing/model/index.ts': "export * from './component.size.js';\n",
            'features/thing/model/component.size.ts': component('size', 'number'),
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
        expect(model?.declarations).toEqual([{ kind: 'component', name: 'size', type: 'number', file: 'features/thing/model/component.size.ts' }]);
        expect(model?.folders.map(folder => [folder.name, folder.declarations.map(declaration => `${declaration.kind} ${declaration.name} : ${declaration.type}`)]))
            .toEqual([['part', ['resource count : 0 | 1']]]);
    });
});
