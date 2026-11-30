// © 2026 Adobe. MIT License. See /LICENSE for details.
/**
 * `<map-tip>`: a short note beside the name the pointer rests on: `text`, and under it `code`, shown beside `anchor`, to its
 * right, or to its left where the window ends; hidden while both are empty or it has no anchor, and once the window
 * scrolls, until it's given an anchor again.
 */
export class MapTip extends HTMLElement {
    #text = "";
    #code = "";
    #textPart: HTMLElement | null = null;
    #codePart: HTMLElement | null = null;
    #anchor: DOMRect | null = null;
    readonly #scrolled = (): void => {
        this.hidden = true;
    };

    connectedCallback(): void {
        addEventListener("scroll", this.#scrolled);
        this.#place();
    }

    disconnectedCallback(): void {
        removeEventListener("scroll", this.#scrolled);
    }

    get text(): string {
        return this.#text;
    }

    set text(value: string) {
        this.#text = value;
        this.#show();
    }

    get code(): string {
        return this.#code;
    }

    set code(value: string) {
        this.#code = value;
        this.#show();
    }

    #show(): void {
        if (this.#textPart === null || this.#codePart === null) {
            this.#textPart = document.createElement("div");
            this.#codePart = document.createElement("code");
            this.replaceChildren(this.#textPart, this.#codePart);
        }
        this.#textPart.textContent = this.#text;
        this.#textPart.hidden = this.#text === "";
        this.#codePart.textContent = this.#code;
        this.#codePart.hidden = this.#code === "";
        this.#place();
    }

    get anchor(): DOMRect | null {
        return this.#anchor;
    }

    set anchor(value: DOMRect | null) {
        this.#anchor = value;
        this.#place();
    }

    #place(): void {
        const anchor = this.#anchor;
        this.hidden = anchor === null || (this.#text === "" && this.#code === "");
        if (anchor === null || this.hidden) return;
        placeBeside(this, anchor);
    }
}

const gap = 12;

/** Places a fixed element beside `anchor`: to its right, or to its left where the window ends, and within the window's height. */
const placeBeside = (element: HTMLElement, anchor: DOMRect): void => {
    const width = element.offsetWidth, height = element.offsetHeight;
    element.style.left = `${anchor.right + gap + width <= innerWidth ? anchor.right + gap : Math.max(gap, anchor.left - gap - width)}px`;
    element.style.top = `${Math.max(gap, Math.min(anchor.top, innerHeight - height - gap))}px`;
};

declare global {
    interface HTMLElementTagNameMap {
        "map-tip": MapTip;
    }
}
