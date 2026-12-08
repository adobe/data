// © 2026 Adobe. MIT License. See /LICENSE for details.
import { expect, it } from "vitest";
import readme from "../../../../README.md?raw";
import { chaptersOf, linesLink, linesOf, slugOf } from "./chapters.js";
import { packages } from "virtual:guide-packages";
import { asConsumer, chapters, chapterAt } from "./guide.js";

/** Every package's chapters' prose, as the guide reads it. */
const prose: readonly string[] = packages.flatMap(item => item.prose.map(file => file.source));

it("gives a chapter for the overview, Setup and each chapter the index lists, each with its files and what they print, and one for any chapter the repository's README links", () => {
    const packages = [...new Set(chapters.map(chapter => chapter.package))];
    expect(new Set(chapters.map(chapter => chapter.slug)).size).toBe(chapters.length);
    // The first package's chapters are in the parts its index gives; each later package's, in one titled by its name.
    for (const later of packages.slice(1)) expect(chapters.filter(chapter => chapter.package === later).every(chapter => chapter.part === later)).toBe(true);
    expect(packages.length).toBeGreaterThan(1);
    const linked = [...readme.matchAll(/\]\(ecs\/samples\/#ecs-guide\/([^)]+)\)/g)].map(([, slug]) => slug);
    for (const slug of linked) expect(chapters.map(chapter => chapter.slug)).toContain(slug);
    expect(chapters[0]).toMatchObject({ slug: "overview", title: "Overview", part: "", files: [], expected: "" });
    expect(chapters[1]).toMatchObject({ slug: "setup", title: "Setup", part: "", files: [], expected: "" });
    expect(chapters[2]).toMatchObject({ slug: "keys-and-declarations", title: "Keys and declarations", part: "", expected: "score 15\n" });
    expect(chapters[2]?.files.map(file => file.name)).toEqual(["keys.ts"]);
    expect(chapterAt("resources")).toMatchObject({ slug: "resources", title: "Resources", part: "Basics" });
    expect(chapterAt("threads")).toMatchObject({ slug: "threads", title: "Threads", part: "Advanced" });
    expect(chapterAt("shared-components-and-where")).toMatchObject({ slug: "shared-components-and-where", title: "Shared components and where", part: "Advanced" });
    expect(chapterAt("animating-elements")).toMatchObject({ slug: "animating-elements", title: "Animating elements", part: "UI" });
    expect(chapterAt("drawing-on-a-canvas")).toMatchObject({ slug: "drawing-on-a-canvas", title: "Drawing on a canvas", part: "UI" });
    expect(chapterAt("traits-within-and-references")?.files.map(file => file.name)).toEqual(["traits.ts", "traits.type-test.ts"]);
    expect(chapterAt("reductions")?.expected).toBe("3 weigh 10, at most 5\n");
    for (const chapter of chapters) expect(chapter.prose).not.toBe("");
    expect(chapters.filter(chapter => chapter.files.length === 0).map(chapter => chapter.slug)).toEqual(["overview", "setup", "performance"]);
    for (const chapter of chapters.filter(chapter => chapter.files.length > 0)) {
        expect(chapter.expected).not.toBe("");
        // A chapter's files are named as its prose is in its own package.
        const stems = new Set(chapter.files.map(file => file.name.split(".")[0]));
        expect(stems.size).toBe(1);
    }
});

it("gives each chapter's prose under its title, its links to a program's lines showing them in the editor and its links to chapters their addresses", () => {
    const resources = chapterAt("resources")?.prose ?? "";
    expect(resources.startsWith("# ")).toBe(false);
    expect(resources).toContain("](#resources/resources.ts/L14-L23 \"Lines 14–23 of resources.ts, in the editor\")");
    expect(resources).toContain("](#resources/resources.ts/L30-L30 \"Line 30 of resources.ts, in the editor\")");
    expect(resources).toContain("](#reductions)");
    expect(resources).not.toMatch(/\]\([\w-]+\.(ts|md)/);
    const shown = chapters.reduce((count, chapter) => count + [...chapter.prose.matchAll(/\]\(#[^)\s]+\/L\d+-L\d+ "/g)].length, 0);
    expect(shown).toBe(prose.reduce((count, text) => count + [...text.matchAll(/\]\([^)#\s]+\.ts#L\d+/g)].length, 0));
});

it("reads a lines address back, and slugs headings as GitHub does", () => {
    const lines = { file: "systems.ts", from: 28, to: 58 };
    expect(linesOf(linesLink("systems", lines))).toEqual({ slug: "systems", lines });
    expect(linesOf("#systems")).toBeNull();
    expect(slugOf("Traits, within and references")).toBe("traits-within-and-references");
    const index = "# Guide\n\n- [Setup](setup.md)\n\n## Basics\n\n- [One](one.md)\n";
    const prose = [{ name: "setup.md", source: "# Setup\n\nSee [one](one.md).\n" }, { name: "one.md", source: "# One\n\n[Two lines](one.ts#L2-L3).\n" }];
    expect(chaptersOf({ package: "first", part: null }, index, prose, [{ name: "one.ts", source: "" }], [{ name: "one.out", source: "a\n" }])).toEqual([
        { package: "first", slug: "setup", title: "Setup", part: "", prose: "See [one](#one).", files: [], expected: "" },
        { package: "first", slug: "one", title: "One", part: "Basics", prose: "[Two lines](#one/one.ts/L2-L3 \"Lines 2–3 of one.ts, in the editor\").", files: [{ name: "one.ts", source: "" }], expected: "a\n" },
    ]);
    // A later package's chapters are in one part titled by its name.
    expect(chaptersOf({ package: "later", part: "later" }, "- [One](one.md)\n", prose.slice(1), []).map(chapter => [chapter.slug, chapter.part]))
        .toEqual([["one", "later"]]);
});

it("shows each file importing the package as a consumer does, line for line as the guide has it", () => {
    for (const file of chapters.flatMap(chapter => chapter.files)) {
        expect(file.source).not.toContain("../index.js");
        expect(file.source.split("\n").length).toBe(asConsumer(file.source, "package").split("\n").length);
    }
    expect(chapterAt("systems")?.files[0]?.source).toContain(`import { System, Vec3, World } from "@adobe/ecs";`);
});
