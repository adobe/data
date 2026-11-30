// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Plugin } from '@adobe/ecs';
import { Frame } from '@adobe/ecs-gpu';
import { aim } from './plugin/system.aim.js';
import { draw } from './plugin/system.draw.js';

/** Every frame: the cameras aimed, then every view drawn into and the surfaces presented. */
export const plugin: Plugin = { systems: [aim, Frame.systems, draw] };
