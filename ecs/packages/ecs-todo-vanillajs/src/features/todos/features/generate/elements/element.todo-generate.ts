// © 2026 Adobe. MIT License. See /LICENSE for details.
/** `<todo-generate>`: buttons that ask for generated todos, each dispatching `todo-generate` with its count. */
export class TodoGenerate extends HTMLElement {
    constructor() {
        super();
        const root = this.shadowRoot ?? attach(this);
        root.addEventListener("click", event => {
            const count = event.target instanceof HTMLButtonElement ? Number(event.target.dataset.count) : NaN;
            if (Number.isInteger(count)) this.dispatchEvent(new CustomEvent("todo-generate", { detail: { count }, bubbles: true, composed: true }));
        });
    }
}

const attach = (host: HTMLElement): ShadowRoot => {
    const root = host.attachShadow({ mode: "open" });
    root.append(template.content.cloneNode(true));
    return root;
};

const counts = [10, 1000];

const template = document.createElement("template");
template.innerHTML = `
<style>
    :host { display: flex; gap: 6px; }
    button { font: inherit; font-size: 12px; padding: 4px 10px; border: 1px solid var(--todo-line, #e5e7eb); border-radius: 4px;
        background: var(--todo-surface, #fff); color: inherit; cursor: pointer; }
    button:hover { border-color: var(--todo-accent, #2563eb); }
</style>
${counts.map(count => `<button data-count="${count}">Add ${count.toLocaleString("en-US")}</button>`).join("")}`;

type TodoGenerateEvents = {
    readonly "todo-generate": CustomEvent<{ readonly count: number }>;
};


declare global {
    interface HTMLElementTagNameMap {
        "todo-generate": TodoGenerate;
    }
    interface HTMLElementEventMap extends TodoGenerateEvents {}
}
