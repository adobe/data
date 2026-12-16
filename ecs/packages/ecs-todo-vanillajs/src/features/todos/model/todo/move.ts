// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Entity, System } from "@adobe/ecs";
import { orderStep } from "./internal/constant.order-step.js";
import { ordered } from "./ordered.js";
import { order } from "./persistent.component.order.js";
import { todo } from "./persistent.component.todo.js";

/**
 * Moves a todo to just before `before`, or to the end for `Entity.none`, by giving it an integer order in `[0, 2^50)`
 * between its new neighbours'. When no integer lies between them, only the smallest aligned dyadic range around the
 * insertion point whose density is under threshold is renumbered evenly, giving amortized O(log n) writes per move.
 */
export const move: System<{ readonly entity: Entity; readonly before: Entity }> = System.create({
    lookup: { todos: { with: [order, todo] }, ordered: { index: ordered } },
}, ({ lookup, commands }, input: { readonly entity: Entity; readonly before: Entity }) => {
    const { entity, before } = input;
    const moving = lookup.todos(entity);
    if (entity === before || moving === null) return;
    const next = before === Entity.none ? null : lookup.todos(before);
    if (before !== Entity.none && next === null) return;
    const earlier = next === null ? lookup.ordered() : lookup.ordered({ "<": next[order] });
    if (earlier.length > 0 && earlier.at(earlier.length - 1).entity === entity) return;

    const placed = between(earlier.length === 0 ? null : earlier.at(earlier.length - 1)[order], next === null ? null : next[order]);
    if (placed !== null) {
        commands.add(entity, order, placed);
        return;
    }

    // Gap exhausted: climb aligned dyadic ranges [base, base + 2^height) until density <= densityDecay^height.
    const anchor = next === null ? (earlier.length === 0 ? 0 : earlier.at(earlier.length - 1)[order]) : next[order];
    const current = moving[order];
    let base = 0;
    let width = universe;
    let range = lookup.ordered();
    let count = range.length;
    for (let height = 1; height <= orderBits; height++) {
        width = 2 ** height;
        base = Math.floor(anchor / width) * width;
        const end = base + width;
        range = lookup.ordered({ ">=": base, "<": end });
        const inside = current >= base && current < end;
        count = range.length + (inside ? 0 : 1);
        if (count <= width * (densityDecay ** height) || height === orderBits) break;
    }

    const quotient = Math.floor(width / count);
    const remainder = width % count;
    let slot = 0;
    const assign = (target: Entity, existing: number | null): void => {
        const nextOrder = base + slot * quotient + Math.floor((slot * remainder) / count);
        slot += 1;
        if (existing !== nextOrder) commands.add(target, order, nextOrder);
    };

    for (let i = 0; i < range.length; i++) {
        const row = range.at(i);
        if (row.entity === entity) continue;
        if (row.entity === before) assign(entity, null);
        assign(row.entity, row[order]);
    }
    if (next === null) assign(entity, null);
});

/** Width of the integer order space `[0, 2^50)`: exact in IEEE 754 f64 with room for hundreds of millions of todos. */
const orderBits = 50;
const universe = 2 ** orderBits;

/** Maximum allowed density halves less steeply than width doubles: `density(h) = densityDecay^h` yields O(log n) amortized rewrites. */
const densityDecay = 0.75;

/** An integer order strictly between `low` and `high` (each null when unbounded on that side), or null when no gap exists. */
const between = (low: number | null, high: number | null): number | null => {
    if (low === null && high === null) return orderStep;
    if (high === null) {
        const start = low ?? 0;
        const candidate = start + orderStep < universe ? start + orderStep : start + Math.floor((universe - start) / 2);
        return candidate > start && candidate < universe ? candidate : null;
    }
    if (low === null) {
        const candidate = high >= orderStep ? high - orderStep : Math.floor(high / 2);
        return candidate >= 0 && candidate < high ? candidate : null;
    }
    const middle = low + Math.floor((high - low) / 2);
    return middle > low && middle < high ? middle : null;
};
