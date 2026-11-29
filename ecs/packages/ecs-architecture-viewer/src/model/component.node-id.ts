// © 2026 Adobe. MIT License. See /LICENSE for details.

/** A node's id in its document: `<kind>:<where>`, as `@adobe/ecs-architecture` gives it. */
export const nodeId = Symbol();

declare module "@adobe/ecs" {
    interface Components {
        [nodeId]: { type: string };
    }
}
