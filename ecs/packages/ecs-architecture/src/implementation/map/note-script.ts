// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * The page's script showing notes: hovering what has one shows its doc comment beside it; clicking it shows it in
 * full, its file, linked to its line in VS Code, doc comment and code highlighted as TypeScript, until a click elsewhere or Escape. A system's source
 * shows in the window's bottom right corner; a component's or resource's record of traits, or an element's class or
 * property, beside it, to its right, or to its left where the window ends.
 */
export const noteScript = `{
const keywords = new Set(('abstract as async await break case catch class const continue declare default delete do else enum export extends false '
    + 'finally for from function get if implements import in instanceof interface keyof let module new null of private protected public readonly '
    + 'return satisfies set static super switch this throw true try type typeof undefined unique var void while yield').split(' '));
const token = /(\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)|("(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*'|\`(?:[^\`\\\\]|\\\\.)*\`)|(\\b\\d[\\d_]*(?:\\.\\d+)?(?:e[+-]?\\d+)?n?\\b|\\b0x[\\da-f_]+\\b)|([A-Za-z_$][\\w$]*)(\\s*:(?!:))?/gi;
/** Code as TypeScript, each token wrapped in a span of its kind. */
const highlight = (code, into) => {
    let at = 0;
    const text = value => { if (value) into.append(value); };
    const span = (kind, value) => { const part = document.createElement('span'); part.className = kind; part.textContent = value; into.append(part); };
    for (const found of code.matchAll(token)) {
        text(code.slice(at, found.index));
        const [whole, comment, string, number, word, colon] = found;
        if (comment) span('comment', comment);
        else if (string) span('string', string);
        else if (number) span('number', number);
        else if (keywords.has(word)) { span('keyword', word); text(colon); }
        else if (colon) { span('key', word); text(colon); }
        else span(/^[A-Z]/.test(word) ? 'type' : 'name', word);
        at = found.index + whole.length;
    }
    text(code.slice(at));
};

/** A panel of the page, placed beside an element: to its right, or to its left where the window ends. */
const panel = kind => {
    const element = document.createElement('div');
    element.className = kind;
    document.body.append(element);
    return element;
};
const place = (panel, element, corner) => {
    panel.style.display = 'block';
    const width = panel.offsetWidth, height = panel.offsetHeight, gap = 12;
    if (corner) {
        panel.style.left = (innerWidth - width - gap) + 'px';
        panel.style.top = (innerHeight - height - gap) + 'px';
        return;
    }
    const box = element.getBoundingClientRect();
    panel.style.left = (box.right + gap + width <= innerWidth ? box.right + gap : Math.max(gap, box.left - gap - width)) + 'px';
    panel.style.top = Math.max(gap, Math.min(box.top, innerHeight - height - gap)) + 'px';
};

/** The doc comment of what's hovered, beside it. */
const tip = panel('tip');
let tipped = null;
const showTip = element => {
    if (element === tipped) return;
    tipped = element;
    if (element === null || !element.dataset.doc || element === noted) { tip.style.display = 'none'; return; }
    tip.textContent = element.dataset.doc;
    place(tip, element, false);
};

/** What's clicked in full: its file, doc comment and code; a system's in the bottom right corner. */
const note = panel('note');
let noted = null;
const showNote = element => {
    noted = element;
    if (element === null) { note.style.display = 'none'; return; }
    const file = document.createElement('div'), doc = document.createElement('div'), code = document.createElement('pre');
    file.className = 'file';
    doc.className = 'doc';
    const source = document.body.dataset.source;
    const where = element.dataset.file + ':' + element.dataset.line;
    if (source === undefined) file.textContent = where;
    else {
        const link = document.createElement('a');
        const path = source.split(String.fromCharCode(92)).join('/');
        link.href = 'vscode://file' + encodeURI((path.startsWith('/') ? '' : '/') + path + '/' + element.dataset.file) + ':' + element.dataset.line;
        link.textContent = where;
        file.append(link);
    }
    doc.textContent = element.dataset.doc;
    highlight(element.dataset.code ?? '', code);
    note.replaceChildren(file, ...(element.dataset.doc ? [doc] : []), code);
    place(note, element, element.classList.contains('system'));
    showTip(null);
};

document.addEventListener('mousemove', event => showTip(event.target.closest?.('[data-code]') ?? null));
document.addEventListener('mouseleave', () => showTip(null));
document.addEventListener('click', event => {
    if (event.target.closest?.('.note')) return;
    const element = event.target.closest?.('[data-code]') ?? null;
    showNote(element === noted ? null : element);
});
document.addEventListener('keydown', event => { if (event.key === 'Escape') showNote(null); });
addEventListener('scroll', () => { showTip(null); showNote(null); });
}`;
