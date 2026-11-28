// © 2026 Adobe. MIT License. See /LICENSE for details.
import { loadParser } from '#parser';
import type { Config } from './config.js';
import { analyze, settingsOf } from './implementation/graph.js';
import { declarationsOf } from './implementation/map/declarations.js';
import { bindingOrigin, type Origin } from './implementation/check/systems.js';
import type { AccessOf } from './implementation/map/access.js';
import { systemsOf } from './implementation/map/systems.js';
import { walk } from './implementation/syntax.js';
import { basename, dirname } from './implementation/path.js';

/** A component or resource a module declares in its public files: `label : string`. */
export type Declaration = {
    readonly kind: 'component' | 'resource';
    readonly name: string;
    /** Its `type`, as written. */
    readonly type: string;
    /** The file declaring it, by its path in the source folder. */
    readonly file: string;
};

/** A system a module exports. */
export type SystemSummary = {
    readonly name: string;
    /** How it runs: a GPU kernel, a kernel on the world's workers, a group of systems, a render, entered, exited or changes system, or a plain or readonly one. */
    readonly runs: 'system' | 'readonly' | 'kernel' | 'gpu kernel' | 'group' | 'render' | 'entered' | 'exited' | 'changes';
    /** What its query matches, each part as written: a query not written in place is its text in `with`. */
    readonly query?: { readonly with: readonly string[]; readonly not: readonly string[]; readonly where: boolean };
    /** A group's systems, as written. */
    readonly systems?: readonly string[];
    /**
     * What its body reads, writes, adds and removes, as the build infers it: each a declaration by `file#name`, a list
     * of keys standing for its keys. Left out where the build can't tell.
     */
    readonly access?: { readonly read: readonly string[]; readonly write: readonly string[]; readonly add: readonly string[]; readonly remove: readonly string[] };
    /** The type of the input it's run with, as written. */
    readonly input?: string;
    /** The file declaring it, by its path in the source folder. */
    readonly file: string;
};

/**
 * A folder of the source holding a module somewhere under it. A module is a folder with an `index.ts`: its public
 * interface. A folder that isn't one only groups those under it.
 */
export type Folder = {
    readonly name: string;
    /** Its path in the source folder. */
    readonly path: string;
    /** Whether it's a module: a folder with a public interface. */
    readonly module: boolean;
    /** Whether it's one of a feature's layers: `model`, `elements`, `view`, `ports`. */
    readonly layer: boolean;
    /** What a module declares; empty for a group. */
    readonly declarations: readonly Declaration[];
    /** The systems a module exports; empty for a group. */
    readonly systems: readonly SystemSummary[];
    readonly folders: readonly Folder[];
};

/** An application's source as nested folders and the modules they hold. */
export type ArchitectureMap = { readonly name: string; readonly root: Folder };

/**
 * The map of an application's source: `files` is every `.ts` and `.md` file of its source folder, by its path in that
 * folder, posix, to its text; `name` names the root. `accessOf` gives what each system uses, as the build infers it.
 */
export const map = async (files: Readonly<Record<string, string>>, name: string, config?: Config, accessOf?: AccessOf): Promise<ArchitectureMap> => {
    const graph = analyze(files, settingsOf(config), await loadParser());
    /** The keys an origin stands for: itself when it's a `Symbol()`, else the keys its initializer names, so far as they go. */
    const keysAt = (origin: Origin, depth: number): string[] => {
        for (const statement of graph.moduleOf(origin.file).program.body) {
            const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
            if (declaration?.type !== 'VariableDeclaration') continue;
            for (const declarator of declaration.declarations) {
                if (declarator.id.type !== 'Identifier' || declarator.id.name !== origin.name || declarator.init === null) continue;
                const init = declarator.init;
                if (init.type === 'CallExpression' && init.callee.type === 'Identifier' && init.callee.name === 'Symbol') return [`${origin.file}#${origin.name}`];
                if (depth === 0) return [];
                const names = new Set<string>();
                walk(graph.moduleOf(origin.file), node => { if (node.type === 'Identifier' && node !== declarator.id) names.add(node.name); }, init);
                return [...names].flatMap(each => keysIn(origin.file, each, depth - 1));
            }
        }
        return [];
    };
    const keysIn = (file: string, local: string, depth: number): string[] => {
        const origin = bindingOrigin(graph, file, local);
        return origin === undefined ? [] : keysAt(origin, depth);
    };
    const keysOf = (file: string) => (names: readonly string[]): string[] => [...new Set(names.flatMap(each => keysIn(file, each, 2)))];
    const held = new Set<string>(['.']);
    for (const module of graph.components) for (let dir = module; dir !== '.'; dir = dirname(dir)) held.add(dir);
    const childrenOf = new Map<string, string[]>();
    for (const dir of [...held].sort()) {
        if (dir === '.') continue;
        const parent = dirname(dir);
        childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), dir]);
    }
    const layerOrder = ['model', 'ports', 'elements', 'view', ...graph.layers];
    const isLayer = (path: string): boolean => graph.componentSet.has(path) && graph.layers.includes(basename(path));
    /** The folders each folder's files import from, by folder: what it depends on. */
    const importsFrom = new Map<string, Set<string>>();
    for (const file of graph.tsPaths) {
        for (const { spec } of graph.importsOf(file)) {
            const target = spec.startsWith('.') ? graph.resolve(file, spec) : undefined;
            if (target !== undefined) importsFrom.set(file, (importsFrom.get(file) ?? new Set()).add(target));
        }
    }
    const within = (path: string, folder: string): boolean => path.startsWith(`${folder}/`);
    const dependsOn = (folder: string, other: string): boolean =>
        [...importsFrom].some(([file, targets]) => within(file, folder) && [...targets].some(target => within(target, other)));
    /**
     * A folder's folders in order: its layers first, as data flows to the screen, then the rest, `features` before
     * `test`; each folder's other folders by what they depend on, those depending on nothing among them first.
     */
    const ordered = (folders: readonly string[]): string[] => {
        const layers = folders.filter(isLayer).sort((a, b) => layerOrder.indexOf(basename(a)) - layerOrder.indexOf(basename(b)));
        const rest = folders.filter(folder => !isLayer(folder));
        const sorted: string[] = [];
        const left = new Set(rest);
        while (left.size > 0) {
            const ready = [...left].filter(folder => ![...left].some(other => other !== folder && dependsOn(folder, other)));
            const next = ready.length > 0 ? ready : [...left];
            const first = next.sort((a, b) => (basename(a) === 'test' ? 1 : 0) - (basename(b) === 'test' ? 1 : 0) || a.localeCompare(b))[0];
            if (first === undefined) break;
            sorted.push(first);
            left.delete(first);
        }
        return [...layers, ...sorted];
    };
    const folderOf = (path: string): Folder => {
        const module = graph.componentSet.has(path);
        return {
            name: path === '.' ? name : basename(path),
            path,
            module,
            layer: isLayer(path),
            declarations: module ? graph.rootFiles(path).flatMap(file => declarationsOf(graph.moduleOf(file), file)) : [],
            systems: module ? graph.rootFiles(path).flatMap(file => systemsOf(graph.moduleOf(file), file, accessOf, keysOf(file))) : [],
            folders: ordered(childrenOf.get(path) ?? []).map(folderOf),
        };
    };
    return { name, root: folderOf('.') };
};
