// © 2026 Adobe. MIT License. See /LICENSE for details.
import type { ArchitectureDocument } from "@adobe/ecs-architecture";

/** Whether a value read from outside, as JSON or a script's global, is a document of the format the viewer reads. */
export const isArchitectureDocument = (value: unknown): value is ArchitectureDocument =>
    typeof value === "object" && value !== null
    && Reflect.get(value, "format") === 1
    && typeof Reflect.get(value, "name") === "string"
    && typeof Reflect.get(value, "root") === "string"
    && typeof Reflect.get(value, "nodes") === "object" && Reflect.get(value, "nodes") !== null;
