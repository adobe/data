// © 2026 Adobe. MIT License. See /LICENSE for details.
import { pathOf } from "./element.map-links/function.path-of.js";

/**
 * `<map-links>`: lines drawn over a map, each through its `points`, styled by its `kind`: a read, a write, an add, a
 * remove, a delete, what an index is built from reaching it, a system looking up an index, or watching it, an event
 * reaching a listener, or a listener running a system; a `violation` red and dashed. Its `ports` are circles on boxes'
 * borders that links pass through, an input on the `left` side, an output on the `right`, colored as what they serve
 * and faint where `closed`. Its `width` and `height` are the area drawn on. The links whose `groups`
 * hold any of `hot` are drawn thick, in front; so, over them, is the one link nearest the pointer while it's on a link, and a
 * port's links while it's on the port; and a moment after, beside the pointer, a small tip lists what those links are, their
 * `labels`, each once.
 */
export class MapLinks extends HTMLElement {
    #parts: Parts | null = null;
    #links: readonly Link[] = [];
    #ports: readonly Port[] = [];
    #groups: SVGGElement[] = [];
    #hot: readonly string[] = [];
    #pointed: readonly number[] = [];
    #width = 0;
    #height = 0;
    #tipTimer: ReturnType<typeof setTimeout> | undefined = undefined;
    #locked = false;

    disconnectedCallback(): void {
        clearTimeout(this.#tipTimer);
    }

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
        this.#pointed = [];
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

    /**
     * While `locked`, as while a note is pinned, the pointer over a link or a port brings nothing forward and shows no tip,
     * but for a hot link, which shows its tip.
     */
    get locked(): boolean {
        return this.#locked;
    }

    set locked(value: boolean) {
        if (value === this.#locked) return;
        this.#locked = value;
        if (value) {
            this.#show([]);
            this.#tell([], null);
        }
    }

    get hot(): readonly string[] {
        return this.#hot;
    }

    set hot(value: readonly string[]) {
        if (value.length === this.#hot.length && value.every((each, at) => each === this.#hot[at])) return;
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

    /** The links drawn in front: the hot groups', then, over them, the one under the pointer or a port's. */
    get front(): readonly number[] {
        const hot = this.#hot;
        const heated = this.#links.flatMap((link, index) => link.groups.some(group => hot.includes(group)) && !this.#pointed.includes(index) ? [index] : []);
        return [...heated, ...this.#pointed];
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
        const tip = this.appendChild(document.createElement("div"));
        tip.className = "link-tip";
        tip.hidden = true;
        back.addEventListener("mousemove", event => this.#point(event));
        back.addEventListener("mouseleave", () => this.#point(null));
        ports.addEventListener("mouseover", event => {
            if (this.#locked) return;
            const index = event.target instanceof SVGElement ? event.target.dataset["port"] : undefined;
            const links = index === undefined ? [] : this.#ports[Number(index)]?.links ?? [];
            this.#show(links);
            this.#tell(links, event);
        });
        ports.addEventListener("mouseout", () => {
            this.#show([]);
            this.#tell([], null);
        });
        this.#parts = { back, front, ports, tip };
        return this.#parts;
    }

    /** Brings to the front the link nearest the pointer on a link, the topmost drawn of equally near ones, or none once it leaves them. */
    #point(event: MouseEvent | null): void {
        let nearest: readonly number[] = [];
        if (event !== null) {
            const box = this.#built().back.getBoundingClientRect();
            const x = event.clientX - box.left, y = event.clientY - box.top;
            let best = Infinity;
            this.#links.forEach((link, index) => {
                const distance = distanceTo(link.points, x, y);
                if (distance <= best) {
                    best = distance;
                    nearest = [index];
                }
            });
        }
        // While locked, only a hot link, already in front, answers the pointer: it shows its tip.
        const hot = this.#hot;
        if (this.#locked && !nearest.every(index => this.#links[index]?.groups.some(group => hot.includes(group)) === true)) nearest = [];
        this.#show(nearest);
        this.#tell(nearest, event);
    }

    /** Lists what the links `shown` are beside the pointer at `at`, at once while the tip shows, else after `tipDelay`; none hides it. */
    #tell(shown: readonly number[], at: MouseEvent | null): void {
        clearTimeout(this.#tipTimer);
        const { tip } = this.#built();
        const labels = [...new Set(shown.flatMap(index => this.#links[index]?.labels ?? []))];
        if (labels.length === 0 || at === null) {
            tip.hidden = true;
            return;
        }
        const { clientX, clientY } = at;
        const place = (): void => {
            tip.textContent = labels.join("\n");
            tip.hidden = false;
            tip.style.left = `${Math.min(clientX + tipGap, innerWidth - tip.offsetWidth - tipGap)}px`;
            tip.style.top = `${clientY + tipGap + tip.offsetHeight > innerHeight ? clientY - tipGap - tip.offsetHeight : clientY + tipGap}px`;
        };
        if (tip.hidden) this.#tipTimer = setTimeout(place, tipDelay);
        else place();
    }

    /** Brings `pointed` to the front, over the hot groups'. */
    #show(pointed: readonly number[]): void {
        if (pointed.length === this.#pointed.length && pointed.every((each, at) => each === this.#pointed[at])) return;
        this.#pointed = pointed;
        this.#front();
    }
}

const svg = "http://www.w3.org/2000/svg";

/** How long the pointer is on a link before its tip shows. */
const tipDelay = 100;

/** How far from the pointer a link's tip shows. */
const tipGap = 12;

/** How far the nearest of a path's segments is from (`x`, `y`). */
const distanceTo = (points: readonly Point[], x: number, y: number): number => points.reduce((best, point, at) => {
    const next = points[at + 1];
    if (next === undefined) return best;
    const dx = next.x - point.x, dy = next.y - point.y;
    const length = dx * dx + dy * dy;
    const along = length === 0 ? 0 : Math.max(0, Math.min(1, ((x - point.x) * dx + (y - point.y) * dy) / length));
    return Math.min(best, Math.hypot(x - point.x - along * dx, y - point.y - along * dy));
}, Infinity);

type Point = { readonly x: number; readonly y: number };

/** A link: its path, how it's styled, the groups it's in, which `hot` names, and what it is, `source verb target`, each connection it draws. */
type Link = {
    readonly points: readonly Point[];
    readonly kind: "read" | "write" | "add" | "remove" | "delete" | "index" | "lookup" | "watch" | "event" | "runs";
    readonly violation: boolean;
    readonly groups: readonly string[];
    readonly labels: readonly string[];
};

/** A port on a box's border: where it is, its side, what it serves, whether it's closed, and the links through it. */
type Port = {
    readonly x: number;
    readonly y: number;
    readonly side: "left" | "right";
    readonly variant: "components" | "archetypes" | "resources" | "indexes" | "systems" | "element" | "plugin" | "connect" | "outside" | "module";
    readonly closed: boolean;
    readonly links: readonly number[];
};

type Parts = { readonly back: SVGSVGElement; readonly front: SVGSVGElement; readonly ports: SVGSVGElement; readonly tip: HTMLElement };

declare global {
    interface HTMLElementTagNameMap {
        "map-links": MapLinks;
    }
}
