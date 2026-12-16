// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Index } from "@adobe/ecs";
import { components } from "./components.js";
import { instanceOf } from "../component.instance-of.js";

/** The instances placing a model, wherever they are: `lookup(model)`. */
export const of = Index.create({ key: [instanceOf], with: [...components] });
