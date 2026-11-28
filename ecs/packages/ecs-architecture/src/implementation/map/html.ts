// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ArchitectureMap, Declaration, Folder, SystemSummary } from '../../map.js';

const escape = (text: string): string =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const style = `
body { font: 13px/1.4 system-ui, sans-serif; margin: 16px; color: #222; background: #fafafa; }
h1 { font-size: 18px; margin: 0 0 12px; }
details { border: 1px solid #bbb; border-radius: 6px; margin: 4px; padding: 2px 8px 6px; background: #fff; }
details > summary { cursor: pointer; font-weight: 600; padding: 2px 0; }
.folders { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 4px; }
.group { border-style: dashed; background: transparent; }
.module { border: 2px solid #3b6fd8; background: #f3f7ff; }
.module > summary { color: #1f4fb3; }
.interface { display: grid; grid-auto-flow: column; column-gap: 48px; row-gap: 24px; justify-content: start; align-items: start; margin: 6px 12px; font: 12px/1.5 ui-monospace, monospace; }
.column { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.part { border: 1px solid #c9d6f2; border-radius: 4px; padding: 2px 8px 4px; background: #fff; }
.declaration { position: relative; }
.port { position: absolute; top: 50%; width: 7px; height: 7px; margin-top: -5px; border: 1.5px solid currentColor; border-radius: 50%; background: #fff; }
.port.write { left: -13px; }
.port.read { right: -13px; }
.part.components { color: #3b6fd8; }
.part.resources { color: #2e9e6a; }
.part .declaration > span:not(.port) { color: #222; }
.part .declaration > .type { color: #7a3e9d; }
.part.components { border-color: #3b6fd8; }
.part.resources { border-color: #2e9e6a; }
.system { max-width: 26em; position: relative; border: 1px solid #d08a2c; border-radius: 4px; padding: 2px 8px; background: #fff; color: #d08a2c; }
.system > span:not(.port) { color: #222; }
.system .port.read { left: -6px; right: auto; }
.system .port.write { right: -6px; left: auto; }
svg.links { position: absolute; top: 0; left: 0; pointer-events: none; overflow: visible; }
svg.links path { fill: none; stroke-width: 1.25; opacity: 0.75; }
svg.links .read, svg.links .write { stroke: #222; }
svg.links .add { stroke: #1f9d3a; }
svg.links .remove { stroke: #c62828; }
.declaration .name { font-weight: 600; }
.declaration .type { color: #7a3e9d; }
.modules { border-style: dotted; }
.system .name { font-weight: 600; }
.system .input, .system .match { color: #666 !important; }
.system .not { color: #b03030; }
`;

/** A component or resource, systems writing it joining it on the left and those reading it on the right. */
const declarationHtml = (declaration: Declaration): string =>
    `<div class="declaration" data-key="${escape(`${declaration.file}#${declaration.name}`)}" title="${escape(declaration.file)}">`
    + '<span class="port write" title="written here"></span>'
    + `<span class="name">${escape(declaration.name)}</span> : <span class="type">${escape(declaration.type)}</span>`
    + '<span class="port read" title="read here"></span></div>';

const matchHtml = (query: NonNullable<SystemSummary['query']>): string =>
    [...query.with.map(escape), ...query.not.map(key => `<span class="not">!${escape(key)}</span>`), ...(query.where ? ['where …'] : [])].join(', ');

/** The `data-` attributes listing what a system reads, writes, adds and removes, for its links. */
const accessAttributes = (system: SystemSummary): string =>
    system.access === undefined ? ''
        : (['read', 'write', 'add', 'remove'] as const).map(kind => ` data-${kind}="${escape(system.access?.[kind].join(' ') ?? '')}"`).join('');

/** A system, what it reads joining it on the left and what it writes, adds and removes leaving on the right. */
const systemHtml = (system: SystemSummary): string =>
    `<div class="system"${accessAttributes(system)} title="${escape(system.file)}"><span class="port read"></span><span class="name">${escape(system.name)}</span>`
    + (system.input === undefined ? '' : `<span class="input">(${escape(system.input)})</span>`)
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
const interfaceHtml = (folder: Folder, systems: readonly SystemSummary[]): string => {
    if (folder.declarations.length === 0 && folder.systems.length === 0) return '';
    const columns = columnsOf(folder.declarations, systems);
    const count = Math.max(0, ...columns.values(), ...folder.systems.map(system => systemColumn(system, columns))) + 1;
    const cells: string[] = [];
    for (let column = 0; column < count; column++) {
        const here = folder.declarations.filter(each => columns.get(keyOf(each)) === column);
        const data = partHtml('components', here.filter(each => each.kind === 'component').map(declarationHtml))
            + partHtml('resources', here.filter(each => each.kind === 'resource').map(declarationHtml));
        const work = folder.systems.filter(system => systemColumn(system, columns) === column).map(systemHtml).join('');
        cells.push(`<div class="column" style="grid-column: ${column + 1}; grid-row: 1">${data}</div>`);
        cells.push(`<div class="column" style="grid-column: ${column + 1}; grid-row: 2">${work}</div>`);
    }
    return `<div class="interface">${cells.join('')}</div>`;
};

const foldersHtml = (folders: readonly Folder[], systems: readonly SystemSummary[]): string =>
    folders.length === 0 ? '' : `<div class="folders">${folders.map(folder => folderHtml(folder, systems)).join('')}</div>`;

/** A group is open, showing what it holds; a module exporting components, resources or systems is open, showing them, its own modules folded away. */
const folderHtml = (folder: Folder, systems: readonly SystemSummary[]): string => {
    if (!folder.module) return `<details class="group" open><summary>${escape(folder.name)}</summary>${foldersHtml(folder.folders, systems)}</details>`;
    const inner = folder.folders.length === 0 ? ''
        : `<details class="modules"><summary>${folder.folders.length} inside</summary>${foldersHtml(folder.folders, systems)}</details>`;
    const shown = folder.declarations.length > 0 || folder.systems.length > 0;
    return `<details class="module"${shown ? ' open' : ''} data-path="${escape(folder.path)}"><summary>${escape(folder.name)}</summary>`
        + `${interfaceHtml(folder, systems)}${inner}</details>`;
};

/** Every system of a folder and those in it. */
const systemsIn = (folder: Folder): SystemSummary[] => [...folder.systems, ...folder.folders.flatMap(systemsIn)];

/**
 * Draws each system's links: from the read port of what it reads to its own, and from its write port to the write
 * port of what it writes (black), adds (green) or removes (red). An end folded away joins the nearest box showing.
 */
const linksScript = `
const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
svg.classList.add('links');
document.body.append(svg);
const shown = element => {
    let target = element;
    for (let folder = element.parentElement?.closest('details'); folder; folder = folder.parentElement?.closest('details')) {
        if (!folder.open) target = folder.querySelector(':scope > summary') ?? folder;
    }
    return target;
};
const pointOf = (element, side) => {
    const box = shown(element).getBoundingClientRect();
    return { x: (side === 'left' ? box.left : box.right) + scrollX, y: box.top + box.height / 2 + scrollY };
};
const draw = () => {
    svg.replaceChildren();
    svg.setAttribute('width', document.documentElement.scrollWidth);
    svg.setAttribute('height', document.documentElement.scrollHeight);
    for (const system of document.querySelectorAll('.system[data-read]')) {
        for (const kind of ['read', 'write', 'add', 'remove']) {
            for (const key of (system.dataset[kind] ?? '').split(' ').filter(Boolean)) {
                const row = document.querySelector('.declaration[data-key="' + CSS.escape(key) + '"]');
                if (row === null) continue;
                const from = kind === 'read' ? pointOf(row.querySelector('.port.read'), 'right') : pointOf(system.querySelector('.port.write'), 'right');
                const to = kind === 'read' ? pointOf(system.querySelector('.port.read'), 'left') : pointOf(row.querySelector('.port.write'), 'left');
                const bend = Math.min(60, 16 + Math.abs(to.x - from.x) / 3);
                const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                path.setAttribute('d', 'M' + from.x + ' ' + from.y + ' C' + (from.x + bend) + ' ' + from.y + ' ' + (to.x - bend) + ' ' + to.y + ' ' + to.x + ' ' + to.y);
                path.classList.add(kind);
                svg.append(path);
            }
        }
    }
};
document.addEventListener('toggle', draw, true);
addEventListener('resize', draw);
draw();
`;

/** A map as one HTML page that needs nothing else: open it from disk. */
export const htmlOf = (map: ArchitectureMap): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escape(map.name)} architecture</title>
<style>${style}</style>
</head>
<body>
<h1>${escape(map.name)}</h1>
${foldersHtml(map.root.folders, systemsIn(map.root))}
<script type="application/json" id="architecture-map">${JSON.stringify(map).replace(/</g, '\\u003c')}</script>
<script>${linksScript}</script>
</body>
</html>
`;
