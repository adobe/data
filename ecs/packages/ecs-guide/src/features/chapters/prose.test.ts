// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, expect, it } from "vitest";
import { chapters } from "../../content/guide.js";
import { renderProse } from "./prose.js";

describe("renderProse", () => {
    it("opens links out of the guide in the top window", () => {
        expect(renderProse("[ecs-benchmark](https://example.com/a)")).toContain('<a href="https://example.com/a" target="_top">');
    });

    it("leaves links within the guide in the page", () => {
        const html = renderProse("[Reductions](reductions.md) and [spawns](entities.ts#L4-L9)");
        expect(html).not.toContain("target=");
    });

    it("gives every chapter's links out of the guide target=\"_top\"", () => {
        for (const chapter of chapters) {
            const html = renderProse(chapter.prose);
            const external = html.match(/<a href="https?:[^>]*>/g) ?? [];
            for (const link of external) expect(link, chapter.slug).toContain('target="_top"');
        }
    });
});
