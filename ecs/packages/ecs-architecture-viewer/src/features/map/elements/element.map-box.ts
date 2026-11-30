// © 2026 Adobe. MIT License. See /LICENSE for details.
/**
 * `<map-box>`: a bordered box of rows and boxes, its border by its `variant`: an interface's `components`,
 * `archetypes`, `resources` or `indexes` or its `systems`, an `element`, a `plugin`, a plugin's `connect`, or `outside`, the stubs of what a focused
 * folder's links reach outside it.
 */
export class MapBox extends HTMLElement {
    #variant: MapBoxVariant = "components";

    connectedCallback(): void {
        this.classList.add(this.#variant);
    }

    get variant(): MapBoxVariant {
        return this.#variant;
    }

    set variant(value: MapBoxVariant) {
        this.classList.remove(this.#variant);
        this.#variant = value;
        this.classList.add(value);
    }
}

/** What a box holds. */
type MapBoxVariant = "components" | "archetypes" | "resources" | "indexes" | "systems" | "element" | "plugin" | "connect" | "outside";

declare global {
    interface HTMLElementTagNameMap {
        "map-box": MapBox;
    }
}
