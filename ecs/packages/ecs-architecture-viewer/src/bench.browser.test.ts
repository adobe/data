// © 2026 Adobe. MIT License. See /LICENSE for details.
import "./features/main/view/viewer.css";
import { describe, inject, it } from "vitest";
import { type Entity, type Plugin, System, type World } from "@adobe/ecs";
import type { ArchitectureDocument } from "@adobe/ecs-architecture";
import { byNodeId } from "./model/index.js";
import { mapWith } from "./test/maps/view/index.js";
import type { root } from "./view/index.js";
import { MapFolder } from "./features/map/elements/index.js";
import { toggleFeature } from "./features/map/model/index.js";
import * as MapModel from "./features/map/model/index.js";
import * as MapView from "./features/map/view/index.js";
import * as LinksView from "./features/links/view/index.js";
import type { Point } from "./features/links/view/plugin/system.draw-links/type.point.js";
import { crossingsOf } from "./features/links/view/plugin/system.draw-links/function.crossings-of.js";
import { netOf } from "./features/links/view/plugin/system.draw-links/function.net-of.js";

const plugins: readonly Plugin<typeof root>[] = [MapModel.plugin, MapView.plugin, LinksView.plugin];

const frame = (): Promise<void> => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

const entityOf = System.create({ readonly: true, lookup: { byId: { index: byNodeId } } }, ({ lookup }) => (id: string): Entity | undefined => lookup.byId(id)?.entity);

/** The maps timed: each app's as it loads, and the todo sample's with its todos' sub-features expanded. */
const views: readonly { readonly name: string; readonly app: string; readonly change?: (world: World) => Promise<void> }[] = [
    { name: "todo", app: "ecs-todo-vanillajs" },
    {
        name: "todo, expanded", app: "ecs-todo-vanillajs", change: async world => {
            const entity = (await world.run(entityOf))("folder:features/todos");
            if (entity !== undefined) await world.run(toggleFeature, { entity });
        },
    },
    { name: "particles", app: "ecs-particles-webgpu" },
    { name: "voxel", app: "ecs-voxel-editor" },
    { name: "viewer", app: "ecs-architecture-viewer" },
];

/** How many times each map is timed; the median of each phase is reported. */
const runs = 5;

/** The time each phase of drawing the links took, summed over its passes, and how many passes it had. */
const phasesOf = (): Map<string, { readonly ms: number; readonly count: number }> => {
    const phases = new Map<string, { ms: number; count: number }>();
    for (const entry of performance.getEntriesByType("measure")) {
        if (!entry.name.startsWith("links: ")) continue;
        const phase = phases.get(entry.name) ?? { ms: 0, count: 0 };
        phase.ms += entry.duration;
        phase.count++;
        phases.set(entry.name, phase);
    }
    return phases;
};

/** A path's corners: its ends and where it turns, as drawn, each once. */
const cornersOf = (points: readonly Point[]): Point[] => {
    const distinct = points.filter((point, at) => at === 0 || point.x !== points[at - 1]?.x || point.y !== points[at - 1]?.y);
    return distinct.filter((point, at) => {
        const before = distinct[at - 1], after = distinct[at + 1];
        return before === undefined || after === undefined || !((before.x === point.x && point.x === after.x) || (before.y === point.y && point.y === after.y));
    });
};

/** A checksum of the links drawn, which changes where any route does. */
const checksumOf = (text: string): string => {
    let hash = 0x811c9dc5;
    for (let at = 0; at < text.length; at++) hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193);
    return (hash >>> 0).toString(16);
};

const median = (values: readonly number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

// Run by `pnpm run bench`: times each phase of drawing each map's links, as it loads and as its first open module folds.
describe.skipIf(!inject("bench"))("drawLinks' performance", () => {
    it("times each phase", { timeout: 600000 }, async () => {
        const rows: string[] = [];
        for (const view of views) {
            const text = inject("documents")[view.app];
            if (text === undefined) throw new Error(`No document of ${view.app}.`);
            // The document `ecs-architecture map --json` wrote.
            const document: ArchitectureDocument = JSON.parse(text);
            const samples = new Map<string, number[]>(), sums = new Set<string>();
            const sample = (key: string, ms: number): void => void samples.set(key, [...samples.get(key) ?? [], ms]);
            for (let run = 0; run < runs; run++) {
                await using map = await mapWith(document, plugins);
                await frame();
                if (view.change !== undefined) await view.change(map.world);
                await frame();
                performance.clearMeasures();
                // Drawn again from scratch, as the layout changes.
                const folder = [...globalThis.document.querySelectorAll("map-folder")].find(each => each instanceof MapFolder && each.variant === "module" && each.open);
                if (!(folder instanceof MapFolder)) throw new Error(`No open module in ${view.name}.`);
                folder.summary.click();
                await frame();
                let total = 0;
                for (const [name, { ms, count }] of phasesOf()) {
                    sample(`${name} ×${count}`, ms);
                    total += ms;
                }
                sample("total", total);
                const links = globalThis.document.querySelector("map-links")?.links ?? [];
                sums.add(`${checksumOf(JSON.stringify(links.map(link => cornersOf(link.points))))}, ${crossingsOf(links.map(link => ({ points: link.points, net: netOf(link) })))} crossings`);
            }
            rows.push(`${view.name} (routes ${[...sums].join(" ")}): ${[...samples].map(([name, values]) => `${name.replace("links: ", "")} ${median(values).toFixed(1)}`).join(", ")}`);
        }
        console.log(`drawLinks, ms, median of ${runs}:\n${rows.join("\n")}`);
    });
});
