// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { Schema } from "../../schema/schema.js";

export const schema = { type: "integer", minimum: 0, maximum: 65535 } as const satisfies Schema;
