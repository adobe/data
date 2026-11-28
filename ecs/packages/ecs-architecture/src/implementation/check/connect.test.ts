// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from 'vitest';
import { check } from '../../check.js';

const rules = async (files: Record<string, string>): Promise<string[]> =>
    (await check(files)).filter(violation => violation.rule === 'connect-layer' || violation.rule === 'run-in-connect').map(violation => `${violation.rule} ${violation.file}`).sort();

const system = "import { System } from '@adobe/ecs';\n\n/** Adds. */\nexport const add: System = System.create(() => {});\n";

describe('connect-layer and run-in-connect', () => {
    it('lets a view\'s plugin connect, its handlers running systems', async () => {
        expect(await rules({
            'features/thing/model/index.ts': "export * from './system.add.js';\n",
            'features/thing/model/system.add.ts': system,
            'features/thing/view/index.ts': "export * from './plugin.thing-view.js';\n",
            'features/thing/view/plugin.thing-view.ts':
                "import { add } from '../model/index.js';\n\n/** Things. */\nexport const thingView = { systems: [], connect: (world: { run: (system: unknown) => void }) => { document.addEventListener('thing-add', () => world.run(add)); return () => {}; } };\n",
        })).toEqual([]);
    });
    it('rejects a model plugin with a connect, and a handler running a system outside one', async () => {
        expect(await rules({
            'features/thing/model/index.ts': "export * from './system.add.js';\nexport * from './plugin.thing-model.js';\n",
            'features/thing/model/system.add.ts': system,
            'features/thing/model/plugin.thing-model.ts': "import { add } from './system.add.js';\n\n/** Things. */\nexport const thingModel = { systems: [add], connect: () => () => {} };\n",
            'features/main/view/index.ts': 'export {};\n',
            'features/main/view/entry.page.ts':
                "import { add } from '../../thing/model/index.js';\n\ndeclare const world: { run: (system: unknown) => void };\ndocument.addEventListener('thing-add', () => world.run(add));\nReflect.set(globalThis, 'probe', () => world.run(add));\n",
        })).toEqual(['connect-layer features/thing/model/plugin.thing-model.ts', 'run-in-connect features/main/view/entry.page.ts']);
    });
});
