// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Schema } from "../../schema/schema.js";

export const schema = { type: "integer", minimum: -32768, maximum: 32767 } as const satisfies Schema;
