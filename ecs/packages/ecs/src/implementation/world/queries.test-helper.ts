// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Query, type F32 } from "../../index.js";

export const mass = Symbol("queriesTest/mass");
export const speed = Symbol("queriesTest/speed");
export const side = Symbol("queriesTest/side");
export const parked = Symbol("queriesTest/parked");

declare module "@adobe/ecs" {
    interface Components {
        [mass]: { type: F32 };
        [speed]: { type: F32 };
        [side]: { type: "left" | "right"; shared: true };
        [parked]: { type: true };
    }
}

/** A module that only declares components and queries, as the build reads them from the modules that use them. */
export const Moving = Query.create({ with: [mass, speed], not: [parked] });
export const Left = Query.create({ where: { [side]: "left" } });
export const MovingLeft = Query.and(Moving, Left);
