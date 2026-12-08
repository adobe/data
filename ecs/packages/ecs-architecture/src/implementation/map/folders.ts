// © 2026 Adobe. MIT License. See /LICENSE for details.
import { loadParser } from '#parser';
import type { Config } from '../../config.js';
import { analyze, settingsOf } from '../graph.js';
import { declarationsOf } from './declarations.js';
import type { AccessOf } from './access.js';
import { keysIn } from './keys.js';
import { declaratorIn, systemAt, systemsOf, type ElementAccess } from './systems.js';
import { elementsOf } from './elements.js';
import { connectOf } from './connect.js';
import { indexesOf } from './indexes.js';
import { archetypesOf } from './archetypes.js';
import type { ESTree } from 'vite';
import { bindingOrigin } from '../check/systems.js';
import { docOf, exportedVariables, lineOf, statementOf, textOf } from '../syntax.js';
import { basename, dirname } from '../path.js';

/** A component or resource a module declares: `label : string`. */
export type Declaration = {
    readonly kind: 'component' | 'resource';
    readonly name: string;
    /** Its `type`, as written. */
    readonly type: string;
    /** What other modules may do with it, by its `public` trait: read and write it (`true`), only read or write it, or neither. */
    readonly public: boolean | 'read' | 'write';
    /** Whether a module's public files export it, rather than it being one of its internals or a plugin's parts. */
    readonly exported: boolean;
    /** The doc comment of its key. */
    readonly doc: string;
    /** Its record of traits as written: `[done]: { type: boolean }`. */
    readonly record: string;
    /** The file declaring it, by its path in the source folder, and the line it starts on there. */
    readonly file: string;
    readonly line: number;
};

/** A field of an object type: a system's input's or an event's detail's, by its type as written, without `readonly`, and where it's declared. */
export type FieldSummary = { readonly name: string; readonly optional: boolean; readonly type: string; readonly expanded?: string; readonly doc: string; readonly file: string; readonly line: number };

/** A custom element a module exports: its class, the tag it's defined as, and the properties code may set on it. */
export type ElementSummary = {
    readonly name: string;
    readonly tag?: string;
    /** The class it extends, by `file#Class`, when it's declared in this app. */
    readonly extends?: string;
    /** The class's doc comment. */
    readonly doc: string;
    /** Each property other code may get or set, its superclasses' included, by its type as written, with its doc comment. */
    readonly properties: readonly { readonly name: string; readonly type: string; readonly expanded?: string; readonly get: boolean; readonly set: boolean; readonly doc: string; readonly file: string; readonly line: number }[];
    /** Each event it dispatches, by name, with its type as written, `CustomEvent<Range>`, and its doc comment. */
    readonly events: readonly { readonly name: string; readonly type: string; readonly expanded?: string; readonly fields?: readonly FieldSummary[]; readonly doc: string; readonly file: string; readonly line: number }[];
    /** The file declaring it, by its path in the source folder, and the line it starts on there. */
    readonly file: string;
    readonly line: number;
};

/**
 * What a plugin's `connect` does: each event it listens for, with the systems its handler runs, by `file#name`, and the
 * input it gives each, by its fields' names; the elements constants it defines elements by; and the plugins it connects, by `file#name`.
 */
export type ConnectSummary = {
    readonly listeners: readonly {
        readonly event: string;
        readonly runs: readonly {
            readonly system: string;
            readonly name: string;
            /** Each field of an object literal input, with the event detail field it's given, `detail` of `event.detail.label`, or else its value as written. */
            readonly fields: readonly { readonly name: string; readonly detail?: string; readonly value: string }[];
        }[];
        readonly source: string;
        readonly line: number;
    }[];
    /** The elements layers' constants it defines elements by, `todosElements`, each with the tags it names and where it's declared. */
    readonly definitions: readonly { readonly name: string; readonly tags: readonly string[]; readonly doc: string; readonly source: string; readonly file: string; readonly line: number }[];
    readonly connects: readonly string[];
    readonly source: string;
    readonly line: number;
};

/** A plugin a module exports, with the systems it adds that this app declares, and what its `connect` does, if it has one. */
export type PluginSummary = {
    readonly name: string;
    readonly systems: readonly SystemSummary[];
    readonly connect?: ConnectSummary;
    /** Its doc comment, and its declaration's code as written. */
    readonly doc: string;
    readonly source: string;
    /** The file declaring it, by its path in the source folder, and the line it starts on there. */
    readonly file: string;
    readonly line: number;
};

/** An index a module declares by `Index.create`. */
export type IndexSummary = {
    readonly name: string;
    /** The components it's keyed by, in order, each by `file#name`. */
    readonly key: readonly string[];
    /** The components it holds with and without beside its key, by `file#name`. */
    readonly query: { readonly with: readonly string[]; readonly not: readonly string[] };
    readonly sorted: boolean;
    readonly unique: boolean;
    /** Whether a module's public files export it, rather than it being one of its internals or a plugin's parts. */
    readonly exported: boolean;
    /** Its doc comment, and its declaration's code as written. */
    readonly doc: string;
    readonly source: string;
    /** The file declaring it, by its path in the source folder, and the line it starts on there. */
    readonly file: string;
    readonly line: number;
};

/** An archetype: a TypeSpace whose `components` member lists the components its entities spawn with. */
export type ArchetypeSummary = {
    /** The TypeSpace's name, `Todo`, and the constant its components are, `components`. */
    readonly name: string;
    readonly constant: string;
    /** The TypeSpace's folder, by its path in the source folder. */
    readonly typeSpace: string;
    /** Its components, in order, each by `file#name`. */
    readonly members: readonly string[];
    /** Its doc comment, and its declaration's code as written. */
    readonly doc: string;
    readonly source: string;
    /** The file declaring it, by its path in the source folder, and the line it starts on there. */
    readonly file: string;
    readonly line: number;
};

/** A system a module exports. */
export type SystemSummary = {
    readonly name: string;
    /** How it runs: a GPU kernel, a kernel on the world's workers, a group of systems, a render, entered, exited or changes system, or a plain or readonly one. */
    readonly runs: 'system' | 'readonly' | 'kernel' | 'gpu kernel' | 'group' | 'render' | 'entered' | 'exited' | 'changes';
    /** Its doc comment. */
    readonly doc: string;
    /** Its declaration's code, as written. */
    readonly source: string;
    /** What it matches, each part as written: a query it spreads is its text in `with`. */
    readonly query?: { readonly with: readonly string[]; readonly not: readonly string[]; readonly where: boolean };
    /** A group's systems, as written. */
    readonly systems?: readonly string[];
    /** A group's systems that resolve to declarations of this app, by `file#name`. */
    readonly members?: readonly string[];
    /**
     * What its body reads, writes, adds and removes, as the build infers it: each a declaration by `file#name`, a list
     * of keys standing for its keys. Left out where the build can't tell.
     */
    readonly access?: {
        readonly read: readonly string[]; readonly write: readonly string[]; readonly add: readonly string[]; readonly remove: readonly string[];
        readonly delete: readonly string[];
    };
    /** The constants, by `file#name`, its body spawns entities with, a list spread into one included. */
    readonly spawns?: readonly string[];
    /** The indexes its lookups look up, each with whether it runs only when the index's entries change. */
    readonly lookups?: readonly { readonly index: IndexSummary; readonly changed: boolean }[];
    /** The type of the input it's run with, as written, without `readonly`, and its expansion where it names an object type of the app. */
    readonly input?: string;
    readonly expanded?: string;
    /** The fields of its input, when its type is an object type, written in place or named. */
    readonly fields?: readonly FieldSummary[];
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
    /**
     * The components and resources a module's public files export, then those its other files declare that a system,
     * index or query uses; empty for a group.
     */
    readonly declarations: readonly Declaration[];
    /** The indexes a module's public files export; empty for a group. */
    readonly indexes: readonly IndexSummary[];
    /** The archetypes a module's public files export; empty for a group. */
    readonly archetypes: readonly ArchetypeSummary[];
    /** The systems a module exports, but those its plugins add; empty for a group. */
    readonly systems: readonly SystemSummary[];
    /** The custom elements a module exports; empty for a group. */
    readonly elements: readonly ElementSummary[];
    /** The plugins a module exports, each with its systems; empty for a group. */
    readonly plugins: readonly PluginSummary[];
    readonly folders: readonly Folder[];
};

/**
 * An application's source as nested folders and the modules they hold, from its root: `files` is every `.ts` and `.md`
 * file of its source folder, by its path in that folder, posix, to its text; `name` names the root. `accessOf` gives
 * what each system uses, as the build infers it.
 */
export const foldersOf = async (files: Readonly<Record<string, string>>, name: string, config?: Config, accessOf?: AccessOf): Promise<Folder> => {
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
    /** A layer: a component outside any other, named one of the layers; a part named like one, `model/model/`, isn't. */
    const isLayer = (path: string): boolean => graph.componentSet.has(path) && graph.componentOf(path) === undefined && graph.layers.includes(basename(path));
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
    /** A system with its group's systems resolved to their declarations. */
    const withMembers = (system: SystemSummary): SystemSummary => system.systems === undefined ? system : {
        ...system,
        members: system.systems.flatMap(each => {
            const origin = bindingOrigin(graph, system.file, each);
            return origin === undefined ? [] : [`${origin.file}#${origin.name}`];
        }),
    };
    /** A plugin's value, a plugin being an exported object literal with `systems` or `connect`; its properties by name. */
    const pluginValue = (declarator: ESTree.VariableDeclarator): ReadonlyMap<string, ESTree.Expression> | undefined => {
        const init = declarator.init;
        if (declarator.id.type !== 'Identifier' || init?.type !== 'ObjectExpression') return undefined;
        const properties = new Map<string, ESTree.Expression>();
        for (const property of init.properties) {
            if (property.type === 'Property' && !property.computed && property.key.type === 'Identifier') properties.set(property.key.name, property.value);
        }
        return properties.has('systems') || properties.has('connect') ? properties : undefined;
    };
    /** Every plugin a module exports, by `file#name`. */
    const pluginIds = new Set<string>();
    for (const module of graph.components) {
        for (const file of graph.rootFiles(module)) {
            for (const variable of exportedVariables(graph.moduleOf(file))) {
                for (const declarator of variable.declarations) if (declarator.id.type === 'Identifier' && pluginValue(declarator) !== undefined) pluginIds.add(`${file}#${declarator.id.name}`);
            }
        }
    }
    /** The plugins a module's file exports, each with the systems it lists that are declared in this app, and what its `connect` does. */
    const pluginsIn = (file: string, setsOf: ElementAccess): PluginSummary[] =>
        exportedVariables(graph.moduleOf(file)).flatMap(variable => variable.declarations.flatMap((declarator): PluginSummary[] => {
            const properties = pluginValue(declarator);
            if (declarator.id.type !== 'Identifier' || properties === undefined) return [];
            const listed = properties.get('systems');
            const systems = (listed?.type === 'ArrayExpression' ? listed.elements : []).flatMap(element => {
                if (element?.type !== 'Identifier') return [];
                const origin = bindingOrigin(graph, file, element.name);
                const found = origin === undefined ? undefined : declaratorIn(graph.moduleOf(origin.file), origin.name);
                const system = origin === undefined || found === undefined ? undefined : systemAt(graph, origin.file, found, accessOf, keysOf(origin.file), setsOf);
                return system === undefined ? [] : [withMembers(system)];
            });
            const connect = properties.get('connect');
            const id = `${file}#${declarator.id.name}`;
            const declaring = graph.moduleOf(file);
            const statement = statementOf(declaring, declarator);
            return [{
                name: declarator.id.name, systems, ...(connect === undefined ? {} : { connect: connectOf(graph, file, connect, each => pluginIds.has(each), id) }),
                doc: docOf(declaring, statement), source: textOf(declaring, statement), file, line: lineOf(declaring, statement),
            }];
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
            indexes: module ? graph.rootFiles(path).flatMap(file => indexesOf(graph, file)) : [],
            archetypes: module ? graph.rootFiles(path).flatMap(file => archetypesOf(graph, file)) : [],
            systems: module ? graph.rootFiles(path).flatMap(file => systemsOf(graph, file, accessOf, keysOf(file), setsOf))
                .filter(system => !inPlugins.has(`${system.file}#${system.name}`)).map(withMembers) : [],
            elements: module ? graph.rootFiles(path).flatMap(file => elementsOf(graph, file)) : [],
            plugins,
            folders: ordered(childrenOf.get(path) ?? []).map(folderOf),
        };
    };
    const root = folderOf('.');
    /** The declarations, by `file#name`, a module's public files export. */
    const exported = new Set<string>();
    /** The keys, by `file#name`, systems, indexes, queries and archetypes use. */
    const used = new Set<string>();
    const useIndex = (index: IndexSummary): void => { for (const key of [...index.key, ...index.query.with, ...index.query.not]) used.add(key); };
    const useSystem = (system: SystemSummary): void => {
        const access = system.access;
        if (access !== undefined) for (const key of [...access.read, ...access.write, ...access.add, ...access.remove, ...access.delete]) used.add(key);
        for (const lookup of system.lookups ?? []) useIndex(lookup.index);
    };
    const gather = (folder: Folder): void => {
        for (const declaration of folder.declarations) exported.add(`${declaration.file}#${declaration.name}`);
        folder.indexes.forEach(useIndex);
        for (const archetype of folder.archetypes) for (const key of archetype.members) used.add(key);
        folder.systems.forEach(useSystem);
        for (const plugin of folder.plugins) plugin.systems.forEach(useSystem);
        folder.folders.forEach(gather);
    };
    gather(root);
    /** The declarations no module exports that something uses, by the module holding their file. */
    const unexported = new Map<string, Declaration[]>();
    for (const file of new Set([...used].filter(key => !exported.has(key)).map(key => key.slice(0, key.indexOf('#'))))) {
        const module = graph.componentOf(file);
        if (module === undefined || !graph.tsPaths.includes(file)) continue;
        const found = declarationsOf(graph.moduleOf(file), file, true).filter(declaration => used.has(`${file}#${declaration.name}`) && !exported.has(`${file}#${declaration.name}`));
        unexported.set(module, [...unexported.get(module) ?? [], ...found.map(declaration => ({ ...declaration, exported: false }))]);
    }
    const withUnexported = (folder: Folder): Folder => ({
        ...folder, declarations: [...folder.declarations, ...unexported.get(folder.path) ?? []], folders: folder.folders.map(withUnexported),
    });
    return withUnexported(root);
};
