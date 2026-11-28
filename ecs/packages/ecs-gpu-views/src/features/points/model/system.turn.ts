// © 2026 Adobe. MIT License. See /LICENSE for details.
import { clock, Query, System } from '@adobe/ecs';
import { place } from './component.place.js';
import { spin } from './internal/component.spin.js';

/** Turns each point around the vertical axis, in a kernel on the GPU. */
export const turn: System = System.create({ kernel: "gpu", components: { query: Query.create({ with: [place, spin] }) } }, (row, { resources }) => {
    const angle = row[spin] * resources[clock].delta / 1000;
    const [x, y, z] = row[place];
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    row[place] = [x * cos - z * sin, y, x * sin + z * cos];
});
