// © 2026 Adobe. MIT License. See /LICENSE for details.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/*
 * A prototype: the map reads the build's own inference and descriptions from `@adobe/ecs`'s compiled internals by path,
 * so it shows exactly what the build sees. It works only beside a workspace copy of `@adobe/ecs`; the map moves to a
 * public `Compiler.describe` before it's published.
 */

/** The folder of the `@adobe/ecs` this package resolves. */
export const ecsFolder = (): string | undefined => {
    let resolved: string;
    try {
        resolved = fileURLToPath(import.meta.resolve('@adobe/ecs'));
    } catch {
        return undefined;
    }
    for (let dir = dirname(resolved); dirname(dir) !== dir; dir = dirname(dir)) {
        const manifest = join(dir, 'package.json');
        if (existsSync(manifest) && /"name":\s*"@adobe\/ecs"/.test(readFileSync(manifest, 'utf8'))) return dir;
    }
    return undefined;
};

/** Whether `@adobe/ecs` at `folder` has the built compiler module `name`. */
export const hasCompilerModule = (folder: string, name: string): boolean =>
    existsSync(join(folder, 'dist', 'implementation', 'compiler', `${name}.js`));

/** The built compiler module `name` of `@adobe/ecs` at `folder`. */
export const loadCompilerModule = async (folder: string, name: string): Promise<Record<string, unknown>> =>
    import(pathToFileURL(join(folder, 'dist', 'implementation', 'compiler', `${name}.js`)).href);

export const isFunction = <F>(value: unknown): value is F => typeof value === 'function';
