// © 2026 Adobe. MIT License. See /LICENSE for details.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, createServer, type ViteDevServer } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';
import { plugin } from './plugin.js';

const folders: string[] = [];
const servers: ViteDevServer[] = [];
afterEach(async () => {
    for (const server of servers.splice(0)) await server.close();
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** A component's file declaring `name`. */
const component = (name: string): string =>
    `export const ${name} = Symbol();\n\ndeclare module '@adobe/ecs' {\n    interface Components {\n        [${name}]: { type: number };\n    }\n}\n`;

/** An app's package, its page in `src`, with the viewer installed beside it, unless `viewer` is false. */
const appFolder = (viewer = true): string => {
    // The temporary folder as Vite resolves it, through any link, as macOS's is.
    const folder = realpathSync(mkdtempSync(join(tmpdir(), 'ecs-architecture-vite-')));
    folders.push(folder);
    writeFileSync(join(folder, 'package.json'), JSON.stringify({ name: 'app', repository: { url: 'https://github.com/adobe/things', directory: 'apps/app' } }));
    mkdirSync(join(folder, 'src', 'features', 'thing', 'model'), { recursive: true });
    writeFileSync(join(folder, 'src', 'index.html'), '<!doctype html><script type="module" src="./main.ts"></script>\n');
    writeFileSync(join(folder, 'src', 'main.ts'), 'document.title = "app";\n');
    writeFileSync(join(folder, 'src', 'features', 'thing', 'model', 'index.ts'), "export * from './component.thing.js';\n");
    writeFileSync(join(folder, 'src', 'features', 'thing', 'model', 'component.thing.ts'), component('thing'));
    if (viewer) {
        const dist = join(folder, 'node_modules', '@adobe', 'ecs-architecture-viewer', 'dist');
        mkdirSync(dist, { recursive: true });
        writeFileSync(join(dist, 'index.html'), '<html>viewer</html>');
        writeFileSync(join(dist, 'viewer.js'), '// viewer');
    }
    return folder;
};

const built = async (folder: string): Promise<void> => {
    await build({ root: join(folder, 'src'), configFile: false, logLevel: 'silent', plugins: plugin(), build: { outDir: join(folder, 'dist'), emptyOutDir: true } });
};

describe('Architecture.plugin', () => {
    it('writes the map beside the build, linking to the source on GitHub', async () => {
        const folder = appFolder();
        await built(folder);
        expect(existsSync(join(folder, 'dist', 'index.html'))).toBe(true);
        expect(readFileSync(join(folder, 'dist', 'architecture', 'index.html'), 'utf8')).toBe('<html>viewer</html>');
        const script = readFileSync(join(folder, 'dist', 'architecture', 'map.js'), 'utf8');
        expect(script).toMatch(/^globalThis\.architectureMap = \{"format":1,"name":"app"/);
        expect(script).toContain('"links":{"source":"https://github.com/adobe/things/blob/main/apps/app/src/{file}#L{line}"}');
        expect(script).toContain('component:features/thing/model/component.thing.ts#thing');
        expect(script).not.toContain(folder);
    });

    it('builds the app alone when the viewer isn\'t installed, or the map is off', async () => {
        const folder = appFolder(false);
        await built(folder);
        expect(existsSync(join(folder, 'dist', 'index.html'))).toBe(true);
        expect(existsSync(join(folder, 'dist', 'architecture'))).toBe(false);
        expect(plugin({ map: false }).some(each => each.name === 'ecs-architecture-map')).toBe(false);
    });

    it('serves the map in dev, linking to VS Code, and tells open maps when the source changes', async () => {
        const folder = appFolder();
        const server = await createServer({ root: join(folder, 'src'), configFile: false, logLevel: 'silent', plugins: plugin(), server: { port: 0 } });
        servers.push(server);
        await server.listen();
        const address = server.httpServer?.address();
        const origin = `http://localhost:${typeof address === 'object' && address !== null ? address.port : 0}`;
        const redirected = await fetch(`${origin}/architecture?view=x`, { redirect: 'manual' });
        expect(redirected.headers.get('location')).toBe('/architecture/?view=x');
        expect(await (await fetch(`${origin}/architecture/`)).text()).toBe('<html>viewer</html>');
        expect(await (await fetch(`${origin}/architecture/viewer.js`)).text()).toBe('// viewer');
        const script = await (await fetch(`${origin}/architecture/map.js`)).text();
        expect(script).toContain(`"links":{"source":"vscode://file${join(folder, 'src')}/{file}:{line}"}`);
        expect(script).toContain('globalThis.architectureLive = "/architecture/events";');
        expect(script).not.toContain('#other');

        const stream = await fetch(`${origin}/architecture/events`);
        const reader = stream.body?.getReader();
        await reader?.read();
        writeFileSync(join(folder, 'src', 'features', 'thing', 'model', 'component.other.ts'), component('other'));
        // A watcher may still be starting as the server listens, missing a first write, as on Linux: write until it's seen.
        const decoder = new TextDecoder();
        let received = '';
        let pending: Promise<ReadableStreamReadResult<Uint8Array>> | undefined;
        for (let attempt = 0; !received.includes('data: change') && attempt < 40; attempt++) {
            writeFileSync(join(folder, 'src', 'features', 'thing', 'model', 'index.ts'),
                `export * from './component.thing.js';\nexport * from './component.other.js';\n// ${attempt}\n`);
            pending ??= reader?.read();
            const result = await Promise.race([pending, new Promise<undefined>(resolve => setTimeout(resolve, 500))]);
            if (result === undefined) continue;
            pending = undefined;
            received += decoder.decode(result.value);
        }
        expect(received).toContain('data: change');
        await reader?.cancel();
        expect(await (await fetch(`${origin}/architecture/map.js`)).text()).toContain('component.other.ts#other');
    });
});
