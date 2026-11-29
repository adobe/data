// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from 'vitest';
import { architectureOf } from '../../map.js';
import { loadBuildAccess } from './build-access.js';

const component = (name: string): string =>
    `export const ${name} = Symbol();\n\ndeclare module '@adobe/ecs' {\n    interface Components {\n        [${name}]: { type: true };\n    }\n}\n`;

const system = (name: string, declaration: string, body: string): string =>
    `import { Query, System } from '@adobe/ecs';\nimport { todo } from './component.todo.js';\n\nexport const ${name} = System.create(${declaration}, ${body});\n`;

describe('loadBuildAccess', () => {
    it('says which systems despawn, as the build infers it, so the document lists what they delete', async () => {
        const accessOf = await loadBuildAccess();
        expect(accessOf).toBeDefined();
        const matching = '{ components: { query: Query.create({ with: [todo] }) } }';
        const document = await architectureOf({
            'model/index.ts': "export * from './component.todo.js';\nexport * from './system.remove-todo.js';\nexport * from './system.keep-todo.js';\nexport * from './system.clear.js';\n",
            'model/component.todo.ts': component('todo'),
            'model/system.remove-todo.ts': system('removeTodo', matching, '(row, { commands }) => { commands.despawn(row.entity); }'),
            'model/system.keep-todo.ts': system('keepTodo', matching, 'row => { void row[todo]; }'),
            'model/system.clear.ts': system('clear', '{}', '({ commands }) => { commands.despawnWhere(Query.create({ with: [todo] })); }'),
        }, 'app', undefined, accessOf);
        const todo = 'component:model/component.todo.ts#todo';
        expect(document.nodes['system:model/system.remove-todo.ts#removeTodo']).toMatchObject({ deletes: [todo] });
        expect(document.nodes['system:model/system.keep-todo.ts#keepTodo']).toMatchObject({ deletes: [] });
        expect(document.nodes['system:model/system.clear.ts#clear']).toMatchObject({ deletes: [todo] });
    });
});
