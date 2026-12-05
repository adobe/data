// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type Entity, System } from "@adobe/ecs";
import { defaultPosition, defaultVelocity, position, velocity } from "../../../model/index.js";
import { Minimal } from "./internal/archetype.minimal.js";
import { listedEntities } from "./internal/resource.listed-entities.js";

/** `BM_ChangedComponents`' entities: `createMinimal` `count` times, each listed in order. */
export const createListedEntities: System<{ readonly count: number }> = System.create({}, ({ commands, resources }, input: { readonly count: number }) => {
    const createMinimal = commands.spawn(Minimal, { [position]: defaultPosition, [velocity]: defaultVelocity });
    const entities: Entity[] = [];
    for (let i = 0; i < input.count; i++) entities.push(createMinimal());
    resources[listedEntities] = entities;
});
