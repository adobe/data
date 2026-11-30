// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Compiler } from '@adobe/ecs/compiler';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { extname, join, relative, resolve, sep } from 'node:path';
import type { Plugin, ResolvedConfig, ViteDevServer } from 'vite';
import type { ArchitectureDocument } from '../../map.js';
import { appAt, documentOfApp, mapScript, packageFolderOf, viewerFolder, writeMap, type App } from '../map/app.js';

/** What `Architecture.plugin` takes. */
export type Options = {
    /** The compiler's options, as `Compiler.plugin` takes them. */
    readonly compiler?: Parameters<typeof Compiler.plugin>[0];
    /** The map's options, or `false` for no map. */
    readonly map?: false | {
        /** Where the dev server shows the map, `/architecture/` unless given; the build writes it in `architecture/` in its output folder. */
        readonly path?: string;
    };
};

/**
 * The build's plugins for an `@adobe/ecs` application: `Compiler.plugin()` and its architecture map, which the dev
 * server shows at `/architecture/`, following the source as it changes, and the build writes beside the app, in
 * `architecture/` in its output folder, its links to the source on GitHub, as the package's `repository` names it.
 */
export const plugin = (options: Options = {}): Plugin[] =>
    [...Compiler.plugin(options.compiler), ...options.map === false ? [] : [mapPlugin(options.map?.path ?? '/architecture/')]];

/** How long the source must be still before the map follows it, in milliseconds. */
const settle = 150;

const types: Readonly<Record<string, string>> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

/** The map: served by the dev server at `path`, live, and written by the build into its output's `architecture/`. */
const mapPlugin = (path: string): Plugin => {
    const base = `/${path.replace(/^\/+|\/+$/g, '')}/`;
    let config: ResolvedConfig | undefined;
    let app: App | undefined;
    let warned = false;
    /** The app's package, by the nearest package.json to the root; undefined, warned once, without one. */
    const appOf = (resolved: ResolvedConfig): App | undefined => {
        const folder = packageFolderOf(resolved.root);
        const found = folder === undefined ? `No package.json at or above ${resolved.root}.` : appAt(folder);
        if (typeof found !== 'string') return found;
        resolved.logger.warn(`architecture map: ${found}`);
        return undefined;
    };
    const viewerOf = (found: App, resolved: ResolvedConfig): string | undefined => {
        const viewer = viewerFolder(found.folder, found.name);
        if (viewer === undefined && !warned) {
            warned = true;
            resolved.logger.warn('architecture map: install @adobe/ecs-architecture-viewer as a devDependency to see the map.');
        }
        return viewer;
    };
    return {
        name: 'ecs-architecture-map',
        configResolved(resolved) {
            config = resolved;
            app = appOf(resolved);
        },
        configureServer(server) {
            if (config === undefined || app === undefined) return;
            serve(server, base, app, viewerOf(app, config));
        },
        closeBundle: {
            order: 'post',
            async handler() {
                if (config === undefined || app === undefined || config.command !== 'build' || config.build.ssr !== false) return;
                const viewer = viewerOf(app, config);
                if (viewer === undefined) return;
                const out = join(resolve(config.root, config.build.outDir), 'architecture');
                rmSync(out, { recursive: true, force: true });
                writeMap(out, viewer, await documentOfApp(app, true));
                config.logger.info(`architecture map → ${relative(app.folder, out).split(sep).join('/')}/`);
            },
        },
    };
};

/**
 * Serves the map at `base`: the viewer's files, `map.js`, the document, made anew when the source changes, and
 * `events`, a stream sending `change` to the open maps then, which `map.js` names as `globalThis.architectureLive`.
 */
const serve = (server: ViteDevServer, base: string, app: App, viewer: string | undefined): void => {
    const events = `${base}events`;
    const listeners = new Set<ServerResponse>();
    let document: Promise<ArchitectureDocument> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const documentNow = (): Promise<ArchitectureDocument> => (document ??= documentOfApp(app, false));
    const changed = (file: string): void => {
        if (relative(app.source, file).startsWith('..') || !/\.(ts|md)$/.test(file)) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
            document = undefined;
            void documentNow().then(() => { for (const listener of listeners) listener.write('data: change\n\n'); }, () => {});
        }, settle);
    };
    server.watcher.add(app.source);
    server.watcher.on('change', changed).on('add', changed).on('unlink', changed);
    server.httpServer?.on('close', () => {
        clearTimeout(timer);
        for (const listener of listeners) listener.end();
    });
    server.middlewares.use((request, response, next) => {
        const url = (request.url ?? '').split('?')[0] ?? '';
        if (`${url}/` === base) {
            response.statusCode = 302;
            response.setHeader('Location', `${base}${(request.url ?? '').slice(url.length)}`);
            response.end();
            return;
        }
        if (!url.startsWith(base) || viewer === undefined) return next();
        const name = url.slice(base.length) || 'index.html';
        if (url === events) {
            response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
            response.write(': connected\n\n');
            listeners.add(response);
            request.on('close', () => listeners.delete(response));
            return;
        }
        if (name === 'map.js') {
            documentNow().then(found => {
                response.setHeader('Content-Type', types['.js'] ?? '');
                response.setHeader('Cache-Control', 'no-store');
                response.end(`${mapScript(found)}globalThis.architectureLive = ${JSON.stringify(events)};\n`);
            }, (error: unknown) => {
                document = undefined;
                next(error);
            });
            return;
        }
        const file = join(viewer, name);
        if (name.includes('/') || name.includes('\\') || !existsSync(file)) return next();
        response.setHeader('Content-Type', types[extname(name)] ?? 'application/octet-stream');
        response.setHeader('Cache-Control', 'no-store');
        response.end(readFileSync(file));
    });
};
