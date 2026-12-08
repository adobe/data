// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Entity, System } from "@adobe/ecs";
import { named } from "./named.js";

/** The model of a name, or none. */
export const find: System<{ readonly name: string }, Entity> = System.create({
    lookup: { models: { index: named } },
}, ({ lookup }, input: { readonly name: string }) => lookup.models(input.name)?.entity ?? Entity.none);
