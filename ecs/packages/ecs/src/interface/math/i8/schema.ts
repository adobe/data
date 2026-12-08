// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Schema } from "../../schema/schema.js";

export const schema = { type: "integer", minimum: -128, maximum: 127 } as const satisfies Schema;
