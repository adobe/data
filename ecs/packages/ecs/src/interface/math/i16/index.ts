// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Schema } from "../../schema/schema.js";
import type { schema } from "./schema.js";

/**
 * Integers in [-2^15, 2^15), stored in two bytes on the CPU and widened to 32 bits in a "storage" layout. A value outside its range
 * is stored wrapped, as a typed array stores it.
 */
export type I16 = Schema.Type<typeof schema>;

export * as I16 from "./public.js";
