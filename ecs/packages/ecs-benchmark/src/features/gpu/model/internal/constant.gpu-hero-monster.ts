// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Archetype } from "@adobe/ecs";
import { damage, health, player, position, velocity } from "../../../../model/index.js";
import { gpuData } from "../component.gpu-data.js";
import { gpuSprite } from "../component.gpu-sprite.js";

/** `HeroMonster` with the GPU lane's data. */
export const GpuHeroMonster = [position, velocity, gpuData, player, health, damage, gpuSprite] as const satisfies Archetype;
