// © 2026 Adobe. MIT License. See /LICENSE for details.
import { pathOf } from "./element.map-links/function.path-of.js";

/**
 * `<map-links>`: lines drawn over a map, each through its `points`, styled by its `kind`: a read, a write, an add, a
 * remove, an event reaching a listener, or a listener running a system; a `violation` red and dashed. Its `ports` are
 * circles on boxes' borders that links pass through, an input on the `left` side, an output on the `right`, colored as
 * what they serve and faint where `closed`. Its `width` and `height` are the area drawn on. The links whose `groups`
 * hold `hot` are drawn thick, in front; so are those within a few pixels of the pointer while it's on a link, every
 * link stacked there, and a port's links while it's on the port.
 */
export class MapLinks extends HTMLElement {
    #parts: Parts | null = null;
    #links: readonly Link[] = [];
    #ports: readonly Port[] = [];
    #groups: SVGGElement[] = [];
    #hot: string | null = null;
    #stacked: readonly number[] = [];
    #width = 0;
    #height = 0;

    get links(): readonly Link[] {
        return this.#links;
    }

    set links(value: readonly Link[]) {
        this.#links = value;
        const { back } = this.#built();
        this.#groups = value.map((link, index) => {
            const group = document.createElementNS(svg, "g");
            group.setAttribute("class", `${link.kind}${link.violation ? " violation" : ""}`);
            group.dataset["link"] = String(index);
            const d = pathOf(link.points);
            for (const kind of ["line", "hit"]) {
                const path = group.appendChild(document.createElementNS(svg, "path"));
                path.setAttribute("d", d);
                path.setAttribute("class", kind);
            }
            return group;
        });
        back.replaceChildren(...this.#groups);
        this.#stacked = [];
        this.#front();
    }

    get ports(): readonly Port[] {
        return this.#ports;
    }

    set ports(value: readonly Port[]) {
        this.#ports = value;
        const { ports } = this.#built();
        ports.replaceChildren(...value.map((port, index) => {
            const circle = document.createElementNS(svg, "circle");
            circle.setAttribute("cx", String(port.x));
            circle.setAttribute("cy", String(port.y));
            circle.setAttribute("r", "4");
            circle.setAttribute("class", `port ${port.side} ${port.variant}${port.closed ? " closed" : ""}`);
            circle.dataset["port"] = String(index);
            return circle;
        }));
    }

    get hot(): string | null {
        return this.#hot;
    }

    set hot(value: string | null) {
        if (value === this.#hot) return;
        this.#hot = value;
        this.#front();
    }

    get width(): number {
        return this.#width;
    }

    set width(value: number) {
        this.#width = value;
        for (const layer of this.#layers()) layer.setAttribute("width", String(value));
    }

    get height(): number {
        return this.#height;
    }

    set height(value: number) {
        this.#height = value;
        for (const layer of this.#layers()) layer.setAttribute("height", String(value));
    }

    /** The links drawn in front: those stacked under the pointer, else the hot group's. */
    get front(): readonly number[] {
        if (this.#stacked.length > 0) return this.#stacked;
        const hot = this.#hot;
        if (hot === null) return [];
        return this.#links.flatMap((link, index) => link.groups.includes(hot) ? [index] : []);
    }

    #front(): void {
        const { front } = this.#built();
        front.replaceChildren(...this.front.flatMap(index => {
            const copy = this.#groups[index]?.cloneNode(true);
            if (!(copy instanceof SVGElement)) return [];
            copy.classList.add("hot");
            return [copy];
        }));
    }

    #layers(): readonly SVGSVGElement[] {
        const { back, front, ports } = this.#built();
        return [back, front, ports];
    }

    #built(): Parts {
        if (this.#parts !== null) return this.#parts;
        const back = this.appendChild(document.createElementNS(svg, "svg"));
        back.setAttribute("class", "links");
        const front = this.appendChild(document.createElementNS(svg, "svg"));
        front.setAttribute("class", "links front");
        const ports = this.appendChild(document.createElementNS(svg, "svg"));
        ports.setAttribute("class", "links ports");
        back.addEventListener("mousemove", event => this.#stack(event));
        back.addEventListener("mouseleave", () => this.#stack(null));
        ports.addEventListener("mouseover", event => {
            const index = event.target instanceof SVGElement ? event.target.dataset["port"] : undefined;
            this.#show(index === undefined ? [] : this.#ports[Number(index)]?.links ?? []);
        });
        ports.addEventListener("mouseout", () => this.#show([]));
        this.#parts = { back, front, ports };
        return this.#parts;
    }

    /** Brings to the front every link within reach of the pointer on a link, or none once it leaves them. */
    #stack(event: MouseEvent | null): void {
        const box = this.#built().back.getBoundingClientRect();
        const x = event === null ? NaN : event.clientX - box.left, y = event === null ? NaN : event.clientY - box.top;
        this.#show(this.#links.flatMap((link, index) => passesNear(link.points, x, y) ? [index] : []));
    }

    /** Brings `stacked` to the front, or the hot group's where it's empty. */
    #show(stacked: readonly number[]): void {
        if (stacked.length === this.#stacked.length && stacked.every((each, at) => each === this.#stacked[at])) return;
        this.#stacked = stacked;
        this.#front();
    }
}

const svg = "http://www.w3.org/2000/svg";

/** How near the pointer a link is stacked with the one under it. */
const reach = 8;

const passesNear = (points: readonly Point[], x: number, y: number): boolean => points.some((point, at) => {
    const next = points[at + 1];
    if (next === undefined) return false;
    return Math.min(point.x, next.x) - reach <= x && x <= Math.max(point.x, next.x) + reach
        && Math.min(point.y, next.y) - reach <= y && y <= Math.max(point.y, next.y) + reach;
});

type Point = { readonly x: number; readonly y: number };

/** A link: its path, how it's styled, and the groups it's in, which `hot` names. */
type Link = {
    readonly points: readonly Point[];
    readonly kind: "read" | "write" | "add" | "remove" | "event" | "runs";
    readonly violation: boolean;
    readonly groups: readonly string[];
};

/** A port on a box's border: where it is, its side, what it serves, whether it's closed, and the links through it. */
type Port = {
    readonly x: number;
    readonly y: number;
    readonly side: "left" | "right";
    readonly variant: "components" | "resources" | "element" | "system" | "plugin" | "connect" | "outside" | "module";
    readonly closed: boolean;
    readonly links: readonly number[];
};

type Parts = { readonly back: SVGSVGElement; readonly front: SVGSVGElement; readonly ports: SVGSVGElement };

declare global {
    interface HTMLElementTagNameMap {
        "map-links": MapLinks;
    }
}
