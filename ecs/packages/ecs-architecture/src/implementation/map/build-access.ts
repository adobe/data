// © 2026 Adobe. MIT License. See /LICENSE for details.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { AccessOf, Used } from './access.js';

/*
 * A prototype: this reads the build's own inference from `@adobe/ecs`'s compiled internals by path, so the map shows
 * exactly what the build sees. It works only beside a workspace copy of `@adobe/ecs`; the map moves to a public
 * `Compiler.describe` before it's published.
 */

type Node = { readonly type: string };
type Access = { readonly read: ReadonlySet<string>; readonly write: ReadonlySet<string>; readonly mutate?: ReadonlySet<string>; readonly reduce?: ReadonlySet<string> };
type BuildUsed = {
    readonly query: Access | null;
    readonly resources: Access | null;
    readonly lookups: ReadonlyMap<string, ReadonlySet<string> | null> | null;
    readonly up: ReadonlySet<string> | null;
    readonly commands: { readonly spawn: ReadonlySet<string>; readonly add: ReadonlySet<string>; readonly remove: ReadonlySet<string>; readonly despawn: boolean } | null;
};
type Internals = {
    readonly usedBy: (declaration: Node, body: Node, module: unknown, positions: unknown) => BuildUsed;
    readonly moduleScope: (program: Node) => ReadonlyMap<string, unknown>;
    readonly positionsOf: (created: string, declaration: Node) => unknown;
    readonly functionOf: (binding: unknown) => Node | undefined;
};

/** The folder of the installed `@adobe/ecs`. */
const ecsFolder = (): string | undefined => {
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

const load = async (folder: string, name: string): Promise<Record<string, unknown>> =>
    import(pathToFileURL(join(folder, 'dist', 'implementation', 'compiler', `${name}.js`)).href);

/** The declaration of a system created from its body alone. */
const empty = { type: 'ObjectExpression', properties: [] };

const isFunction = <F>(value: unknown): value is F => typeof value === 'function';

/** The build's inference of what systems use, or undefined where `@adobe/ecs`'s internals aren't there to read. */
export const loadBuildAccess = async (): Promise<AccessOf | undefined> => {
    const folder = ecsFolder();
    if (folder === undefined || !existsSync(join(folder, 'dist', 'implementation', 'compiler', 'body-access.js'))) return undefined;
    const [access, scope, transform] = await Promise.all([load(folder, 'body-access'), load(folder, 'module-scope'), load(folder, 'transform')]);
    const { usedBy } = access;
    const { moduleScope } = scope;
    const { positionsOf, functionOf } = transform;
    if (!isFunction<Internals['usedBy']>(usedBy) || !isFunction<Internals['moduleScope']>(moduleScope)
        || !isFunction<Internals['positionsOf']>(positionsOf) || !isFunction<Internals['functionOf']>(functionOf)) return undefined;
    const scopes = new WeakMap<object, ReadonlyMap<string, unknown>>();
    return (program, call, factory) => {
        const created = factory === 'create' ? 'system' : factory;
        const [first, second] = call.arguments;
        const alone = second === undefined;
        if (alone && first?.type !== 'ArrowFunctionExpression' && first?.type !== 'FunctionExpression' && first?.type !== 'Identifier') return undefined;
        const declaration: Node = alone || first?.type !== 'ObjectExpression' ? empty : first;
        const given = alone ? first : second;
        if (given === undefined) return undefined;
        let module = scopes.get(program);
        if (module === undefined) scopes.set(program, module = moduleScope(program));
        const body = given.type === 'Identifier' ? functionOf(module.get(given.name)) ?? given : given;
        const used = usedBy(declaration, body, module, positionsOf(created, declaration));
        const all = (...sets: (ReadonlySet<string> | null | undefined)[]): string[] => [...new Set(sets.flatMap(set => [...set ?? []]))];
        const result: Used = {
            read: all(used.query?.read, used.resources?.read, used.up, ...(used.lookups?.values() ?? [])),
            write: all(used.query?.write, used.query?.mutate, used.resources?.write, used.resources?.reduce),
            add: all(used.commands?.spawn, used.commands?.add),
            remove: all(used.commands?.remove),
            despawns: used.commands?.despawn ?? false,
        };
        return result;
    };
};
