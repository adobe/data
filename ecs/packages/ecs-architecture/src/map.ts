// © 2026 Adobe. MIT License. See /LICENSE for details.
import { loadParser } from '#parser';
import type { Config } from './config.js';
import { analyze, settingsOf } from './implementation/graph.js';
import { declarationsOf } from './implementation/map/declarations.js';
import { systemsOf } from './implementation/map/systems.js';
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
 * folder, posix, to its text; `name` names the root.
 */
export const map = async (files: Readonly<Record<string, string>>, name: string, config?: Config): Promise<ArchitectureMap> => {
    const graph = analyze(files, settingsOf(config), await loadParser());
    const held = new Set<string>(['.']);
    for (const module of graph.components) for (let dir = module; dir !== '.'; dir = dirname(dir)) held.add(dir);
    const childrenOf = new Map<string, string[]>();
    for (const dir of [...held].sort()) {
        if (dir === '.') continue;
        const parent = dirname(dir);
        childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), dir]);
    }
    const folderOf = (path: string): Folder => {
        const module = graph.componentSet.has(path);
        return {
            name: path === '.' ? name : basename(path),
            path,
            module,
            declarations: module ? graph.rootFiles(path).flatMap(file => declarationsOf(graph.moduleOf(file), file)) : [],
            systems: module ? graph.rootFiles(path).flatMap(file => systemsOf(graph.moduleOf(file), file)) : [],
            folders: (childrenOf.get(path) ?? []).map(folderOf),
        };
    };
    return { name, root: folderOf('.') };
};
