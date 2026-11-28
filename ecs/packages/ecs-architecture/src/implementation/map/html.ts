// © 2026 Adobe. MIT License. See /LICENSE for details.
import { linksScript } from './links-script.js';
import { noteScript } from './note-script.js';
import type { ArchitectureMap, ConnectSummary, Declaration, ElementSummary, Folder, PluginSummary, SystemSummary } from '../../map.js';

/** What drawing a module needs of the whole map: every system, for its columns, and every plugin, by `file#name`. */
type Context = { readonly systems: readonly SystemSummary[]; readonly plugins: ReadonlyMap<string, PluginSummary> };

const escape = (text: string): string =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** What the hover panel shows of something: its file, doc comment and code, as `data-` attributes. */
const noteOf = (file: string, line: number, doc: string, code: string): string =>
    ` data-file="${escape(file)}" data-line="${line}" data-doc="${escape(doc)}" data-code="${escape(code)}"`;

const style = `
body { font: 13px/1.4 system-ui, sans-serif; margin: 16px; color: #222; background: #fafafa; }
h1 { font-size: 18px; margin: 0 0 12px; }
details { border: 1px solid #bbb; border-radius: 6px; margin: 4px; padding: 2px 8px 6px; background: #fff; }
details > summary { position: relative; z-index: 2; width: fit-content; cursor: pointer; font-weight: 600; padding: 2px 0; }
.folders { display: flex; align-items: flex-start; gap: 24px; }
.folders > *, .layers > * { flex: none; }
.layers { display: flex; flex-direction: column; align-items: stretch; gap: 20px; }
.group { border-style: dashed; background: transparent; }
.module { border: 2px solid #3b6fd8; background: #f3f7ff; }
.module > summary { color: #1f4fb3; }
.interface { display: grid; grid-auto-flow: column; column-gap: 48px; row-gap: 36px; justify-content: start; align-items: start; margin: 8px 28px; font: 12px/1.5 ui-monospace, monospace; }
.column { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.part { border: 1px solid #c9d6f2; border-radius: 4px; padding: 2px 8px 4px; background: #fff; }
.declaration { position: relative; }
.port { position: absolute; top: 50%; width: 7px; height: 7px; margin-top: -5px; border: 1.5px solid currentColor; border-radius: 50%; background: #fff; }
.port.none { display: none; }
.port.closed { border-style: dotted; opacity: 0.45; }
.port.write { left: -13px; }
.port.read { right: -13px; }
.part.components { color: #3b6fd8; }
.part.resources { color: #2e9e6a; }
.part .declaration > span:not(.port) { color: #222; }
.part .declaration > .type { color: #7a3e9d; }
.part.components { border-color: #3b6fd8; }
.part.resources { border-color: #2e9e6a; }
.part.element { color: #8a4fc7; border-color: #8a4fc7; }
.tag { font-weight: 600; color: #555; margin-bottom: 2px; }
.plugin { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 2px 8px 8px; border: 1px dashed #d08a2c; border-radius: 4px; }
.system { max-width: 26em; position: relative; border: 1px solid #d08a2c; border-radius: 4px; padding: 2px 8px; background: #fff; color: #d08a2c; }
.system > span:not(.port) { color: #222; }
.system .port.read { left: -6px; right: auto; }
.system .port.write { right: -6px; left: auto; }
.note { position: fixed; z-index: 3; display: none; max-width: min(720px, 60vw); max-height: 70vh; overflow: hidden; padding: 8px 10px;
    border: 1px solid #bbb; border-radius: 6px; background: #fffef8; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15); pointer-events: none; }
.tip { position: fixed; z-index: 3; display: none; max-width: 420px; padding: 5px 8px; border: 1px solid #bbb; border-radius: 4px;
    background: #fffef8; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12); pointer-events: none; white-space: pre-wrap; font: 12px/1.4 system-ui, sans-serif; color: #333; }
.note { pointer-events: auto; overflow: auto; }
.system, .declaration, .tag[data-code] { cursor: pointer; }
.note .file { font: 11px system-ui, sans-serif; color: #888; }
.note .file a { color: #2563eb; }
.note .doc { margin: 4px 0; white-space: pre-wrap; font: 12px/1.45 system-ui, sans-serif; color: #333; }
.note pre { margin: 4px 0 0; font: 11.5px/1.45 ui-monospace, monospace; white-space: pre; color: #222; }
.note .comment { color: #6a737d; font-style: italic; }
.note .string { color: #22863a; }
.note .number { color: #005cc5; }
.note .keyword { color: #d73a49; }
.note .type { color: #6f42c1; }
.note .key { color: #005cc5; }
.note .name { color: #24292e; }
svg.links { position: absolute; z-index: 1; top: 0; left: 0; pointer-events: none; overflow: visible; }
svg.links path { fill: none; }
svg.links .line { stroke-width: 1.25; opacity: 0.6; }
svg.links .hit { stroke: transparent; stroke-width: 15; pointer-events: stroke; }
svg.links .hot .line { stroke-width: 3; opacity: 1; }
svg.links .read { stroke: #1e6fd9; }
svg.links .write { stroke: #222; }
svg.links .add { stroke: #1f9d3a; }
svg.links .remove { stroke: #c62828; }
svg.links .event, svg.links .runs { stroke: #d08a2c; }
svg.links .event .line { stroke-dasharray: 2 3; }
svg.links .runs .line { stroke-dasharray: 6 3; }
.connect { position: relative; padding: 2px 8px 4px; border: 1px solid #d08a2c; border-radius: 4px; background: #fff; font-size: 11.5px; }
.connect .also { color: #666; }
.connect .definitions, .connect .connected { font-weight: 600; color: #444; cursor: pointer; }
.connect .connected.lit { color: #d08a2c; }
.plugin.lit { border-width: 2px; margin: -1px; box-shadow: 0 0 0 2px rgba(208, 138, 44, 0.25); }
.connect .definitions.lit { color: #8a4fc7; }
.defined.lit { font-weight: 700; color: #8a4fc7; }
.part.element.lit { border-width: 2px; margin: -1px; box-shadow: 0 0 0 2px rgba(138, 79, 199, 0.2); }
.listener { position: relative; color: #d08a2c; cursor: pointer; }
.listener > span:not(.port) { color: #222; }
.listener > .name { font-style: italic; color: #b06d12; }
.listener .runs { font-weight: 600; }
.listener .input { color: #666; }
.listener .port.write { left: -13px; }
.listener .port.read { right: -13px; }
.declaration.event > .name { font-style: italic; color: #b06d12; }
svg.links .violation .line { stroke: #c62828; stroke-dasharray: 5 3; opacity: 1; }
svg.links.front .hit { display: none; }
.declaration .name { font-weight: 600; }
.declaration .type { color: #7a3e9d; }
.modules { border-style: dotted; }
.system .name { font-weight: 600; }
.system .input, .system .match { color: #666 !important; }
.system .not { color: #b03030; }
`;

/** A component or resource, systems writing it joining it on the left and those reading it on the right. */
const declarationHtml = (declaration: Declaration, module: string): string => {
    const writable = declaration.public === true || declaration.public === 'write';
    const readable = declaration.public === true || declaration.public === 'read';
    return `<div class="declaration" data-key="${escape(`${declaration.file}#${declaration.name}`)}" data-module="${escape(module)}"`
        + ` data-public="${String(declaration.public)}"${noteOf(declaration.file, declaration.line, declaration.doc, declaration.record)}>`
        + `<span class="port write${writable ? '' : ' closed'}"></span>`
        + `<span class="name">${escape(declaration.name)}</span> : <span class="type">${escape(declaration.type)}</span>`
        + `<span class="port read${readable ? '' : ' closed'}"></span></div>`;
};

const matchHtml = (query: NonNullable<SystemSummary['query']>): string =>
    [...query.with.map(escape), ...query.not.map(key => `<span class="not">!${escape(key)}</span>`), ...(query.where ? ['where …'] : [])].join(', ');

/** The `data-` attributes listing what a system reads, writes, adds and removes, for its links. */
const accessAttributes = (system: SystemSummary): string =>
    system.access === undefined ? ''
        : (['read', 'write', 'add', 'remove'] as const).map(kind => ` data-${kind}="${escape(system.access?.[kind].join(' ') ?? '')}"`).join('');

/** A system, its input without `readonly`, as every input is immutable; what it reads joining it on the left and what it writes, adds and removes leaving on the right. */
const systemHtml = (system: SystemSummary, module: string): string =>
    `<div class="system"${accessAttributes(system)} data-id="${escape(`${system.file}#${system.name}`)}" data-module="${escape(module)}"${noteOf(system.file, system.line, system.doc, system.source)}><span class="port read"></span><span class="name">${escape(system.name)}</span>`
    + (system.input === undefined ? '' : `<span class="input">(${escape(system.input.replace(/\breadonly\s+/g, ''))})</span>`)
    + (system.query === undefined ? '' : ` <span class="match">[${matchHtml(system.query)}]</span>`)
    + (system.systems === undefined ? '' : ` <span class="match">→ ${system.systems.map(escape).join(', ')}</span>`)
    + '<span class="port write"></span></div>';

/** A part of a module's interface, its kind by its border's color, or nothing when it holds nothing. */
const partHtml = (kind: string, lines: readonly string[]): string =>
    lines.length === 0 ? '' : `<div class="part ${kind}">${lines.join('')}</div>`;

const keyOf = (declaration: Declaration): string => `${declaration.file}#${declaration.name}`;

/**
 * Each of a module's declarations' column, left to right as data flows: one a system computes from others sits right
 * of them, so those no system computes from the module's data come first. Declarations in a cycle share a column.
 */
const columnsOf = (declarations: readonly Declaration[], systems: readonly SystemSummary[]): Map<string, number> => {
    const keys = new Set(declarations.map(keyOf));
    const next = new Map<string, Set<string>>();
    for (const system of systems) {
        if (system.access === undefined) continue;
        const into = [...system.access.write, ...system.access.add].filter(key => keys.has(key));
        for (const from of system.access.read.filter(key => keys.has(key))) {
            for (const to of into) if (to !== from) next.set(from, (next.get(from) ?? new Set()).add(to));
        }
    }
    const reaches = (from: string, to: string, seen = new Set<string>()): boolean => {
        if (from === to) return true;
        if (seen.has(from)) return false;
        seen.add(from);
        return [...next.get(from) ?? []].some(each => reaches(each, to, seen));
    };
    const columns = new Map<string, number>([...keys].map(key => [key, 0]));
    for (let pass = 0; pass < keys.size; pass++) {
        for (const [from, tos] of next) {
            for (const to of tos) {
                if (reaches(to, from)) continue;
                const column = (columns.get(from) ?? 0) + 1;
                if (column > (columns.get(to) ?? 0)) columns.set(to, column);
            }
        }
    }
    return columns;
};

/** A system's column: under the leftmost of its module's declarations it writes, adds or removes, else the rightmost it reads. */
const systemColumn = (system: SystemSummary, columns: ReadonlyMap<string, number>): number => {
    const into = [...system.access?.write ?? [], ...system.access?.add ?? [], ...system.access?.remove ?? []].flatMap(key => columns.get(key) ?? []);
    if (into.length > 0) return Math.min(...into);
    const from = (system.access?.read ?? []).flatMap(key => columns.get(key) ?? []);
    return from.length > 0 ? Math.max(...from) : 0;
};

/**
 * A module's interface, left to right as data flows: each column its components over its resources, and under them
 * the systems computing them, each in its own border.
 */
/** A custom element, by its tag, and each property code may set on it, joined on the left by the systems setting it. */
const elementHtml = (element: ElementSummary, module: string): string =>
    `<div class="part element"${element.tag === undefined ? '' : ` data-tag="${escape(element.tag)}"`}><div class="tag"${noteOf(element.file, element.line, element.doc, `class ${element.name}`)}>${escape(element.tag === undefined ? element.name : `<${element.tag}>`)}</div>`
    + element.properties.map(property =>
        `<div class="declaration" data-key="${escape(`${element.file}#${element.name}.${property.name}`)}" data-module="${escape(module)}" data-public="true"${noteOf(property.file, property.line, property.doc, `${property.name}: ${property.type}`)}>`
        + `<span class="port write${property.set ? '' : ' none'}"></span>`
        + `<span class="name">${escape(property.name)}</span> : <span class="type">${escape(property.type)}</span>`
        + `<span class="port read${property.get ? '' : ' none'}"></span></div>`).join('')
    + element.events.map(event =>
        `<div class="declaration event" data-key="${escape(`${element.file}#${element.name}!${event.name}`)}" data-event="${escape(event.name)}" data-module="${escape(module)}" data-public="true"`
        + `${noteOf(event.file, event.line, event.doc, `"${event.name}": ${event.type}`)}>`
        + `<span class="name">${escape(event.name)}</span> : <span class="type">${escape(event.type.replace(/\breadonly\s+/g, '').replace(/^CustomEvent<\s*null\s*>$/, 'CustomEvent'))}</span>`
        + '<span class="port read"></span></div>').join('')
    + '</div>';

/** The name a plugin's id, `file#name`, ends in. */
const nameIn = (id: string): string => id.slice(id.lastIndexOf('#') + 1);

/**
 * What a plugin's `connect` does: the tags it defines and the plugins it connects, as text; and each event it listens
 * for, joined on the left by the elements' events of that name and on the right by the systems its handler runs.
 */
const connectHtml = (plugin: PluginSummary, connect: ConnectSummary, plugins: ReadonlyMap<string, PluginSummary>): string =>
    `<div class="connect"><div class="tag"${noteOf(plugin.file, connect.line, '', connect.source)}>connect</div>`
    + (connect.defines.length === 0 ? '' : `<div class="also">defines ${connect.definitions.map(definition =>
        `<span class="definitions" data-tags="${escape(definition.tags.join(' '))}"${noteOf(definition.file, definition.line, definition.doc, definition.source)}>${escape(definition.name)}</span> `).join('')}${connect.defines.map(tag => `<span class="defined" data-tag="${escape(tag)}">${escape(`<${tag}>`)}</span>`).join(' ')}</div>`)
    + (connect.connects.length === 0 ? '' : `<div class="also">connects ${connect.connects.map(id => {
        const connected = plugins.get(id);
        return `<span class="connected" data-plugin="${escape(id)}"${connected === undefined ? '' : noteOf(connected.file, connected.line, connected.doc, connected.source)}>${escape(nameIn(id))}</span>`;
    }).join(', ')}</div>`)
    + connect.listeners.map(listener =>
        `<div class="listener" data-event="${escape(listener.event)}" data-runs="${escape(listener.runs.map(run => run.system).join(' '))}"${noteOf(plugin.file, listener.line, '', listener.source)}>`
        + '<span class="port write"></span>'
        + `<span class="name">${escape(listener.event)}</span>`
        + (listener.runs.length === 0 ? '' : ` → ${listener.runs.map(run => `<span class="runs">${escape(run.name)}</span>${run.input === '' ? '' : `<span class="input">(${escape(run.input)})</span>`}`).join(', ')}`)
        + '<span class="port read"></span></div>').join('')
    + '</div>';

/** A plugin, the systems it adds, each in its own border, and what its `connect` does. */
const pluginHtml = (plugin: PluginSummary, module: string, plugins: ReadonlyMap<string, PluginSummary>): string =>
    `<div class="plugin" data-plugin="${escape(`${plugin.file}#${plugin.name}`)}"><div class="tag"${noteOf(plugin.file, plugin.line, plugin.doc, plugin.source)}>${escape(plugin.name)}</div>`
    + `${plugin.systems.map(system => systemHtml(system, module)).join('')}${plugin.connect === undefined ? '' : connectHtml(plugin, plugin.connect, plugins)}</div>`;

/** Whether a module shows anything of its own. */
const hasInterface = (folder: Folder): boolean =>
    folder.declarations.length > 0 || folder.systems.length > 0 || folder.elements.length > 0 || folder.plugins.length > 0;

const interfaceHtml = (folder: Folder, { systems, plugins }: Context): string => {
    if (!hasInterface(folder)) return '';
    const columns = columnsOf(folder.declarations, systems);
    /** A plugin's column: its leftmost system's. */
    const pluginColumn = (plugin: PluginSummary): number => plugin.systems.length === 0 ? 0 : Math.min(...plugin.systems.map(system => systemColumn(system, columns)));
    const count = Math.max(0, ...columns.values(), ...folder.systems.map(system => systemColumn(system, columns)), ...folder.plugins.map(pluginColumn)) + 1;
    const cells: string[] = [];
    for (let column = 0; column < count; column++) {
        const here = folder.declarations.filter(each => columns.get(keyOf(each)) === column);
        const data = partHtml('components', here.filter(each => each.kind === 'component').map(each => declarationHtml(each, folder.path)))
            + partHtml('resources', here.filter(each => each.kind === 'resource').map(each => declarationHtml(each, folder.path)))
            + (column === 0 ? folder.elements.map(element => elementHtml(element, folder.path)).join('') : '');
        const work = folder.systems.filter(system => systemColumn(system, columns) === column).map(system => systemHtml(system, folder.path)).join('')
            + folder.plugins.filter(plugin => pluginColumn(plugin) === column).map(plugin => pluginHtml(plugin, folder.path, plugins)).join('');
        cells.push(`<div class="column" style="grid-column: ${column + 1}; grid-row: 1">${data}</div>`);
        cells.push(`<div class="column" style="grid-column: ${column + 1}; grid-row: 2">${work}</div>`);
    }
    return `<div class="interface">${cells.join('')}</div>`;
};

/** Folders left to right in their order, a feature's layers stacked top to bottom first. */
const foldersHtml = (folders: readonly Folder[], context: Context): string => {
    if (folders.length === 0) return '';
    const layers = folders.filter(folder => folder.layer).map(folder => folderHtml(folder, context)).join('');
    const rest = folders.filter(folder => !folder.layer).map(folder => folderHtml(folder, context)).join('');
    return `<div class="folders">${layers === '' ? '' : `<div class="layers">${layers}</div>`}${rest}</div>`;
};

/** A group is open, showing what it holds; a module exporting components, resources or systems is open, showing them, its own modules folded away. */
const folderHtml = (folder: Folder, context: Context): string => {
    if (!folder.module) return `<details class="group" open><summary>${escape(folder.name)}</summary>${foldersHtml(folder.folders, context)}</details>`;
    const inner = folder.folders.length === 0 ? ''
        : `<details class="modules"><summary>${folder.folders.length} inside</summary>${foldersHtml(folder.folders, context)}</details>`;
    const shown = hasInterface(folder);
    return `<details class="module"${shown ? ' open' : ''} data-path="${escape(folder.path)}"><summary>${escape(folder.name)}</summary>`
        + `${interfaceHtml(folder, context)}${inner}</details>`;
};

/** Every system of a folder and those in it. */
/** Every plugin of a folder and those in it. */
const pluginsIn = (folder: Folder): PluginSummary[] => [...folder.plugins, ...folder.folders.flatMap(pluginsIn)];

const systemsIn = (folder: Folder): SystemSummary[] => [...folder.systems, ...folder.plugins.flatMap(plugin => plugin.systems), ...folder.folders.flatMap(systemsIn)];

/**
 * A map as one HTML page that needs nothing else: open it from disk. Given the source folder's absolute path, a note's
 * file links to its line in VS Code.
 */
export const htmlOf = (map: ArchitectureMap, source?: string): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escape(map.name)} architecture</title>
<style>${style}</style>
</head>
<body${source === undefined ? '' : ` data-source="${escape(source)}"`}>
<h1>${escape(map.name)}</h1>
${foldersHtml(map.root.folders, { systems: systemsIn(map.root), plugins: new Map(pluginsIn(map.root).map(plugin => [`${plugin.file}#${plugin.name}`, plugin])) })}
<script type="application/json" id="architecture-map">${JSON.stringify(map).replace(/</g, '\\u003c')}</script>
<script>${linksScript}</script>
<script>${noteScript}</script>
</body>
</html>
`;
