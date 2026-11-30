// © 2026 Adobe. MIT License. See /LICENSE for details.
/**
 * `<map-row>`: a line of a box, its `parts` side by side, each in the style it names, with its `title` as its tooltip; a part marked `place` is a place
 * of its own. A part naming a place, a place of its own or a place's first, is its `label`. `left` and `right` are its ports, where links join it: `open`, `closed`, drawn faint, or `none`. Its
 * `variant` styles it: a `heading`, a `declaration`, an `event`, a `system`, a `listener`, or `text`. Every row but
 * `text` is a place.
 */
export class MapRow extends HTMLElement {
    #parts: readonly MapRowPart[] = [];
    #left: MapPort = "none";
    #right: MapPort = "none";
    #variant: MapRowVariant = "text";
    #spans: HTMLElement[] = [];
    #ports: { readonly left: HTMLElement; readonly right: HTMLElement } | null = null;

    get parts(): readonly MapRowPart[] {
        return this.#parts;
    }

    set parts(value: readonly MapRowPart[]) {
        this.#parts = value;
        const ports = this.#built();
        this.#spans = value.map((part, index) => {
            const span = document.createElement("span");
            span.textContent = part.text;
            if (part.style !== undefined) span.className = part.style;
            if (part.title !== undefined) span.title = part.title;
            if (part.place === true) span.setAttribute("place", "");
            if (part.place === true || index === 0) span.setAttribute("label", "");
            return span;
        });
        this.replaceChildren(ports.left, ...this.#spans, ports.right);
    }

    get left(): MapPort {
        return this.#left;
    }

    set left(value: MapPort) {
        this.#left = value;
        this.#built().left.className = `port left ${value}`;
    }

    get right(): MapPort {
        return this.#right;
    }

    set right(value: MapPort) {
        this.#right = value;
        this.#built().right.className = `port right ${value}`;
    }

    get variant(): MapRowVariant {
        return this.#variant;
    }

    set variant(value: MapRowVariant) {
        this.#variant = value;
        this.className = value;
        this.toggleAttribute("place", value !== "text");
    }

    /** The port on a side. */
    portAt(side: "left" | "right"): HTMLElement {
        return this.#built()[side];
    }

    /** The element showing the part at `index`, or null past the last. */
    partAt(index: number): HTMLElement | null {
        return this.#spans[index] ?? null;
    }

    #built(): { readonly left: HTMLElement; readonly right: HTMLElement } {
        if (this.#ports !== null) return this.#ports;
        const left = document.createElement("span");
        left.className = "port left none";
        const right = document.createElement("span");
        right.className = "port right none";
        this.append(left, right);
        this.#ports = { left, right };
        return this.#ports;
    }
}

/** A part of a row: its text, the style it's shown in, whether it's a place of its own, and its tooltip. */
type MapRowPart = { readonly text: string; readonly style?: MapRowStyle; readonly place?: boolean; readonly title?: string };

/** How a part of a row is shown. */
type MapRowStyle = "name" | "type" | "input" | "match" | "not" | "event" | "muted" | "private" | "tag" | "group" | "badge";

/** A port: where links join, drawn faint where what joins it isn't allowed, or none. */
type MapPort = "open" | "closed" | "none";

/** What a row is. */
type MapRowVariant = "heading" | "declaration" | "event" | "system" | "listener" | "text";

declare global {
    interface HTMLElementTagNameMap {
        "map-row": MapRow;
    }
}
