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
.interface { margin: 4px 0; font: 12px/1.5 ui-monospace, monospace; }
.declaration .kind { color: #888; margin-right: 6px; }
.declaration .name { font-weight: 600; }
.declaration .type { color: #7a3e9d; }
.modules { border-style: dotted; }
.systems { margin: 6px 0 4px; padding-top: 4px; border-top: 1px solid #c9d6f2; font: 12px/1.5 ui-monospace, monospace; }
.system .runs { display: inline-block; min-width: 5.5em; margin-right: 6px; padding: 0 4px; border-radius: 3px; background: #e4e4e4; color: #444; font-size: 11px; text-align: center; }
.system .runs.kernel, .system .runs.gpu-kernel { background: #ffe1b3; color: #7a4a00; }
.system .runs.render { background: #d7f0d7; color: #1d5e1d; }
.system .runs.entered, .system .runs.exited, .system .runs.changes { background: #e8dcf7; color: #4f2a85; }
.system .runs.group { background: #d9e6f7; color: #24497a; }
.system .name { font-weight: 600; }
.system .input, .system .match { color: #666; }
.system .not { color: #b03030; }
`;

const declarationHtml = (declaration: Declaration): string =>
    `<div class="declaration" title="${escape(declaration.file)}"><span class="kind">${declaration.kind === 'component' ? 'C' : 'R'}</span>`
    + `<span class="name">${escape(declaration.name)}</span> : <span class="type">${escape(declaration.type)}</span></div>`;

const matchHtml = (query: NonNullable<SystemSummary['query']>): string =>
    [...query.with.map(escape), ...query.not.map(key => `<span class="not">!${escape(key)}</span>`), ...(query.where ? ['where …'] : [])].join(', ');

const systemHtml = (system: SystemSummary): string =>
    `<div class="system" title="${escape(system.file)}"><span class="runs ${system.runs.replace(' ', '-')}">${system.runs}</span>`
    + `<span class="name">${escape(system.name)}</span>`
    + (system.input === undefined ? '' : `<span class="input">(${escape(system.input)})</span>`)
    + (system.query === undefined ? '' : ` <span class="match">[${matchHtml(system.query)}]</span>`)
    + (system.systems === undefined ? '' : ` <span class="match">→ ${system.systems.map(escape).join(', ')}</span>`)
    + '</div>';

const foldersHtml = (folders: readonly Folder[]): string =>
    folders.length === 0 ? '' : `<div class="folders">${folders.map(folderHtml).join('')}</div>`;

/** A group is open, showing what it holds; a module exporting components, resources or systems is open, showing them, its own modules folded away. */
const folderHtml = (folder: Folder): string => {
    if (!folder.module) return `<details class="group" open><summary>${escape(folder.name)}</summary>${foldersHtml(folder.folders)}</details>`;
    const declarations = folder.declarations.length === 0 ? '' : `<div class="interface">${folder.declarations.map(declarationHtml).join('')}</div>`;
    const inner = folder.folders.length === 0 ? ''
        : `<details class="modules"><summary>${folder.folders.length} inside</summary>${foldersHtml(folder.folders)}</details>`;
    const systems = folder.systems.length === 0 ? '' : `<div class="systems">${folder.systems.map(systemHtml).join('')}</div>`;
    const shown = folder.declarations.length > 0 || folder.systems.length > 0;
    return `<details class="module"${shown ? ' open' : ''} data-path="${escape(folder.path)}"><summary>${escape(folder.name)}</summary>`
        + `${declarations}${systems}${inner}</details>`;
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
