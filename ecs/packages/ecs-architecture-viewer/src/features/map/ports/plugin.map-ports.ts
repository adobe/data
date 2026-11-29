// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Plugin } from "@adobe/ecs";
import { loadDocument, mapDocumentOf } from "../../../model/index.js";
import { isArchitectureDocument } from "./plugin.map-ports/function.is-architecture-document.js";

/**
 * Loads the document the page is given: the JSON at the url its query names, `?map=<url>`, or else the one a script
 * before it set as `globalThis.architectureMap`, as a built viewer's `map.js` does.
 */
export const mapPorts: Plugin = {
    systems: [],
    connect: world => {
        const url = new URLSearchParams(globalThis.location?.search ?? "").get("map");
        let stopped = false;
        const load = (value: unknown, from: string): void => {
            if (stopped) return;
            if (!isArchitectureDocument(value)) reportError(new Error(`${from} isn't an architecture document.`));
            else void world.run(loadDocument, { document: mapDocumentOf(value) });
        };
        if (url !== null) {
            fetch(url).then(response => response.json()).then(value => load(value, url), (error: unknown) => reportError(error));
        }
        else if (Reflect.get(globalThis, "architectureMap") !== undefined) load(Reflect.get(globalThis, "architectureMap"), "globalThis.architectureMap");
        return () => {
            stopped = true;
        };
    },
};
