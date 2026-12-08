// © 2026 Adobe. MIT License. See /LICENSE for details.
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { architectureOf } from '../../map.js';
import { loadBuildAccess } from './build-access.js';
import { loadCompiledOf } from './build-compiled.js';

/** A source folder that isn't on disk, under this package, so its imports find the package's `@adobe/ecs`. */
const sourceFolder = fileURLToPath(new URL('./compiled-fixture', import.meta.url));

/** Systems declared beside the components they use, so the build sees every layout. */
const motion = `import { Query, System, Vec2 } from '@adobe/ecs';

export const position = Symbol();
export const velocity = Symbol();

declare module '@adobe/ecs' {
    interface Components {
        [position]: { type: Vec2 };
        [velocity]: { type: Vec2 };
    }
}

export const moveOnCpu = System.create({ kernel: true, components: { with: [velocity, position] } }, row => {
    row[position] = Vec2.add(row[position], row[velocity]);
});

export const move = System.create({ kernel: 'gpu', components: { with: [velocity, position] } }, row => {
    row[position] = Vec2.add(row[position], row[velocity]);
});

export const drift = System.create({ components: { with: [velocity, position] } }, row => {
    row[position] = Vec2.add(row[position], row[velocity]);
});

export const draw = System.render({ shader: { accessors: { dotPosition: position } } }, () => {});

export const log = System.create(() => {
    console.log('ran');
});
`;

const files = { 'model/index.ts': "export * from './motion.js';\n", 'model/motion.ts': motion };

describe('loadCompiledOf', () => {
    it('gives each system the forms the build compiles it to, and those it would compile to if declared so', async () => {
        const compiledOf = await loadCompiledOf(sourceFolder, files);
        expect(compiledOf).toBeDefined();
        const { nodes } = await architectureOf(files, 'app', undefined, undefined, compiledOf);
        const node = (name: string) => {
            const found = nodes[`system:model/motion.ts#${name}`];
            return found?.kind === 'system' ? found.compiled : undefined;
        };
        expect(node('moveOnCpu')).toMatchObject({
            runsOn: expect.stringContaining('WASM'),
            js: { state: 'compiled', code: expect.stringContaining('export const create') },
            wasm: { state: 'compiled', code: expect.stringContaining('(module') },
            wgsl: { state: 'eligible', code: expect.stringContaining('@compute'), reason: expect.stringContaining('kernel: "gpu"') },
        });
        expect(node('move')).toMatchObject({
            runsOn: expect.stringContaining('compute shader'),
            js: { state: 'compiled' },
            wgsl: { state: 'compiled', code: expect.stringContaining('@compute') },
        });
        expect(node('drift')).toMatchObject({ js: { state: 'compiled' }, wgsl: { state: 'eligible' } });
        expect(node('draw')).toBeUndefined();
        expect(node('log')).toBeUndefined();
    });

    it('lays out the components a system imports, through re-exports, as the world does when it registers it', async () => {
        const component = (name: string): string =>
            `import type { Vec2 } from '@adobe/ecs';\n\nexport const ${name} = Symbol();\n\ndeclare module '@adobe/ecs' {\n    interface Components {\n        [${name}]: { type: Vec2 };\n    }\n}\n`;
        const apart = {
            'model/index.ts': "export * from './component.position.js';\nexport * from './component.velocity.js';\nexport * from './system.move.js';\n",
            'model/component.position.ts': component('position'),
            'model/component.velocity.ts': component('velocity'),
            'model/system.move.ts': `import { Query, System, Vec2 } from '@adobe/ecs';\nimport { position, velocity } from './index.js';\n\nexport const move = System.create({ kernel: 'gpu', components: { with: [velocity, position] } }, row => {\n    row[position] = Vec2.add(row[position], row[velocity]);\n});\n`,
        };
        const { nodes } = await architectureOf(apart, 'app', undefined, undefined, await loadCompiledOf(sourceFolder, apart));
        expect(nodes['system:model/system.move.ts#move']).toMatchObject({ compiled: { wasm: { state: 'compiled' }, wgsl: { state: 'compiled' } } });
    });

    it('gives a module the build fails to compile no compiled forms, and the rest of the map as it is', async () => {
        const broken = { ...files, 'model/motion.ts': `${motion}\nexport const broken = System.create({ kernel: true, components: { with: [position] } }, row => {\n    console.log(row[position]);\n});\n` };
        const compiledOf = await loadCompiledOf(sourceFolder, broken);
        const { nodes } = await architectureOf(broken, 'app', undefined, undefined, compiledOf);
        expect(nodes['system:model/motion.ts#move']).toBeDefined();
        expect(Object.values(nodes).some(each => each.kind === 'system' && each.compiled !== undefined)).toBe(false);
    });

    it('reads keys named through a TypeSpace, `Todo.done`, as the components they are, compiling as their bindings do', async () => {
        const component = (name: string, type: string): string =>
            `import type { Vec2 } from '@adobe/ecs';\n\nexport const ${name} = Symbol();\n\ndeclare module '@adobe/ecs' {\n    interface Components {\n        [${name}]: { type: ${type} };\n    }\n}\n`;
        const system = (name: string, imports: string, space: string): string => `import { System, Vec2 } from '@adobe/ecs';\n${imports}\n
export const ${name} = System.create({ kernel: 'gpu', components: { with: [${space}velocity, ${space}position] } }, row => {
    row[${space}position] = Vec2.add(row[${space}position], row[${space}velocity]);
});
`;
        const app = {
            'model/index.ts': "export * from './todo/todo.js';\nexport * from './system.move.js';\nexport * from './system.move-plain.js';\n",
            'model/todo/todo.ts': "export type Todo = { readonly done: boolean };\nexport * as Todo from './index.js';\n",
            'model/todo/index.ts': "export * from './done.js';\nexport * from './position.js';\nexport * from './velocity.js';\n",
            'model/todo/done.ts': component('done', 'boolean'),
            'model/todo/position.ts': component('position', 'Vec2'),
            'model/todo/velocity.ts': component('velocity', 'Vec2'),
            'model/system.move.ts': system('move', "import { Todo } from './todo/todo.js';", 'Todo.'),
            'model/system.move-plain.ts': system('movePlain', "import { position } from './todo/position.js';\nimport { velocity } from './todo/velocity.js';", ''),
            'elements/index.ts': "export * from './element.todo-row.js';\n",
            'elements/element.todo-row.ts': "/** A row. */\nexport class TodoRow extends HTMLElement {\n    /** Whether it's done. */\n    done = false;\n}\n",
            'view/index.ts': "export * from './system.bind-rows.js';\n",
            'view/system.bind-rows.ts': "import { System } from '@adobe/ecs';\nimport { Todo } from '../model/index.js';\nimport { TodoRow } from '../elements/index.js';\n\nexport const bindRows = System.create({ readonly: true, components: { with: [Todo.done], changed: [Todo.done] } }, row => {\n    void new TodoRow();\n    console.log(row[Todo.done]);\n});\n",
        };
        const { nodes } = await architectureOf(app, 'app', undefined, await loadBuildAccess(), await loadCompiledOf(sourceFolder, app));
        const position = 'component:model/todo/position.ts#position', velocity = 'component:model/todo/velocity.ts#velocity', done = 'component:model/todo/done.ts#done';
        const move = nodes['system:model/system.move.ts#move'], plain = nodes['system:model/system.move-plain.ts#movePlain'];
        expect(move).toMatchObject({ reads: [position, velocity], writes: [position], compiled: { wgsl: { state: 'compiled' } } });
        expect(move?.kind === 'system' ? move.compiled : undefined).toEqual(plain?.kind === 'system' ? plain.compiled : undefined);
        expect(nodes['system:view/system.bind-rows.ts#bindRows']).toMatchObject({ reads: [done] });
    });
});
