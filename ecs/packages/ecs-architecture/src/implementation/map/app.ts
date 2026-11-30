// © 2026 Adobe. MIT License. See /LICENSE for details.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import type { Config } from '../../config.js';
import { architectureOf, type ArchitectureDocument } from '../../map.js';
import { configOf } from '../cli/config-of.js';
import { loadBuildAccess } from './build-access.js';
import { loadCompiledOf } from './build-compiled.js';
import { editorLink, webLinkOf, type Repository } from './links.js';

/** An application's package: its folder, its package.json's `name`, `repository` and configuration, and its source folder. */
export type App = {
    readonly folder: string;
    readonly name: unknown;
    readonly title: string;
    readonly repository?: Repository;
    readonly config: Config;
    readonly source: string;
};

/** The package at `folder`, or what's wrong with it. */
export const appAt = (folder: string): App | string => {
    const path = join(folder, 'package.json');
    if (!existsSync(path)) return `No package.json in ${folder}: run ecs-architecture in the app's package folder.`;
    const manifest: unknown = JSON.parse(readFileSync(path, 'utf8'));
    const field = (key: string): unknown => (typeof manifest === 'object' && manifest !== null ? Reflect.get(manifest, key) : undefined);
    const value = field('ecsArchitecture');
    const config = value === undefined ? {} : configOf(value);
    if (typeof config === 'string') return config;
    const name = field('name'), repository = repositoryOf(field('repository'));
    return {
        folder, name, title: typeof name === 'string' ? name : basename(folder), config, source: join(folder, config.source ?? 'src'),
        ...(repository === undefined ? {} : { repository }),
    };
};

/** A package.json's `repository`, where it's a string or an object with a string `url`. */
const repositoryOf = (value: unknown): Repository | undefined => {
    if (typeof value === 'string') return value;
    if (typeof value !== 'object' || value === null) return undefined;
    const url: unknown = Reflect.get(value, 'url'), directory: unknown = Reflect.get(value, 'directory');
    return typeof url !== 'string' ? undefined : typeof directory === 'string' ? { url, directory } : { url };
};

/** The package folder holding `folder`: the nearest at or above it with a package.json. */
export const packageFolderOf = (folder: string): string | undefined => {
    for (let dir = folder; ; dir = dirname(dir)) {
        if (existsSync(join(dir, 'package.json'))) return dir;
        if (dirname(dir) === dir) return undefined;
    }
};

/** Every `.ts` and `.md` file under `folder`, by its posix path there, but those in `node_modules` and dot folders. */
export const filesOf = (folder: string): Record<string, string> => {
    const files: Record<string, string> = {};
    const visit = (dir: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
            const path = join(dir, entry.name);
            if (entry.isDirectory()) visit(path);
            else if (entry.isFile() && /\.(ts|md)$/.test(entry.name)) files[relative(folder, path).split(sep).join('/')] = readFileSync(path, 'utf8');
        }
    };
    if (existsSync(folder)) visit(folder);
    return files;
};

/**
 * An app's document, its nodes linked to their source: in VS Code, or, for `web`, on the web where the package names
 * its repository; not at all where it doesn't.
 */
export const documentOfApp = async (app: App, web: boolean): Promise<ArchitectureDocument> => {
    const source = web ? webLinkOf(app.repository, app.folder, app.source) : editorLink(app.source);
    const files = filesOf(app.source);
    const document = await architectureOf(files, app.title, app.config, await loadBuildAccess(), await loadCompiledOf(app.source, files));
    return source === undefined ? document : { ...document, links: { source } };
};

/** The name of the viewer package, whose built `dist` the map is drawn by. */
export const viewerPackage = '@adobe/ecs-architecture-viewer';

/**
 * The built `dist` of the `@adobe/ecs-architecture-viewer` an app named `name` at `folder` installs, or the viewer's
 * own, if it's installed and built.
 */
export const viewerFolder = (folder: string, name: unknown): string | undefined => {
    if (name === viewerPackage) return existsSync(join(folder, 'dist', 'index.html')) ? join(folder, 'dist') : undefined;
    for (let dir = folder; ; dir = dirname(dir)) {
        const dist = join(dir, 'node_modules', ...viewerPackage.split('/'), 'dist');
        if (existsSync(join(dist, 'index.html'))) return dist;
        if (dirname(dir) === dir) return undefined;
    }
};

/** The script setting `globalThis.architectureMap` to a document, the `map.js` the viewer's page loads. */
export const mapScript = (document: ArchitectureDocument): string => `globalThis.architectureMap = ${JSON.stringify(document)};\n`;

/** Writes a map into `out`: the viewer's files from `viewer` and `map.js`, the document. */
export const writeMap = (out: string, viewer: string, document: ArchitectureDocument): void => {
    mkdirSync(out, { recursive: true });
    for (const entry of readdirSync(viewer, { withFileTypes: true })) if (entry.isFile()) copyFileSync(join(viewer, entry.name), join(out, entry.name));
    writeFileSync(join(out, 'map.js'), mapScript(document));
};
