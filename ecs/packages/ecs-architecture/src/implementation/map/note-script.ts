// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * The page's script showing, beside whatever is hovered that has a note, its file, doc comment and code: a system's
 * source, a component's or resource's record of traits, an element's class or property. The panel sits to the right of
 * what's hovered, or to its left where the window ends, and never takes the pointer.
 */
export const noteScript = `
const note = document.createElement('div');
note.className = 'note';
document.body.append(note);
let noted = null;
const show = element => {
    if (element === noted) return;
    noted = element;
    if (element === null) { note.style.display = 'none'; return; }
    const file = document.createElement('div'), doc = document.createElement('div'), code = document.createElement('pre');
    file.className = 'file';
    doc.className = 'doc';
    file.textContent = element.dataset.file;
    doc.textContent = element.dataset.doc;
    code.textContent = element.dataset.code;
    note.replaceChildren(file, ...(element.dataset.doc ? [doc] : []), code);
    note.style.display = 'block';
    const box = element.getBoundingClientRect(), width = note.offsetWidth, height = note.offsetHeight, gap = 12;
    const left = box.right + gap + width <= innerWidth ? box.right + gap : Math.max(gap, box.left - gap - width);
    note.style.left = left + 'px';
    note.style.top = Math.max(gap, Math.min(box.top, innerHeight - height - gap)) + 'px';
};
document.addEventListener('mousemove', event => show(event.target.closest?.('[data-code]') ?? null));
document.addEventListener('mouseleave', () => show(null));
addEventListener('scroll', () => show(null));
`;
