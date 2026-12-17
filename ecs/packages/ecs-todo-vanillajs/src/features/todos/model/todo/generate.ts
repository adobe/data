// © 2026 Adobe. MIT License. See /LICENSE for details.
import { System } from "@adobe/ecs";
import { components } from "./components.js";
import { generatedLabel } from "./generate/function.generated-label.js";
import { orderAfter } from "./internal/function.order-after.js";
import { orderStep } from "./internal/constant.order-step.js";
import { ordered } from "./ordered.js";
import { done } from "./persistent.component.done.js";
import { label } from "./persistent.component.label.js";
import { order } from "./persistent.component.order.js";

/** Adds `count` todos with generated labels at the end of the list. */
export const generate: System<{ readonly count: number }> = System.create({
    lookup: { ordered: { index: ordered } },
}, ({ lookup, commands }, input: { readonly count: number }) => {
    const all = lookup.ordered();
    const first = orderAfter(all);
    const spawn = commands.spawn(components);
    for (let i = 0; i < input.count; i++) spawn({ [label]: generatedLabel(all.length + i), [done]: false, [order]: first + i * orderStep });
});
