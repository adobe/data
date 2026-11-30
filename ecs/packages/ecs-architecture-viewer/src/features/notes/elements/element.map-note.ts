// © 2026 Adobe. MIT License. See /LICENSE for details.
import { tokensOf } from "./element.map-note/function.tokens-of.js";

/**
 * `<map-note>`: what's pinned, in full: its `note`, the file and line it's declared at, linked to `href` where there is
 * one, opened in the whole window, its doc comment, what a system's query matches, and its code, highlighted as TypeScript;
 * then each form a system compiles to under its heading: its code, JavaScript highlighted, and, for a form it would
 * compile to if declared so or one the world makes when it registers it, why. Its stylesheet docks it in the window's
 * bottom right corner; it's hidden while `note` is null. Its close button dispatches `note-close`; clicks inside it stay
 * inside.
 */
export class MapNote extends HTMLElement {
    #note: Note | null = null;
    #listening = false;

    connectedCallback(): void {
        this.#listen();
        this.hidden = this.#note === null;
    }

    get note(): Note | null {
        return this.#note;
    }

    set note(value: Note | null) {
        this.#note = value;
        this.#listen();
        if (value === null) this.replaceChildren();
        else this.replaceChildren(closeButton(), ...partsOf(value));
        this.hidden = value === null;
    }

    #listen(): void {
        if (this.#listening) return;
        this.#listening = true;
        this.addEventListener("click", event => event.stopPropagation());
    }
}

/** The button closing a note, dispatching `note-close`. */
const closeButton = (): HTMLButtonElement => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "close";
    button.setAttribute("aria-label", "Close");
    button.textContent = "×";
    button.addEventListener("click", () => button.dispatchEvent(new CustomEvent("note-close", { bubbles: true })));
    return button;
};

/** A note's file line, doc comment, query and highlighted code. */
const partsOf = (note: Note): Element[] => {
    const file = document.createElement("div");
    file.className = "file";
    const where = `${note.file}:${note.line}`;
    if (note.href === null) file.textContent = where;
    else {
        const link = file.appendChild(document.createElement("a"));
        link.href = note.href;
        // The whole window follows it, as a framed map's page can't show another site, and Back returns to the map.
        link.target = "_top";
        link.textContent = where;
    }
    const doc = document.createElement("div");
    doc.className = "doc";
    doc.textContent = note.doc;
    const code = highlighted(note.code);
    const matches = document.createElement("div");
    matches.className = "matches";
    matches.textContent = note.matches;
    return [file, ...note.doc === "" ? [] : [doc], ...note.matches === "" ? [] : [matches], code, ...note.compiled.flatMap(compiledParts)];
};

/** Code highlighted as TypeScript. */
const highlighted = (text: string): HTMLPreElement => {
    const code = document.createElement("pre");
    for (const { kind, text: token } of tokensOf(text)) {
        if (kind === null) code.append(token);
        else {
            const span = code.appendChild(document.createElement("span"));
            span.className = kind;
            span.textContent = token;
        }
    }
    return code;
};

/** A compiled form's heading, why where it says, and its code. */
const compiledParts = (form: NoteForm): Element[] => {
    const heading = document.createElement("div");
    heading.className = "compiled";
    heading.textContent = form.heading;
    const reason = document.createElement("div");
    reason.className = "reason";
    reason.textContent = form.reason;
    const code = form.highlight ? highlighted(form.code) : document.createElement("pre");
    if (!form.highlight) code.textContent = form.code;
    return [heading, ...form.reason === "" ? [] : [reason], ...form.code === "" ? [] : [code]];
};

/** A form a system compiles to: its heading, why it's there where it isn't compiled, its code, and whether it's highlighted as JavaScript. */
type NoteForm = { readonly heading: string; readonly reason: string; readonly code: string; readonly highlight: boolean };

/** What a note shows: `matches` a system's query, `matches: todo, label`, else empty; `compiled`, a system's compiled forms. */
type Note = {
    readonly file: string; readonly line: number; readonly href: string | null; readonly doc: string; readonly matches: string; readonly code: string;
    readonly compiled: readonly NoteForm[];
};

declare global {
    interface HTMLElementTagNameMap {
        "map-note": MapNote;
    }

    interface HTMLElementEventMap {
        "note-close": CustomEvent<null>;
    }
}
