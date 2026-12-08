// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from 'vitest';
import { check } from '../../check.js';
import { loadBuildAccess } from '../map/build-access.js';

const declare = (name: string, traits: string): string =>
    `/** ${name}. */\nexport const ${name} = Symbol();\n\ndeclare module '@adobe/ecs' {\n    interface Components {\n        [${name}]: { type: boolean${traits} };\n    }\n}\n`;

/** An app whose `owner` feature declares `done`, with `public` as given, and whose `user` feature's system uses it by `body`. */
const app = (traits: string, declaration: string, body: string): Record<string, string> => ({
    'features/owner/model/index.ts': "export * from './component.done.js';\nexport * from './system.toggle.js';\n",
    'features/owner/model/component.done.ts': declare('done', traits),
    'features/owner/model/system.toggle.ts':
        "import { Query, System } from '@adobe/ecs';\nimport { done } from './component.done.js';\n\n/** Toggles. */\nexport const toggle: System = System.create({ components: { with: [done] } }, row => { row[done] = !row[done]; });\n",
    'features/user/model/index.ts': "export * from './system.use.js';\n",
    'features/user/model/system.use.ts':
        `import { Query, System } from '@adobe/ecs';\nimport { done } from '../../owner/model/index.js';\n\n/** Uses. */\nexport const use: System = System.create(${declaration}, ${body});\n`,
});

const problems = async (files: Record<string, string>): Promise<string[]> =>
    (await check(files, undefined, await loadBuildAccess())).filter(violation => violation.rule === 'public-access').map(violation => `${violation.file}: ${violation.problem}`);

const matching = "{ components: { with: [done] } }";

describe('public-access', () => {
    it('lets other modules read and write what leaves public out, and the declaring module do anything', async () => {
        expect(await problems(app('', matching, 'row => { row[done] = true; }'))).toEqual([]);
        expect(await problems(app('; public: false', matching.replace('[done]', '[]'), '() => {}'))).toEqual([]);
    });
    it('rejects another module writing what is public: "read", and reading what is public: "write"', async () => {
        expect(await problems(app('; public: "read"', matching, 'row => { void row[done]; }'))).toEqual([]);
        expect(await problems(app('; public: "read"', matching, 'row => { row[done] = true; }')))
            .toEqual(['features/user/model/system.use.ts: use writes done, which features/owner/model declares `public: "read"`.']);
        expect(await problems(app('; public: "write"', matching, 'row => { row[done] = true; }'))).toEqual([]);
        expect(await problems(app('; public: "write"', matching, 'row => { void row[done]; }')))
            .toEqual(['features/user/model/system.use.ts: use reads done, which features/owner/model declares `public: "write"`.']);
    });
    it('rejects another module matching by what is public: false', async () => {
        expect(await problems(app('; public: false', matching, '() => {}')))
            .toEqual(['features/user/model/system.use.ts: use uses done, which features/owner/model declares `public: false`.']);
    });
    it('sees what a system uses through a TypeSpace\'s namespace, `Todo.done`, as through its binding', async () => {
        const typeSpace = (traits: string, declaration: string, body: string): Record<string, string> => ({
            'features/owner/model/index.ts': "export * from './todo/todo.js';\n",
            'features/owner/model/todo/todo.ts': "export type Todo = { readonly done: boolean };\nexport * as Todo from './index.js';\n",
            'features/owner/model/todo/index.ts': "export * from './done.js';\nexport * from './toggle.js';\n",
            'features/owner/model/todo/done.ts': declare('done', traits),
            'features/owner/model/todo/toggle.ts':
                "import { System } from '@adobe/ecs';\nimport { done } from './done.js';\n\n/** Toggles. */\nexport const toggle: System = System.create({ components: { with: [done] } }, row => { row[done] = !row[done]; });\n",
            'features/user/model/index.ts': "export * from './system.use.js';\n",
            'features/user/model/system.use.ts':
                `import { System } from '@adobe/ecs';\nimport { Todo } from '../../owner/model/index.js';\n\n/** Uses. */\nexport const use: System = System.create(${declaration}, ${body});\n`,
        });
        const namespaced = "{ components: { with: [Todo.done] } }";
        expect(await problems(typeSpace('; public: "read"', namespaced, 'row => { void row[Todo.done]; }'))).toEqual([]);
        expect(await problems(typeSpace('; public: "read"', namespaced, 'row => { row[Todo.done] = true; }')))
            .toEqual(['features/user/model/system.use.ts: use writes done, which features/owner/model/todo declares `public: "read"`.']);
        expect(await problems(typeSpace('; public: false', namespaced, '() => {}')))
            .toEqual(['features/user/model/system.use.ts: use uses done, which features/owner/model/todo declares `public: false`.']);
    });
});
