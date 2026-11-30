// © 2026 Adobe. MIT License. See /LICENSE for details.
/**
 * `<architecture-map>`: the page a map is drawn on. `heading` names it, `trail` lists the folders from the root to the
 * one shown, each a button, `layers` lists the layers, each a toggle dispatching `layer-toggle` with its name, and
 * `message` says why nothing is shown. What's drawn goes in `content`, and what's drawn
 * over it, in its coordinates, in `overlay`.
 *
 * Anything in it with a `place` attribute is a place: as the pointer enters one it dispatches `map-hover` from it, or
 * from itself as the pointer leaves every place, and a click dispatches `map-pin` from the place clicked, or from
 * itself for a click on none. An element with a `label` attribute in a place names it: as the pointer rests on one for
 * `peekDelay` milliseconds it dispatches `map-peek` from its place, at once while one is peeked or was a moment ago,
 * and from itself as the pointer leaves it. A trail's button dispatches `map-crumb`. The place last hovered, the one
 * peeked and the last clicked are `hoveredPlace`, `peekedPlace` and `pickedPlace`.
 *
 * As what's drawn changes its laid-out size, or the page's zoom changes, or a font loads, it dispatches `map-resize`,
 * once a frame at most, so what's drawn over it can be drawn again; a change of `overlay` alone never does.
 */
export class ArchitectureMap extends HTMLElement {
    #parts: Parts | null = null;
    #heading = "";
    #trail: readonly string[] = [];
    #layers: readonly MapLayer[] = [];
    #message = "";
    #hovered: Element | null = null;
    #picked: Element | null = null;
    #peeked: Element | null = null;
    #peekTimer: ReturnType<typeof setTimeout> | undefined = undefined;
    #unpeekedAt = -Infinity;
    #resizes: ResizeObserver | null = null;
    #edits: MutationObserver | null = null;
    #geometry = "";
    #ratio = 1;
    #edited = false;
    #resizeFrame = 0;
    #zoom: MediaQueryList | null = null;

    connectedCallback(): void {
        const { content } = this.#built();
        this.#geometry = this.#measured();
        this.#ratio = devicePixelRatio;
        // What's drawn in it, and the gaps widened for what's drawn over it, change its geometry as it's drawn: no `map-resize` for that.
        this.#edits = new MutationObserver(() => {
            this.#edited = true;
        });
        this.#edits.observe(content, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "hidden", "class", "style"] });
        this.#resizes = new ResizeObserver(() => this.#resized());
        // The device pixel box changes with the page's zoom as well as with the content's size.
        this.#resizes.observe(content, { box: "device-pixel-content-box" });
        document.fonts.addEventListener("loadingdone", this.#changed);
        addEventListener("resize", this.#changed);
        this.#watchZoom();
    }

    disconnectedCallback(): void {
        clearTimeout(this.#peekTimer);
        cancelAnimationFrame(this.#resizeFrame);
        this.#resizeFrame = 0;
        this.#resizes?.disconnect();
        this.#resizes = null;
        this.#edits?.disconnect();
        this.#edits = null;
        document.fonts.removeEventListener("loadingdone", this.#changed);
        removeEventListener("resize", this.#changed);
        this.#zoom?.removeEventListener("change", this.#zoomed);
        this.#zoom = null;
    }

    get heading(): string {
        return this.#heading;
    }

    set heading(value: string) {
        if (value === this.#heading) return;
        this.#heading = value;
        this.#built().heading.textContent = value;
    }

    get trail(): readonly string[] {
        return this.#trail;
    }

    set trail(value: readonly string[]) {
        if (value.length === this.#trail.length && value.every((each, index) => each === this.#trail[index])) return;
        this.#trail = value;
        const nav = this.#built().trail;
        nav.replaceChildren(...value.map((label, index) => {
            const crumb = document.createElement("button");
            crumb.className = "map-crumb";
            crumb.textContent = label;
            crumb.disabled = index === value.length - 1;
            return crumb;
        }));
        nav.hidden = value.length < 2;
    }

    get layers(): readonly MapLayer[] {
        return this.#layers;
    }

    set layers(value: readonly MapLayer[]) {
        if (value.length === this.#layers.length && value.every((each, index) => each.name === this.#layers[index]?.name && each.open === this.#layers[index]?.open)) return;
        this.#layers = value;
        const bar = this.#built().layers;
        bar.replaceChildren(...value.map(({ name, open }) => {
            const toggle = document.createElement("button");
            toggle.className = "map-layer";
            toggle.textContent = name;
            toggle.dataset["layer"] = name;
            toggle.setAttribute("aria-pressed", String(open));
            toggle.title = open ? `Fold every ${name} folder` : `Open every ${name} folder`;
            return toggle;
        }));
        bar.hidden = value.length === 0;
    }

    get message(): string {
        return this.#message;
    }

    set message(value: string) {
        if (value === this.#message) return;
        this.#message = value;
        const message = this.#built().message;
        message.textContent = value;
        message.hidden = value === "";
    }

    /** The panel docked in the window's top left corner, around the title, the trail and the layer toggles. */
    get header(): HTMLElement {
        return this.#built().header;
    }

    /** Where what's drawn goes. */
    get content(): HTMLElement {
        return this.#built().content;
    }

    /** Over `content`, at its top left: where what's drawn over it goes. */
    get overlay(): HTMLElement {
        return this.#built().overlay;
    }

    /** The trail's button at `index`, or null past its end. */
    crumbAt(index: number): HTMLElement | null {
        const crumb = this.#built().trail.children.item(index);
        return crumb instanceof HTMLElement ? crumb : null;
    }

    get hoveredPlace(): Element | null {
        return this.#hovered;
    }

    get peekedPlace(): Element | null {
        return this.#peeked;
    }

    get pickedPlace(): Element | null {
        return this.#picked;
    }

    #built(): Parts {
        if (this.#parts !== null) return this.#parts;
        const header = this.appendChild(document.createElement("header"));
        header.className = "map-header";
        const heading = header.appendChild(document.createElement("h1"));
        const trail = header.appendChild(document.createElement("nav"));
        trail.className = "map-trail";
        trail.hidden = true;
        const layers = header.appendChild(document.createElement("nav"));
        layers.className = "map-layers";
        layers.hidden = true;
        const message = this.appendChild(document.createElement("p"));
        message.className = "map-message";
        message.hidden = true;
        const canvas = this.appendChild(document.createElement("div"));
        canvas.className = "map-canvas";
        const content = canvas.appendChild(document.createElement("div"));
        content.className = "map-content";
        const overlay = canvas.appendChild(document.createElement("div"));
        overlay.className = "map-overlay";
        this.#parts = { header, heading, trail, layers, message, content, overlay };
        this.#listen(trail, layers);
        return this.#parts;
    }

    #listen(trail: HTMLElement, layers: HTMLElement): void {
        this.addEventListener("mouseover", event => {
            this.#hover(placeOf(event.target));
            this.#peek(namedOf(event.target));
        });
        this.addEventListener("mouseleave", () => {
            this.#hover(null);
            this.#peek(null);
        });
        this.addEventListener("click", event => {
            if (event.target instanceof Node && (trail.contains(event.target) || layers.contains(event.target))) return;
            this.#picked = placeOf(event.target);
            dispatch(this.#picked ?? this, "map-pin");
        });
        trail.addEventListener("click", event => {
            const crumb = event.target instanceof Element ? event.target.closest(".map-crumb") : null;
            if (crumb !== null) dispatch(crumb, "map-crumb");
        });
        layers.addEventListener("click", event => {
            const layer = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>(".map-layer")?.dataset["layer"] : undefined;
            if (layer !== undefined) this.dispatchEvent(new CustomEvent("layer-toggle", { detail: { layer }, bubbles: true }));
        });
    }

    readonly #changed = (): void => this.#resized();

    readonly #zoomed = (): void => {
        this.#watchZoom();
        this.#resized();
    };

    /** Listens for the page's zoom to change from what it is. */
    #watchZoom(): void {
        this.#zoom?.removeEventListener("change", this.#zoomed);
        this.#zoom = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
        this.#zoom.addEventListener("change", this.#zoomed);
    }

    /**
     * Dispatches `map-resize` in the next frame, if the content's laid-out size or the page's zoom has changed by then,
     * but not where only what's drawn in it changed it.
     */
    #resized(): void {
        if (this.#resizeFrame !== 0) return;
        this.#resizeFrame = requestAnimationFrame(() => {
            this.#resizeFrame = 0;
            const geometry = this.#measured(), zoomed = devicePixelRatio !== this.#ratio, edited = this.#edited;
            this.#edited = false;
            this.#ratio = devicePixelRatio;
            if (geometry === this.#geometry) return;
            this.#geometry = geometry;
            if (edited && !zoomed) return;
            dispatch(this, "map-resize");
        });
    }

    /** The content's laid-out size, its boxes', and the page's zoom, as one key. */
    #measured(): string {
        const { content } = this.#built();
        const sizes = [...content.querySelectorAll("map-box, summary")].map(element => {
            const rect = element.getBoundingClientRect();
            return `${rect.width}x${rect.height}`;
        });
        const rect = content.getBoundingClientRect();
        return `${devicePixelRatio} ${rect.width}x${rect.height} ${sizes.join(" ")}`;
    }

    #hover(place: Element | null): void {
        if (place === this.#hovered) return;
        this.#hovered = place;
        dispatch(place ?? this, "map-hover");
    }

    #peek(place: Element | null): void {
        clearTimeout(this.#peekTimer);
        if (place === this.#peeked) return;
        const show = (): void => {
            if (place === null) this.#unpeekedAt = performance.now();
            this.#peeked = place;
            dispatch(place ?? this, "map-peek");
        };
        if (place === null || this.#peeked !== null || performance.now() - this.#unpeekedAt < peekWarm) show();
        else this.#peekTimer = setTimeout(show, peekDelay);
    }
}

/** A layer's toggle: its name, and whether its folders are open. */
type MapLayer = { readonly name: string; readonly open: boolean };

type Parts = { readonly header: HTMLElement; readonly heading: HTMLElement; readonly trail: HTMLElement; readonly layers: HTMLElement; readonly message: HTMLElement; readonly content: HTMLElement; readonly overlay: HTMLElement };

/** How long the pointer rests on a label before its place is peeked. */
const peekDelay = 400;

/** How long after a place is no longer peeked another is peeked at once. */
const peekWarm = 500;

/** The place named by the label an event's target is in, or null. */
const namedOf = (target: EventTarget | null): Element | null => {
    const label = target instanceof Element ? target.closest("[label]") : null;
    const place = label?.closest("[place]") ?? null;
    return place === label || place === label?.parentElement ? place : null;
};

/** The place an event's target is in, or null. */
const placeOf = (target: EventTarget | null): Element | null => target instanceof Element ? target.closest("[place]") : null;

const dispatch = (target: Element, type: keyof ArchitectureMapEvents): void => {
    target.dispatchEvent(new CustomEvent(type, { detail: null, bubbles: true }));
};

type ArchitectureMapEvents = {
    readonly "map-hover": CustomEvent<null>;
    readonly "map-peek": CustomEvent<null>;
    readonly "map-pin": CustomEvent<null>;
    readonly "map-crumb": CustomEvent<null>;
    readonly "map-resize": CustomEvent<null>;
    readonly "layer-toggle": CustomEvent<{ readonly layer: string }>;
};

declare global {
    interface HTMLElementTagNameMap {
        "architecture-map": ArchitectureMap;
    }
    interface HTMLElementEventMap extends ArchitectureMapEvents {}
}
