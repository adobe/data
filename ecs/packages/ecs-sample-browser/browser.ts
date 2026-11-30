// © 2026 Adobe. MIT License. See /LICENSE for details.

// The sample browser: a tab per sample package, the one the URL's hash names shown in the frame, the first when it
// names none. Each package's page is its `src`, served beside this one. What follows the package in the hash, after a
// `/`, is the sample's own: `#ecs-guide/1-resources` opens the guide at its chapter, and as the sample's own hash
// changes, this page's address follows it, so it can be shared. A sample with an architecture map, which its build
// writes to `dist/architecture/` and the site publishes beside its page, as the dev server serves it, has an App / Architecture switch:
// `#<package>/architecture` shows the map, and what follows it is the map's own query, `?focus=…&open=…`, which this
// page's address follows as the map changes it, so a shared address opens the same view. A sample that posts
// `{ kind: "ecs-sample-leaves" }` to this page is sent `{ kind: "ecs-sample-leave" }` before another is shown, which
// waits for its `{ kind: "ecs-sample-left" }`, a second at most.

import "@spectrum-web-components/theme/sp-theme.js";
import "@spectrum-web-components/theme/theme-dark.js";
import "@spectrum-web-components/theme/theme-light.js";
import "@spectrum-web-components/theme/scale-medium.js";

/** Colors the page as the system prefers, as the markup did before its first paint. */
const scheme = matchMedia("(prefers-color-scheme: light)");
const follow = (): void => document.querySelector("sp-theme")?.setAttribute("color", scheme.matches ? "light" : "dark");
scheme.addEventListener("change", follow);
follow();

const tabs = [...document.querySelectorAll<HTMLAnchorElement>('nav a[href^="#"]')];
const frame = document.querySelector("iframe");
const alone = document.querySelector<HTMLAnchorElement>("#alone");

/** Whether the sample shown asked to be told before it's left, which it says with `ecs-sample-leaves`. */
let leaves = false;
let left: (() => void) | null = null;
addEventListener("message", event => {
    if (frame === null || event.source !== frame.contentWindow || event.origin !== location.origin || typeof event.data !== "object" || event.data === null) return;
    const kind: unknown = Reflect.get(event.data, "kind");
    if (kind === "ecs-sample-leaves") leaves = true;
    if (kind === "ecs-sample-left") left?.();
});

/** How long a sample that asked to be told before it's left may take to answer that it's done. */
const leaving = 1000;

/** Tells the sample shown that it's being left and waits for its answer, if it asked to be told, at most `leaving`. */
const leave = (): Promise<void> => {
    if (!leaves || frame === null) return Promise.resolve();
    leaves = false;
    return new Promise(resolve => {
        const done = (): void => {
            left = null;
            clearTimeout(timer);
            resolve();
        };
        const timer = setTimeout(done, leaving);
        left = done;
        frame.contentWindow?.postMessage({ kind: "ecs-sample-leave" }, location.origin);
    });
};

/** What follows a package in the hash to show its architecture map, before the map's own query. */
const architecture = "architecture";

/** Whether each sample has a map, by its package's name, published beside its page; the dev server serves its build's. */
const maps = new Map<string, Promise<boolean>>();
const hasMap = (name: string): Promise<boolean> => {
    const found = maps.get(name) ?? fetch(`../${name}/architecture/map.js`, { method: "HEAD" }).then(response => response.ok, () => false);
    maps.set(name, found);
    return found;
};

/**
 * What the address names: the sample's tab, whether it's the sample's map, and what follows, the sample's own hash or
 * the map's query.
 */
const named = (): { readonly chosen: HTMLAnchorElement | undefined; readonly map: boolean; readonly rest: string } => {
    const [name = "", ...parts] = location.hash.slice(1).split("/");
    const rest = parts.join("/");
    const map = rest === architecture || rest.startsWith(`${architecture}?`);
    return { chosen: tabs.find(tab => tab.hash === `#${name}`) ?? tabs[0], map, rest: map ? rest.slice(architecture.length) : rest };
};

const view = document.querySelector<HTMLElement>("#view");
const appLink = document.querySelector<HTMLAnchorElement>("#app");
const mapLink = document.querySelector<HTMLAnchorElement>("#map");

/** Counts the pages chosen, so only the latest is shown once the sample before it has left. */
let chosenCount = 0;

const show = async (): Promise<void> => {
    const { chosen, map, rest } = named();
    if (chosen === undefined || frame === null) return;
    const name = chosen.hash.slice(1);
    const count = ++chosenCount;
    // Only a map asked for waits to learn where it is; the switch shows once that's known.
    const mapShown = map && await hasMap(name);
    if (count !== chosenCount) return;
    const page = mapShown ? `../${name}/${architecture}/${rest}` : `../${name}/src/${rest === "" ? "" : `#${rest}`}`;
    for (const tab of tabs) if (tab === chosen) tab.setAttribute("aria-current", "page"); else tab.removeAttribute("aria-current");
    if (view !== null) view.hidden = !mapShown;
    void hasMap(name).then(found => { if (view !== null && count === chosenCount) view.hidden = !found; });
    if (appLink !== null && mapLink !== null) {
        appLink.href = chosen.hash;
        mapLink.href = `${chosen.hash}/${architecture}`;
        (mapShown ? appLink : mapLink).removeAttribute("aria-current");
        (mapShown ? mapLink : appLink).setAttribute("aria-current", "page");
    }
    if (alone !== null) alone.href = page;
    document.title = `${chosen.textContent ?? ""}${mapShown ? " Architecture" : ""} · ECS Samples`;
    if (frame.getAttribute("src") === page) return;
    await leave();
    if (count === chosenCount) frame.setAttribute("src", page);
};

/**
 * Keeps this page's address naming the sample's own hash, or its map's query, as the sample or map changes it, while
 * the frame shows the sample the address names.
 */
const followSample = (): void => {
    const shown = frame?.contentWindow?.location;
    const { chosen, map } = named();
    if (shown === undefined || chosen === undefined) return;
    const name = chosen.hash.slice(1);
    const mapShown = map && shown.pathname.endsWith(`/${name}/${architecture}/`);
    if (!mapShown && !shown.pathname.endsWith(`/${name}/src/`)) return;
    const own = mapShown ? shown.search : shown.hash;
    const address = mapShown ? `${chosen.hash}/${architecture}${own}` : own.length > 1 ? `${chosen.hash}/${own.slice(1)}` : chosen.hash;
    if (location.hash === address) return;
    history.replaceState(history.state, "", address);
    if (alone !== null) alone.href = shown.href;
};

/** Follows the frame's history as a map changes its query, which fires no event its framer hears. */
const followHistory = (history: History): void => {
    const push = history.pushState.bind(history), replace = history.replaceState.bind(history);
    history.pushState = (...args: Parameters<History["pushState"]>): void => { push(...args); followSample(); };
    history.replaceState = (...args: Parameters<History["replaceState"]>): void => { replace(...args); followSample(); };
};
frame?.addEventListener("load", () => {
    followSample();
    const shown = frame.contentWindow;
    if (shown === null) return;
    shown.addEventListener("hashchange", followSample);
    shown.addEventListener("popstate", followSample);
    followHistory(shown.history);
});

addEventListener("hashchange", () => void show());
void show();
