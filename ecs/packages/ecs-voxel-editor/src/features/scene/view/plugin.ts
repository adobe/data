// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Plugin } from "@adobe/ecs";
import { Frame, Surface, Target } from "@adobe/ecs-gpu";
import { root } from "../../../view/index.js";
import { addSlots } from "./plugin/system.add-slots.js";
import { aimView } from "./plugin/system.aim-view.js";
import { bindDrawList } from "./plugin/system.bind-draw-list.js";
import { bindMaterialTable } from "./plugin/system.bind-material-table.js";
import { refreshMaterialTable } from "./plugin/system.refresh-material-table.js";
import { drawScene } from "./plugin/system.draw-scene.js";
import { drawSelection } from "./plugin/system.draw-selection.js";
import { spawnView } from "./plugin/system.spawn-view.js";
import { updateSlots } from "./plugin/system.update-slots.js";

/**
 * The scene, drawn with WebGPU on the page's `canvas.scene` within the app's root, in a world with a `gpuDevice`: the
 * canvas moved to a surface the world presents to, sized as it's laid out, with a view of the whole of it aimed through
 * the camera, drawn each frame the world ticks.
 */
export const plugin: Plugin<typeof root> = {
    systems: [bindMaterialTable, refreshMaterialTable, addSlots, updateSlots, bindDrawList, aimView, Frame.systems, drawScene, drawSelection],
    connect: (world, { [root]: page }) => {
        const canvas = page.querySelector<HTMLCanvasElement>("canvas.scene");
        if (canvas === null) return () => {};
        let stop = (): void => {};
        let stopped = false;
        const attach = async (): Promise<void> => {
            const width = Math.max(1, Math.round(canvas.clientWidth * devicePixelRatio));
            const height = Math.max(1, Math.round(canvas.clientHeight * devicePixelRatio));
            const target: Target.Options = { ...Target.Options.default, sampleCount: 4, clear: [0, 0, 0, 1] };
            const surface = await world.run(Surface.attach, { canvas: canvas.transferControlToOffscreen(), width, height, target });
            if (stopped) return;
            stop = Surface.observe(canvas, world, surface);
            await world.run(spawnView, { surface });
        };
        attach().catch(reportError);
        return () => {
            stopped = true;
            stop();
        };
    },
};
