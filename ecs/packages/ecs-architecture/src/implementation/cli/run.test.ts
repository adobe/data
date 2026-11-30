// © 2026 Adobe. MIT License. See /LICENSE for details.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { run } from './run.js';

const folders: string[] = [];
afterEach(() => {
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** A repository holding an app package at `app/`, with `files` in its source folder. */
const repository = (files: Readonly<Record<string, string>>, manifest: object = {}): string => {
    const root = mkdtempSync(join(tmpdir(), 'ecs-architecture-'));
    folders.push(root);
    mkdirSync(join(root, '.git'));
    const app = join(root, 'app');
    mkdirSync(app);
    writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'app', ...manifest }));
    for (const [path, text] of Object.entries(files)) {
        mkdirSync(dirname(join(app, 'src', path)), { recursive: true });
        writeFileSync(join(app, 'src', path), text);
    }
    return root;
};

const valid = {
    'features/thing/model/README.md': '# model\n\nThe things.\n',
    'features/thing/model/index.ts': "export * from './component.thing.js';\n",
    'features/thing/model/component.thing.ts': '/** A thing. */\nexport const thing = Symbol();\n',
    'features/main/model/README.md': '# model\n\nThe app.\n',
    'features/main/model/index.ts': 'export {};\n',
    'features/main/model/entry.page.ts': "import { thing } from '../../thing/model/index.js';\n\nconsole.log(thing);\n",
};

describe('ecs-architecture check', () => {
    it('reports a source that follows the standard, and exits 0', async () => {
        const root = repository(valid);
        expect(await run(['check'], join(root, 'app'))).toEqual({ output: 'architecture ok: 6 files, no violations\n', code: 0 });
    });

    it('reports each violation with its fix, as text or as GitHub annotations by the file\'s path in the repository, and exits 1', async () => {
        const root = repository({ ...valid, 'stray.ts': 'export {};\n' });
        const text = await run(['check'], join(root, 'app'));
        expect(text.code).toBe(1);
        expect(text.output).toContain('stray.ts\n  [src-root-files]');
        const github = await run(['check', '--format', 'github'], join(root, 'app'));
        expect(github.output).toMatch(/^::error file=app\/src\/stray.ts,title=src-root-files::stray.ts is in the root/);
        expect(JSON.parse((await run(['check', '--format', 'json'], join(root, 'app'))).output)).toEqual([expect.objectContaining({ file: 'stray.ts', rule: 'src-root-files' })]);
    });

    it('reads its configuration from package.json, and says what\'s wrong with it', async () => {
        const root = repository({ ...valid, 'features/thing/model/component.thing.ts': '/** A thing. */\nexport const thing = Symbol();\n' }, { ecsArchitecture: { kinds: ['component'] } });
        expect((await run(['check'], join(root, 'app'))).code).toBe(0);
        const wrong = repository(valid, { ecsArchitecture: { kind: [] } });
        expect(await run(['check'], join(wrong, 'app'))).toEqual({ output: '"ecsArchitecture.kind" isn\'t a setting: source, layers, kinds, maxLines, headless, banned or agents.\n', code: 2 });
    });
});

describe('ecs-architecture agents', () => {
    it('writes the agent files at the repository\'s root from both packages\' rules, and then finds them current', async () => {
        const root = repository(valid);
        writeFileSync(join(root, 'CLAUDE.md'), '# Repository\n');
        const app = join(root, 'app');
        expect((await run(['agents', '--check'], app)).code).toBe(1);
        expect((await run(['agents'], app)).code).toBe(0);
        expect(readFileSync(join(root, 'CLAUDE.md'), 'utf8')).toBe('# Repository\n\n@AGENTS.md\n');
        const system = readFileSync(join(root, '.claude', 'rules', 'ecs', 'system._.ts.md'), 'utf8');
        expect(system).toContain('typed as its interface');
        expect(system).toContain('Say which entities it reads');
        expect(readFileSync(join(root, '.github', 'instructions', 'ecs', 'model', '_.instructions.md'), 'utf8')).toContain('applyTo: "**/model/**"');
        expect(await run(['agents', '--check'], app)).toEqual({ output: 'agent rules ok\n', code: 0 });
    });

    it('writes them in the folder "ecsArchitecture.agents" names, relative to the package, inside a larger repository', async () => {
        const root = repository(valid, { ecsArchitecture: { agents: '..' } });
        const nested = join(root, 'nested');
        mkdirSync(nested);
        const app = join(nested, 'app');
        renameSync(join(root, 'app'), app);
        expect((await run(['agents'], app)).code).toBe(0);
        expect(readFileSync(join(nested, 'AGENTS.md'), 'utf8')).toContain('<!-- ecs-architecture:start -->');
        expect(existsSync(join(root, 'AGENTS.md'))).toBe(false);
        expect(await run(['agents', '--check'], app)).toEqual({ output: 'agent rules ok\n', code: 0 });
    });
});

describe('ecs-architecture map', () => {
    it('copies the installed viewer\'s build into dist/architecture/ beside map.js, the document', async () => {
        const root = repository(valid);
        const viewer = join(root, 'node_modules', '@adobe', 'ecs-architecture-viewer', 'dist');
        mkdirSync(viewer, { recursive: true });
        writeFileSync(join(viewer, 'index.html'), '<html></html>');
        writeFileSync(join(viewer, 'viewer.js'), '');
        const app = join(root, 'app');
        expect(await run(['map'], app, {})).toEqual({ output: `wrote ${join('dist', 'architecture', 'index.html')}\n`, code: 0 });
        expect(readFileSync(join(app, 'dist', 'architecture', 'viewer.js'), 'utf8')).toBe('');
        const script = readFileSync(join(app, 'dist', 'architecture', 'map.js'), 'utf8');
        expect(script).toMatch(/^globalThis\.architectureMap = \{"format":1,"name":"app"/);
        expect(script).toContain(`"links":{"source":${JSON.stringify(`vscode://file${join(app, 'src')}/{file}:{line}`)}}`);
        expect((await run(['map', '--out', 'site'], app, {})).code).toBe(0);
        expect(existsSync(join(app, 'site', 'map.js'))).toBe(true);
    });

    it('says to install the viewer when it isn\'t, and writes the document alone with --json, to an absolute path as given', async () => {
        const root = repository(valid);
        const app = join(root, 'app');
        const missing = await run(['map'], app);
        expect(missing.code).toBe(2);
        expect(missing.output).toContain('install @adobe/ecs-architecture-viewer');
        expect(await run(['map', '--json'], app)).toEqual({ output: `wrote ${join('dist', 'architecture.json')}\n`, code: 0 });
        expect(JSON.parse(readFileSync(join(app, 'dist', 'architecture.json'), 'utf8'))).toMatchObject({ format: 1, name: 'app', root: 'folder:.' });
        const elsewhere = join(root, 'elsewhere', 'map.json');
        expect((await run(['map', '--json', elsewhere], app)).code).toBe(0);
        expect(existsSync(elsewhere)).toBe(true);
    });

    it('links to the repository on GitHub with --web or CI set, and not at all without a repository', async () => {
        const root = repository(valid, { repository: { type: 'git', url: 'git+https://github.com/adobe/things.git', directory: 'packages/app' } });
        const app = join(root, 'app');
        const linksOf = (): unknown => JSON.parse(readFileSync(join(app, 'dist', 'architecture.json'), 'utf8')).links;
        await run(['map', '--json', '--web'], app, {});
        expect(linksOf()).toEqual({ source: 'https://github.com/adobe/things/blob/main/packages/app/src/{file}#L{line}' });
        await run(['map', '--json'], app, { CI: 'true' });
        expect(linksOf()).toEqual({ source: 'https://github.com/adobe/things/blob/main/packages/app/src/{file}#L{line}' });
        const bare = join(repository(valid), 'app');
        await run(['map', '--json', '--web'], bare, {});
        expect(JSON.parse(readFileSync(join(bare, 'dist', 'architecture.json'), 'utf8')).links).toBeUndefined();
    });
});

describe('a missing source folder', () => {
    it('is reported, not taken for a source with nothing wrong', async () => {
        const root = repository(valid, { ecsArchitecture: { source: 'lib' } });
        expect(await run(['check'], join(root, 'app'))).toEqual({ output: `No source folder ${join(root, 'app', 'lib')}: set "ecsArchitecture.source" in package.json.\n`, code: 2 });
    });
});
