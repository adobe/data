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
.interface { display: flex; gap: 8px; align-items: flex-start; margin: 4px 0; font: 12px/1.5 ui-monospace, monospace; }
.data { min-width: 12em; }
.data, .work { display: flex; flex-direction: column; gap: 6px; }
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
.system { border: 1px solid #d08a2c; border-radius: 4px; padding: 2px 8px; background: #fff; }
.declaration .name { font-weight: 600; }
.declaration .type { color: #7a3e9d; }
.modules { border-style: dotted; }
.system .name { font-weight: 600; }
.system .input, .system .match { color: #666; }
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

const systemHtml = (system: SystemSummary): string =>
    `<div class="system" title="${escape(system.file)}"><span class="name">${escape(system.name)}</span>`
    + (system.input === undefined ? '' : `<span class="input">(${escape(system.input)})</span>`)
    + (system.query === undefined ? '' : ` <span class="match">[${matchHtml(system.query)}]</span>`)
    + (system.systems === undefined ? '' : ` <span class="match">→ ${system.systems.map(escape).join(', ')}</span>`)
    + '</div>';

/** A part of a module's interface, its kind by its border's color, or nothing when it holds nothing. */
const partHtml = (kind: string, lines: readonly string[]): string =>
    lines.length === 0 ? '' : `<div class="part ${kind}">${lines.join('')}</div>`;

/** A module's interface: its data on the left, components over resources, and on the right the systems changing it, each in its own border. */
const interfaceHtml = (folder: Folder): string => {
    const data = partHtml('components', folder.declarations.filter(each => each.kind === 'component').map(declarationHtml))
        + partHtml('resources', folder.declarations.filter(each => each.kind === 'resource').map(declarationHtml));
    const work = folder.systems.map(systemHtml).join('');
    if (data === '' && work === '') return '';
    return `<div class="interface"><div class="data">${data}</div>${work === '' ? '' : `<div class="work">${work}</div>`}</div>`;
};

const foldersHtml = (folders: readonly Folder[]): string =>
    folders.length === 0 ? '' : `<div class="folders">${folders.map(folderHtml).join('')}</div>`;

/** A group is open, showing what it holds; a module exporting components, resources or systems is open, showing them, its own modules folded away. */
const folderHtml = (folder: Folder): string => {
    if (!folder.module) return `<details class="group" open><summary>${escape(folder.name)}</summary>${foldersHtml(folder.folders)}</details>`;
    const inner = folder.folders.length === 0 ? ''
        : `<details class="modules"><summary>${folder.folders.length} inside</summary>${foldersHtml(folder.folders)}</details>`;
    const shown = folder.declarations.length > 0 || folder.systems.length > 0;
    return `<details class="module"${shown ? ' open' : ''} data-path="${escape(folder.path)}"><summary>${escape(folder.name)}</summary>`
        + `${interfaceHtml(folder)}${inner}</details>`;
};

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
${foldersHtml(map.root.folders)}
<script type="application/json" id="architecture-map">${JSON.stringify(map).replace(/</g, '\\u003c')}</script>
</body>
</html>
`;
