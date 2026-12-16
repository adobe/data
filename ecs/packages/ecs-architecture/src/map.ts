// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Config } from './config.js';
import type { AccessOf } from './implementation/map/access.js';
import { foldersOf, type ElementSummary, type FieldSummary, type Folder, type IndexSummary, type PluginSummary, type SystemSummary } from './implementation/map/folders.js';
import { dirname } from './implementation/path.js';

/**
 * A node's id: `<kind>:<where>`, stable, readable and unique. `<where>` is a folder's path in the source folder, `.` for
 * the root; `<file>#<name>` for what a file declares (component, resource, index, archetype, system, element, plugin, definitions); a
 * part of one after a dot: `property:<file>#<Class>.<property>`, `event:<file>#<Class>.<event>`,
 * `field:<file>#<system>.<field>`, `field:<file>#<Class>.<event>.<field>`, `connect:<file>#<plugin>`,
 * `listener:<file>#<plugin>.<event>` (then `.2`, `.3` for the same event again).
 */
export type NodeId = string;

/** What every node has: its name, its parent (but the root), and where the source declares it, if it does. */
type Common = {
    readonly name: string;
    readonly parent?: NodeId;
    /** The file declaring it, by its path in the source folder, and the line it starts on there. */
    readonly file?: string;
    readonly line?: number;
    /** Its doc comment, and its declaration's code as written. */
    readonly doc?: string;
    readonly source?: string;
};

/** A folder holding a module somewhere under it; its children name it as their parent. */
export type FolderNode = Common & {
    readonly kind: 'folder';
    /** Whether it's a module: a folder with a public `index.ts`. */
    readonly module: boolean;
    /** Whether it's one of a feature's layers: `model`, `ports`, `elements`, `view`. */
    readonly layer: boolean;
    /** Its place among its siblings: layers as data flows to the screen, then the rest by what they depend on, `test` last. */
    readonly order: number;
};

/**
 * A component or resource a module declares: one its public files export, or one its internals or a plugin's parts
 * declare that a system, index or query uses.
 */
export type DeclarationNode = Common & {
    readonly kind: 'component' | 'resource';
    /** Its `type`, as written. */
    readonly type: string;
    /** What other modules may do with it, by its `public` trait: read and write it (`true`), only read or write it, or neither. */
    readonly public: boolean | 'read' | 'write';
    /** Whether its module's public files export it. */
    readonly exported: boolean;
};

/**
 * An index a module declares by `Index.create`: the components it's keyed by, in order, and those of its `with` and
 * `not`: one its public files export, or one its internals or a plugin's parts declare, found by the
 * systems looking it up.
 */
export type IndexNode = Common & {
    readonly kind: 'index';
    readonly key: readonly NodeId[];
    readonly query: { readonly with: readonly NodeId[]; readonly not: readonly NodeId[] };
    readonly sorted: boolean;
    readonly unique: boolean;
    /** Whether its module's public files export it. */
    readonly exported: boolean;
};

/**
 * An archetype: a TypeSpace whose `components` member lists the components its entities spawn with, named for the
 * TypeSpace, `Todo`.
 */
export type ArchetypeNode = Common & {
    readonly kind: 'archetype';
    /** The TypeSpace's folder. */
    readonly typeSpace: NodeId;
    /** The systems and indexes the TypeSpace declares: its operations. */
    readonly operations: readonly NodeId[];
    /** Its components, in order, a list spread into it standing for its own. */
    readonly members: readonly NodeId[];
    /** The systems spawning entities with it, or with a list it's spread into. */
    readonly spawnedBy: readonly NodeId[];
    /** Whether its module's public files export it. */
    readonly exported: boolean;
};

/** A system a module exports or a plugin adds. */
export type SystemNode = Common & {
    readonly kind: 'system';
    readonly runs: SystemSummary['runs'];
    /** What it matches, each part as written, a query it spreads by its name. */
    readonly query?: SystemSummary['query'];
    /** The indexes its lookups look up, each with whether it runs only when the index's entries change. */
    readonly lookups?: readonly { readonly index: NodeId; readonly changed: boolean }[];
    /** A group's systems that resolve. */
    readonly group?: readonly NodeId[];
    /** Its input's type as written, without `readonly`, and its expansion where it names an object type of the app. */
    readonly inputType?: string;
    readonly expanded?: string;
    /** The fields of its input, when its type is an object type, written in place or named. */
    readonly input?: readonly NodeId[];
    /**
     * The components, resources and element properties its body reads, writes, adds and removes, as the build infers it;
     * and the components of the entities it deletes, despawning them: what the query they're found by matches with.
     */
    readonly reads?: readonly NodeId[];
    readonly writes?: readonly NodeId[];
    readonly adds?: readonly NodeId[];
    readonly removes?: readonly NodeId[];
    readonly deletes?: readonly NodeId[];
    /** What the build compiles it to, where it compiles to anything. */
    readonly compiled?: CompiledSystem;
};

/**
 * A form the build compiles a system to: `compiled`, the code it compiles to; `eligible`, the code it would compile to
 * if declared so, and how; `registration`, code the world generates when it registers the system, from what the build
 * can't see in the system's module, and why.
 */
export type CompiledForm =
    | { readonly state: 'compiled'; readonly code: string }
    | { readonly state: 'eligible'; readonly code: string; readonly reason: string }
    | { readonly state: 'registration'; readonly reason: string };

/**
 * What the build compiles a system to: what runs it by default, in the build's words, and each form it has: its JS
 * kernel, its WASM kernel as WAT, and its WGSL compute shader.
 */
export type CompiledSystem = {
    readonly runsOn: string;
    readonly js?: CompiledForm;
    readonly wasm?: CompiledForm;
    readonly wgsl?: CompiledForm;
};

/** What the build compiles each system a file of the source folder declares to, by the name it's bound to. */
export type CompiledOf = (file: string) => Promise<ReadonlyMap<string, CompiledSystem>>;

/** A custom element a module exports. */
export type ElementNode = Common & {
    readonly kind: 'element';
    readonly tag?: string;
    /** The element it extends, when that's one of this app's. */
    readonly extends?: NodeId;
};

/** A property of an element other code may get or set, its superclasses' included. */
export type PropertyNode = Common & { readonly kind: 'property'; readonly type: string; readonly expanded?: string; readonly get: boolean; readonly set: boolean };

/** An event an element dispatches. */
export type EventNode = Common & {
    readonly kind: 'event';
    readonly eventName: string;
    /** Its type as written, without `readonly`: `CustomEvent<Range>`; and its detail's expansion where that names an object type of the app. */
    readonly type: string;
    readonly expanded?: string;
    /** The fields of its detail, when that's an object type, written in place or named. */
    readonly fields?: readonly NodeId[];
};

/** A field of a system's input or an event's detail, by its type as written, without `readonly`, and its expansion where it names an object type of the app. */
export type FieldNode = Common & { readonly kind: 'field'; readonly type: string; readonly expanded?: string };

/** A plugin a module exports, named `plugin` as each layer's one is, its file telling its feature and layer; its systems and `connect` name it as their parent. */
export type PluginNode = Common & { readonly kind: 'plugin' };

/** A plugin's `connect`: the elements constants it defines elements by, and the plugins it connects. */
export type ConnectNode = Common & { readonly kind: 'connect'; readonly defines: readonly NodeId[]; readonly connects: readonly NodeId[] };

/** An elements layer's constant of the elements it defines, `todosElements`. */
export type DefinitionsNode = Common & { readonly kind: 'definitions'; readonly tags: readonly NodeId[] };

/**
 * An event a `connect` listens for and the systems its handler runs: each with its input's fields, by field id where
 * the system's input resolves, else name, to the event's detail field id it's given, else the value as written; and
 * its name, where the system isn't a node.
 */
export type ListenerNode = Common & {
    readonly kind: 'listener';
    readonly event: string;
    /** The events of that name elements dispatch. */
    readonly events: readonly NodeId[];
    readonly runs: readonly { readonly system: NodeId; readonly name?: string; readonly fields: Readonly<Record<string, string>> }[];
};

export type ArchitectureNode =
    | FolderNode | DeclarationNode | IndexNode | ArchetypeNode | SystemNode | ElementNode | PropertyNode | EventNode | FieldNode
    | PluginNode | ConnectNode | DefinitionsNode | ListenerNode;

/** An application's architecture, flat: every node by its id, each referring to others by id. */
export type ArchitectureDocument = {
    readonly format: 1;
    readonly name: string;
    /**
     * Links to the source: `source` is a url template, `{file}` standing for a file's path in the source folder and
     * `{line}` for a line in it: `vscode://file/<source folder>/{file}:{line}` to open it in VS Code,
     * `https://github.com/<owner>/<repository>/blob/<commit>/<source folder>/{file}#L{line}` on the web. Without it, the
     * source isn't linked.
     */
    readonly links?: { readonly source: string };
    readonly root: NodeId;
    readonly nodes: Readonly<Record<NodeId, ArchitectureNode>>;
};

/**
 * The architecture of an application's source: `files` is every `.ts` and `.md` file of its source folder, by its path
 * in that folder, posix, to its text; `name` names the root. `accessOf` gives what each system uses, as the build
 * infers it, and `compiledOf` what each compiles to, as the build describes it.
 */
export const architectureOf = async (files: Readonly<Record<string, string>>, name: string, config?: Config, accessOf?: AccessOf, compiledOf?: CompiledOf): Promise<ArchitectureDocument> => {
    const root = await foldersOf(files, name, config, accessOf);
    const compiled = new Map<string, CompiledSystem>();
    if (compiledOf !== undefined) {
        const systemFiles = new Set<string>();
        const visit = (folder: Folder): void => {
            for (const system of [...folder.systems, ...folder.plugins.flatMap(plugin => plugin.systems)]) systemFiles.add(system.file);
            folder.folders.forEach(visit);
        };
        visit(root);
        // One file at a time, as the build's compiler keeps what it last compiled.
        for (const file of systemFiles) for (const [binding, system] of await compiledOf(file)) compiled.set(`${file}#${binding}`, system);
    }
    return documentOf(root, name, compiled);
};

/** The flat document of an application's folders, from its root, with what each system compiles to by `file#name`. */
const documentOf = (root: Folder, name: string, compiled: ReadonlyMap<string, CompiledSystem>): ArchitectureDocument => {
    const nodes: Record<NodeId, ArchitectureNode> = {};
    const folders: Folder[] = [];
    const visit = (folder: Folder): void => { folders.push(folder); folder.folders.forEach(visit); };
    visit(root);
    const elements = folders.flatMap(folder => folder.elements);
    const declarationKinds = new Map(folders.flatMap(folder => folder.declarations.map((declaration): [string, DeclarationNode['kind']] => [`${declaration.file}#${declaration.name}`, declaration.kind])));
    const properties = new Set(elements.flatMap(element => element.properties.map(property => `${element.file}#${element.name}.${property.name}`)));
    /** The node a key or element property the analysis names by `file#name` is. */
    const referenceOf = (key: string): NodeId[] => {
        const kind = declarationKinds.get(key);
        return kind !== undefined ? [`${kind}:${key}`] : properties.has(key) ? [`property:${key}`] : [];
    };
    const elementIds = new Set(elements.map(element => `${element.file}#${element.name}`));
    const tagged = new Map(elements.flatMap((element): [string, NodeId][] => (element.tag === undefined ? [] : [[element.tag, `element:${element.file}#${element.name}`]])));
    const eventsNamed = (event: string): NodeId[] => elements.flatMap(element => element.events.filter(each => each.name === event).map(each => `event:${element.file}#${element.name}.${each.name}`));
    const folderIds = new Set(folders.map(folder => `folder:${folder.path}`));
    /** The folder holding a file. */
    const folderHolding = (file: string): NodeId => {
        for (let dir = dirname(file); ; dir = dirname(dir)) {
            if (folderIds.has(`folder:${dir}`) || dir === '.') return `folder:${dir}`;
        }
    };
    const fieldNodes = (owner: string, fields: readonly FieldSummary[] | undefined, parent: NodeId): NodeId[] => (fields ?? []).map(field => {
        const id = `field:${owner}.${field.name}`;
        nodes[id] = { kind: 'field', name: field.name, parent, type: field.type, ...(field.expanded === undefined ? {} : { expanded: field.expanded }), doc: field.doc, file: field.file, line: field.line };
        return id;
    });
    /** Each system's input fields by name, by system id. */
    const inputs = new Map<NodeId, ReadonlyMap<string, NodeId>>();
    const addIndex = (index: IndexSummary, parent: NodeId): NodeId => {
        const id = `index:${index.file}#${index.name}`;
        nodes[id] ??= {
            kind: 'index', name: index.name, parent, key: index.key.flatMap(referenceOf),
            query: { with: index.query.with.flatMap(referenceOf), not: index.query.not.flatMap(referenceOf) },
            sorted: index.sorted, unique: index.unique, exported: index.exported, doc: index.doc, source: index.source, file: index.file, line: index.line,
        };
        return id;
    };
    const addSystem = (system: SystemSummary, parent: NodeId): void => {
        const key = `${system.file}#${system.name}`, id = `system:${key}`;
        const input = system.fields === undefined ? undefined : fieldNodes(key, system.fields, id);
        if (system.fields !== undefined) inputs.set(id, new Map(system.fields.map(field => [field.name, `field:${key}.${field.name}`])));
        const access = system.access;
        const compiledTo = compiled.get(key);
        nodes[id] = {
            kind: 'system', name: system.name, parent, runs: system.runs, doc: system.doc, source: system.source, file: system.file, line: system.line,
            ...(system.query === undefined ? {} : { query: system.query }),
            ...(system.lookups === undefined ? {} : { lookups: system.lookups.map(lookup => ({ index: addIndex(lookup.index, folderHolding(lookup.index.file)), changed: lookup.changed })) }),
            ...(system.members === undefined ? {} : { group: system.members.map(member => `system:${member}`) }),
            ...(system.input === undefined ? {} : { inputType: system.input }),
            ...(system.expanded === undefined ? {} : { expanded: system.expanded }),
            ...(input === undefined ? {} : { input }),
            ...(access === undefined ? {} : {
                reads: access.read.flatMap(referenceOf), writes: access.write.flatMap(referenceOf), adds: access.add.flatMap(referenceOf), removes: access.remove.flatMap(referenceOf),
                deletes: access.delete.flatMap(referenceOf),
            }),
            ...(compiledTo === undefined ? {} : { compiled: compiledTo }),
        };
    };
    const addElement = (element: ElementSummary, parent: NodeId): void => {
        const key = `${element.file}#${element.name}`, id = `element:${key}`;
        nodes[id] = {
            kind: 'element', name: element.name, parent, doc: element.doc, file: element.file, line: element.line,
            ...(element.tag === undefined ? {} : { tag: element.tag }),
            ...(element.extends !== undefined && elementIds.has(element.extends) ? { extends: `element:${element.extends}` } : {}),
        };
        for (const property of element.properties) {
            nodes[`property:${key}.${property.name}`] = { kind: 'property', name: property.name, parent: id, type: property.type, ...(property.expanded === undefined ? {} : { expanded: property.expanded }), get: property.get, set: property.set, doc: property.doc, file: property.file, line: property.line };
        }
        for (const event of element.events) {
            const eventId = `event:${key}.${event.name}`;
            const fields = event.fields === undefined ? undefined : fieldNodes(`${key}.${event.name}`, event.fields, eventId);
            nodes[eventId] = { kind: 'event', name: event.name, eventName: event.name, parent: id, type: event.type, ...(event.expanded === undefined ? {} : { expanded: event.expanded }), ...(fields === undefined ? {} : { fields }), doc: event.doc, file: event.file, line: event.line };
        }
    };
    const addPlugin = (plugin: PluginSummary, parent: NodeId): void => {
        const key = `${plugin.file}#${plugin.name}`, id = `plugin:${key}`;
        nodes[id] = { kind: 'plugin', name: plugin.name, parent, doc: plugin.doc, source: plugin.source, file: plugin.file, line: plugin.line };
        for (const system of plugin.systems) addSystem(system, id);
    };
    const addConnect = (plugin: PluginSummary): void => {
        const key = `${plugin.file}#${plugin.name}`, id = `plugin:${key}`;
        const connect = plugin.connect;
        if (connect === undefined) return;
        const connectId = `connect:${key}`;
        const defines = connect.definitions.map(definition => {
            const definitionId = `definitions:${definition.file}#${definition.name}`;
            nodes[definitionId] = {
                kind: 'definitions', name: definition.name, parent: folderHolding(definition.file), doc: definition.doc, source: definition.source, file: definition.file, line: definition.line,
                tags: definition.tags.flatMap(tag => { const element = tagged.get(tag); return element === undefined ? [] : [element]; }),
            };
            return definitionId;
        });
        nodes[connectId] = { kind: 'connect', name: 'connect', parent: id, defines, connects: connect.connects.map(each => `plugin:${each}`), source: connect.source, file: plugin.file, line: connect.line };
        const seen = new Map<string, number>();
        for (const listener of connect.listeners) {
            const count = (seen.get(listener.event) ?? 0) + 1;
            seen.set(listener.event, count);
            const events = eventsNamed(listener.event);
            /** The detail field ids of the listened events, by name. */
            const details = new Map<string, NodeId>();
            for (const event of events) {
                const found = nodes[event];
                for (const field of found?.kind === 'event' ? found.fields ?? [] : []) {
                    const fieldName = nodes[field]?.name;
                    if (fieldName !== undefined && !details.has(fieldName)) details.set(fieldName, field);
                }
            }
            nodes[`listener:${key}.${listener.event}${count === 1 ? '' : `.${count}`}`] = {
                kind: 'listener', name: listener.event, parent: connectId, event: listener.event, events, source: listener.source, file: plugin.file, line: listener.line,
                runs: listener.runs.map(run => {
                    const system = `system:${run.system}`;
                    const input = inputs.get(system);
                    return {
                        system,
                        ...(nodes[system] === undefined ? { name: run.name } : {}),
                        fields: Object.fromEntries(run.fields.map(field => [
                            input?.get(field.name) ?? field.name,
                            (field.detail === undefined ? undefined : details.get(field.detail)) ?? field.value,
                        ])),
                    };
                }),
            };
        }
    };
    const addFolder = (folder: Folder, parent: NodeId | undefined, order: number): void => {
        const id = `folder:${folder.path}`;
        nodes[id] = { kind: 'folder', name: folder.name, ...(parent === undefined ? {} : { parent }), module: folder.module, layer: folder.layer, order };
        for (const declaration of folder.declarations) {
            nodes[`${declaration.kind}:${declaration.file}#${declaration.name}`] = {
                kind: declaration.kind, name: declaration.name, parent: id, type: declaration.type, public: declaration.public, exported: declaration.exported,
                doc: declaration.doc, source: declaration.record, file: declaration.file, line: declaration.line,
            };
        }
        for (const index of folder.indexes) addIndex(index, id);
        for (const element of folder.elements) addElement(element, id);
        folder.folders.forEach((child, index) => addFolder(child, id, index));
    };
    addFolder(root, undefined, 0);
    for (const folder of folders) {
        for (const system of folder.systems) addSystem(system, `folder:${folder.path}`);
        for (const plugin of folder.plugins) addPlugin(plugin, `folder:${folder.path}`);
    }
    const spawners = folders.flatMap(folder => [...folder.systems, ...folder.plugins.flatMap(plugin => plugin.systems)]);
    for (const folder of folders) {
        for (const archetype of folder.archetypes) {
            const key = `${archetype.file}#${archetype.constant}`;
            const typeSpace = `folder:${archetype.typeSpace}`;
            const operations = Object.entries(nodes).filter(([, node]) => (node.kind === 'system' || node.kind === 'index') && node.parent === typeSpace).map(([id]) => id);
            nodes[`archetype:${key}`] = {
                kind: 'archetype', name: archetype.name, parent: `folder:${folder.path}`, typeSpace, operations, members: archetype.members.flatMap(referenceOf),
                spawnedBy: [...new Set(spawners.filter(system => system.spawns?.includes(key)).map(system => `system:${system.file}#${system.name}`))],
                exported: true, doc: archetype.doc, source: archetype.source, file: archetype.file, line: archetype.line,
            };
        }
    }
    // Connects last, so their listeners find every event and system input they name.
    for (const plugin of folders.flatMap(folder => folder.plugins)) addConnect(plugin);
    return { format: 1, name, root: `folder:${root.path}`, nodes };
};
