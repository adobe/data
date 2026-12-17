// © 2026 Adobe. MIT License. See /LICENSE for details.
import { order } from "../persistent.component.order.js";
import { orderStep } from "./constant.order-step.js";

/** The order just after the last of `ordered`'s todos, as a lookup through it gives them: `orderStep` for none. */
export const orderAfter = (todos: { readonly length: number; readonly at: (index: number) => { readonly [order]: number } }): number =>
    todos.length === 0 ? orderStep : todos.at(todos.length - 1)[order] + orderStep;
