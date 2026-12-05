// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Schema } from "@adobe/ecs";

/** `SpriteComponent` for the GPU lane: laid out for GPU storage, its byte a word. */
export const gpuSprite = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [gpuSprite]: {
            type: Schema.Type<{
                type: "object";
                properties: { character: { type: "integer"; minimum: 0; maximum: 255 } };
                layout: "storage";
            }>;
        };
    }
}
