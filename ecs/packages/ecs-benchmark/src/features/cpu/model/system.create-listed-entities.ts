// © 2026 Adobe. MIT License. See /LICENSE for details.
import { type Entity, System } from "@adobe/ecs";
import { defaultPosition, defaultVelocity, position, velocity } from "../../../model/index.js";
import { Minimal } from "./internal/archetype.minimal.js";

/** `createEntitiesWithMinimalComponents`: `createMinimal` `count` times, returning the entities in order. */
export const createListedEntities: System<{ readonly count: number }, readonly Entity[]> = System.create({}, ({ commands }, input: { readonly count: number }) => {
    const entities: Entity[] = [];
    const createMinimal = commands.spawn(Minimal, { [position]: defaultPosition, [velocity]: defaultVelocity });
    for (let i = 0; i < input.count; i++) entities.push(createMinimal());
    return entities;
});
