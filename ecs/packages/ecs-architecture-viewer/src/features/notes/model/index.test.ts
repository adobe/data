// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { Entity, System, workers, World } from "@adobe/ecs";
import { byNodeId, loadDocument, mapDocumentOf } from "../../../model/index.js";
import { todosDocument } from "../../../test/documents/model/index.js";
import { pin, pinned } from "./index.js";

describe("pin", () => {
    it("pins a node, unpins it pinned again, and pins none for none", async () => {
        await using world = World.create({ [workers]: 0 });
        await world.run(loadDocument, { document: mapDocumentOf(todosDocument) });
        const [done, label] = await world.run(System.create({ readonly: true, lookup: { byId: { index: byNodeId } } }, ({ lookup }) =>
            ["done", "label"].map(name => lookup.byId(`component:features/todos/model/component.${name}.ts#${name}`)?.entity ?? Entity.none)));
        const shown = System.create({ readonly: true }, ({ resources }) => resources[pinned]);
        if (done === undefined || label === undefined) throw new Error("No nodes.");
        await world.run(pin, { entity: done });
        expect(await world.run(shown)).toBe(done);
        await world.run(pin, { entity: label });
        expect(await world.run(shown)).toBe(label);
        await world.run(pin, { entity: label });
        expect(await world.run(shown)).toBe(null);
        await world.run(pin, { entity: done });
        await world.run(pin, { entity: Entity.none });
        expect(await world.run(shown)).toBe(null);
    });
});
