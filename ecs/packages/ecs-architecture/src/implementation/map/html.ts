// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ArchitectureMap, Declaration, Folder } from '../../map.js';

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
.empty { color: #999; font-style: italic; }
.modules { border-style: dotted; }
`;

const declarationHtml = (declaration: Declaration): string =>
    `<div class="declaration" title="${escape(declaration.file)}"><span class="kind">${declaration.kind === 'component' ? 'C' : 'R'}</span>`
    + `<span class="name">${escape(declaration.name)}</span> : <span class="type">${escape(declaration.type)}</span></div>`;

const foldersHtml = (folders: readonly Folder[]): string =>
    folders.length === 0 ? '' : `<div class="folders">${folders.map(folderHtml).join('')}</div>`;

/** A group is open, showing what it holds; a module shows its interface, its own modules folded away. */
const folderHtml = (folder: Folder): string => {
    if (!folder.module) return `<details class="group" open><summary>${escape(folder.name)}</summary>${foldersHtml(folder.folders)}</details>`;
    const declarations = folder.declarations.length === 0
        ? '<div class="empty">no components or resources</div>'
        : folder.declarations.map(declarationHtml).join('');
    const inner = folder.folders.length === 0 ? ''
        : `<details class="modules"><summary>${folder.folders.length} inside</summary>${foldersHtml(folder.folders)}</details>`;
    return `<details class="module" open data-path="${escape(folder.path)}"><summary>${escape(folder.name)}</summary>`
        + `<div class="interface">${declarations}</div>${inner}</details>`;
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
