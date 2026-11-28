// © 2026 Adobe. MIT License. See /LICENSE for details.
import { loadParser } from '#parser';
import type { Config } from './config.js';
import { analyze, settingsOf } from './implementation/graph.js';
import { declarationsOf } from './implementation/map/declarations.js';
import type { AccessOf } from './implementation/map/access.js';
import { keysIn } from './implementation/map/keys.js';
import { declaratorIn, systemAt, systemsOf, type ElementAccess } from './implementation/map/systems.js';
import { elementsOf } from './implementation/map/elements.js';
import { triggersIn } from './implementation/map/triggers.js';
import { bindingOrigin } from './implementation/check/systems.js';
import { exportedVariables } from './implementation/syntax.js';
import { basename, dirname } from './implementation/path.js';

/** A component or resource a module declares in its public files: `label : string`. */
export type Declaration = {
    readonly kind: 'component' | 'resource';
    readonly name: string;
    /** Its `type`, as written. */
    readonly type: string;
    /** What other modules may do with it, by its `public` trait: read and write it (`true`), only read or write it, or neither. */
    readonly public: boolean | 'read' | 'write';
    /** The doc comment of its key. */
    readonly doc: string;
    /** Its record of traits as written: `[done]: { type: boolean }`. */
    readonly record: string;
    /** The file declaring it, by its path in the source folder, and the line it starts on there. */
    readonly file: string;
    readonly line: number;
};

/** A custom element a module exports: its class, the tag it's defined as, and the properties code may set on it. */
export type ElementSummary = {
    readonly name: string;
    readonly tag?: string;
    /** The class's doc comment. */
    readonly doc: string;
    /** Each property other code may get or set, its superclasses' included, by its type as written, with its doc comment. */
    readonly properties: readonly { readonly name: string; readonly type: string; readonly get: boolean; readonly set: boolean; readonly doc: string; readonly file: string; readonly line: number }[];
    /** Each event it dispatches, by name, with its type as written, `CustomEvent<Range>`, and its doc comment. */
    readonly events: readonly { readonly name: string; readonly type: string; readonly doc: string; readonly file: string; readonly line: number }[];
    /** The file declaring it, by its path in the source folder, and the line it starts on there. */
    readonly file: string;
    readonly line: number;
};

/** A plugin a module exports, with the systems it adds that its module declares. */
export type PluginSummary = { readonly name: string; readonly systems: readonly SystemSummary[]; readonly file: string };

/** A system a module exports. */
export type SystemSummary = {
    readonly name: string;
    /** How it runs: a GPU kernel, a kernel on the world's workers, a group of systems, a render, entered, exited or changes system, or a plain or readonly one. */
    readonly runs: 'system' | 'readonly' | 'kernel' | 'gpu kernel' | 'group' | 'render' | 'entered' | 'exited' | 'changes';
    /** Its doc comment. */
    readonly doc: string;
    /** Its declaration's code, as written. */
    readonly source: string;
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
    /** The file declaring it, by its path in the source folder, and the line it starts on there. */
    readonly file: string;
    readonly line: number;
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
    /** The systems a module exports, but those its plugins add; empty for a group. */
    readonly systems: readonly SystemSummary[];
    /** The custom elements a module exports; empty for a group. */
    readonly elements: readonly ElementSummary[];
    /** The plugins a module exports, each with its systems; empty for a group. */
    readonly plugins: readonly PluginSummary[];
    readonly folders: readonly Folder[];
};

/** An event that runs a system: its name, and the system by `file#name`. */
export type Trigger = { readonly event: string; readonly system: string };

/** An application's source as nested folders and the modules they hold, and which systems its elements' events run. */
export type ArchitectureMap = { readonly name: string; readonly root: Folder; readonly triggers: readonly Trigger[] };

/**
 * The map of an application's source: `files` is every `.ts` and `.md` file of its source folder, by its path in that
 * folder, posix, to its text; `name` names the root. `accessOf` gives what each system uses, as the build infers it.
 */
export const map = async (files: Readonly<Record<string, string>>, name: string, config?: Config, accessOf?: AccessOf): Promise<ArchitectureMap> => {
    const graph = analyze(files, settingsOf(config), await loadParser());
    const keysOf = keysIn(graph);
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
    /** Every custom element a module exports, by `file#Class`. */
    const elements = new Map<string, ElementSummary>();
    for (const module of graph.components) {
        for (const file of graph.rootFiles(module)) for (const element of elementsOf(graph, file)) elements.set(`${file}#${element.name}`, element);
    }
    /**
     * The element properties, `file#Class.property`, that getting or setting these names gets or sets in a module: those
     * of the elements its files import that have a property of the name to get or set. A guess by name, as the build
     * doesn't follow the DOM.
     */
    const setsIn = (path: string) => {
        const imported = new Map<string, ElementSummary>();
        for (const file of graph.tsPaths) {
            if (graph.componentOf(file) !== path) continue;
            for (const { names } of graph.importsOf(file)) {
                for (const name of names) {
                    const origin = bindingOrigin(graph, file, name);
                    const element = origin === undefined ? undefined : elements.get(`${origin.file}#${origin.name}`);
                    if (origin !== undefined && element !== undefined) imported.set(`${origin.file}#${origin.name}`, element);
                }
            }
        }
        return (names: readonly string[], how: 'get' | 'set'): string[] => [...imported].flatMap(([id, element]) =>
            element.properties.filter(property => property[how] && names.includes(property.name)).map(property => `${id}.${property.name}`));
    };
    /** The plugins a module's file exports: each `{ systems: [...] }` value, with the systems it lists that are declared in this app. */
    const pluginsIn = (file: string, setsOf: ElementAccess): PluginSummary[] =>
        exportedVariables(graph.moduleOf(file)).flatMap(variable => variable.declarations.flatMap((declarator): PluginSummary[] => {
            const init = declarator.init;
            if (declarator.id.type !== 'Identifier' || init?.type !== 'ObjectExpression') return [];
            const listed = init.properties.find(property => property.type === 'Property' && !property.computed && property.key.type === 'Identifier' && property.key.name === 'systems');
            if (listed?.type !== 'Property' || listed.value.type !== 'ArrayExpression') return [];
            const systems = listed.value.elements.flatMap(element => {
                if (element?.type !== 'Identifier') return [];
                const origin = bindingOrigin(graph, file, element.name);
                const found = origin === undefined ? undefined : declaratorIn(graph.moduleOf(origin.file), origin.name);
                const system = origin === undefined || found === undefined ? undefined : systemAt(graph.moduleOf(origin.file), origin.file, found, accessOf, keysOf(origin.file), setsOf);
                return system === undefined ? [] : [system];
            });
            return [{ name: declarator.id.name, systems, file }];
        }));
    const folderOf = (path: string): Folder => {
        const module = graph.componentSet.has(path);
        const setsOf = setsIn(path);
        const plugins = module ? graph.rootFiles(path).flatMap(file => pluginsIn(file, setsOf)) : [];
        const inPlugins = new Set(plugins.flatMap(plugin => plugin.systems.map(system => `${system.file}#${system.name}`)));
        return {
            name: path === '.' ? name : basename(path),
            path,
            module,
            layer: isLayer(path),
            declarations: module ? graph.rootFiles(path).flatMap(file => declarationsOf(graph.moduleOf(file), file)) : [],
            systems: module ? graph.rootFiles(path).flatMap(file => systemsOf(graph.moduleOf(file), file, accessOf, keysOf(file), setsOf))
                .filter(system => !inPlugins.has(`${system.file}#${system.name}`)) : [],
            elements: module ? graph.rootFiles(path).flatMap(file => elementsOf(graph, file)) : [],
            plugins,
            folders: ordered(childrenOf.get(path) ?? []).map(folderOf),
        };
    };
    return { name, root: folderOf('.'), triggers: triggersIn(graph) };
};
