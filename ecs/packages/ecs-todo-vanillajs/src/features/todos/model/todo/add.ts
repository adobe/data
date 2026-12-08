// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { done } from "../persistent.component.done.js";
import { label } from "../persistent.component.label.js";
import { order } from "../persistent.component.order.js";
import { components } from "./components.js";
import { orderAfter } from "./internal/function.order-after.js";
import { ordered } from "./ordered.js";

/** Adds a todo at the end of the list, with its label trimmed; a blank label adds nothing. */
export const add: System<{ readonly label: string }> = System.create({
    lookup: { ordered: { index: ordered } },
}, ({ lookup, commands }, input: { readonly label: string }) => {
    const trimmed = input.label.trim();
    if (trimmed === "") return;
    commands.spawn(components)({ [label]: trimmed, [done]: false, [order]: orderAfter(lookup.ordered()) });
});
