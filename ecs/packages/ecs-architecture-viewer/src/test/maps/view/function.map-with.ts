// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Plugin, World, workers } from "@adobe/ecs";
import type { ArchitectureDocument } from "@adobe/ecs-architecture";
import { loadDocument, mapDocumentOf } from "../../../model/index.js";
import { root } from "../../../view/index.js";
import type { MapWith } from "./function.map-with/type.map-with.js";

/**
 * A world showing `document` on an `<architecture-map>` in the page's body, with `plugins` started and the map drawn,
 * its links too when `plugins` draw them: dispose it to stop them and empty the body.
 */
export const mapWith = async (document: ArchitectureDocument, plugins: readonly Plugin<typeof root>[]): Promise<MapWith> => {
    globalThis.document.body.replaceChildren(globalThis.document.createElement("architecture-map"));
    const element = globalThis.document.body;
    const world = World.create({ [workers]: 0, [root]: element });
    const started = Plugin.start(world, plugins, { [root]: element });
    await world.run(loadDocument, { document: mapDocumentOf(document) });
    await new Promise<void>((resolve, reject) => {
        const begun = performance.now();
        const poll = (): void => {
            if (globalThis.document.querySelector("map-row") !== null) resolve();
            else if (performance.now() - begun > 5000) reject(new Error("The map wasn't drawn."));
            else requestAnimationFrame(poll);
        };
        poll();
    });
    return {
        world,
        [Symbol.asyncDispose]: async () => {
            started[Symbol.dispose]();
            await world.dispose();
            globalThis.document.body.replaceChildren();
        },
    };
};
