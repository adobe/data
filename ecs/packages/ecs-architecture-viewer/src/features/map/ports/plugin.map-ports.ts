// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Plugin } from "@adobe/ecs";
import { loadDocument, mapDocumentOf } from "../../../model/index.js";
import { showView } from "../model/index.js";
import { followLive } from "./plugin.map-ports/function.follow-live.js";
import { isArchitectureDocument } from "./plugin.map-ports/function.is-architecture-document.js";
import { viewOf } from "./plugin.map-ports/function.view-of.js";
import { writeLocation } from "./plugin.map-ports/system.write-location.js";

/**
 * Loads the document the page is given: the JSON at the url its query names, `?map=<url>`, or else the one a script
 * before it set as `globalThis.architectureMap`, as a built viewer's `map.js` does. Once it's loaded, the view the
 * query names shows, and the query follows the view as it changes, going back or forward showing the view of the
 * entry gone to. Where a dev server's `map.js` also sets `globalThis.architectureLive`, the url of its events, the page
 * reloads as the document changes, its view kept in the query.
 */
export const mapPorts: Plugin = {
    systems: [],
    connect: world => {
        const url = new URLSearchParams(globalThis.location?.search ?? "").get("map");
        let stopped = false;
        let writing = false;
        const show = (): void => void world.run(showView, viewOf(globalThis.location.search));
        const load = (value: unknown, from: string): void => {
            if (stopped) return;
            if (!isArchitectureDocument(value)) {
                reportError(new Error(`${from} isn't an architecture document.`));
                return;
            }
            void world.run(loadDocument, { document: mapDocumentOf(value) })
                .then(() => world.run(showView, viewOf(globalThis.location.search)))
                .then(() => {
                    // The query is written only once it's been read, so the view it names isn't replaced first.
                    if (stopped || writing) return;
                    writing = true;
                    world.add(writeLocation);
                });
        };
        globalThis.addEventListener("popstate", show);
        const live: unknown = Reflect.get(globalThis, "architectureLive");
        const unfollow = typeof live === "string" && url === null ? followLive(live, () => globalThis.location.reload()) : undefined;
        if (url !== null) {
            fetch(url).then(response => response.json()).then(value => load(value, url), (error: unknown) => reportError(error));
        }
        else if (Reflect.get(globalThis, "architectureMap") !== undefined) load(Reflect.get(globalThis, "architectureMap"), "globalThis.architectureMap");
        return () => {
            stopped = true;
            unfollow?.();
            globalThis.removeEventListener("popstate", show);
            if (writing) world.remove(writeLocation);
        };
    },
};
