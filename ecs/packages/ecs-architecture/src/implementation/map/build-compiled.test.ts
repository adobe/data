// © 2026 Adobe. MIT License. See /LICENSE for details.
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { architectureOf } from '../../map.js';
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

export const moveOnCpu = System.create({ kernel: true, components: { query: Query.create({ with: [velocity, position] }) } }, row => {
    row[position] = Vec2.add(row[position], row[velocity]);
});

export const move = System.create({ kernel: 'gpu', components: { query: Query.create({ with: [velocity, position] }) } }, row => {
    row[position] = Vec2.add(row[position], row[velocity]);
});

export const drift = System.create({ components: { query: Query.create({ with: [velocity, position] }) } }, row => {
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
            'model/system.move.ts': `import { Query, System, Vec2 } from '@adobe/ecs';\nimport { position, velocity } from './index.js';\n\nexport const move = System.create({ kernel: 'gpu', components: { query: Query.create({ with: [velocity, position] }) } }, row => {\n    row[position] = Vec2.add(row[position], row[velocity]);\n});\n`,
        };
        const { nodes } = await architectureOf(apart, 'app', undefined, undefined, await loadCompiledOf(sourceFolder, apart));
        expect(nodes['system:model/system.move.ts#move']).toMatchObject({ compiled: { wasm: { state: 'compiled' }, wgsl: { state: 'compiled' } } });
    });

    it('gives a module the build fails to compile no compiled forms, and the rest of the map as it is', async () => {
        const broken = { ...files, 'model/motion.ts': `${motion}\nexport const broken = System.create({ kernel: true, components: { query: Query.create({ with: [position] }) } }, row => {\n    console.log(row[position]);\n});\n` };
        const compiledOf = await loadCompiledOf(sourceFolder, broken);
        const { nodes } = await architectureOf(broken, 'app', undefined, undefined, compiledOf);
        expect(nodes['system:model/motion.ts#move']).toBeDefined();
        expect(Object.values(nodes).some(each => each.kind === 'system' && each.compiled !== undefined)).toBe(false);
    });
});
