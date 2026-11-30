// © 2026 Adobe. MIT License. See /LICENSE for details.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { first, samples } from "./samples.ts";

it("the sample browser has a tab for each sample package beside it, titled as its page", () => {
    const page = readFileSync(new URL("index.html", import.meta.url), "utf8");
    const tabs = [...page.matchAll(/<a href="#([^"]+)"(?: data-map)?>([^<]+)<\/a>/g)].map(([, name, title]) => ({ name, title }));
    const found = samples().map(({ name, title }) => ({ name, title }));
    expect(found.length).toBeGreaterThan(0);
    expect(tabs).toEqual(found);
    expect(tabs[0]?.name).toBe(first);
});

it("builds after every sample, which its build reads the sources of, by naming each a devDependency", () => {
    const manifest: unknown = JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8"));
    const dev: unknown = Reflect.get(Object(manifest), "devDependencies");
    for (const { name } of samples()) expect(Reflect.get(Object(dev), name)).toBe("workspace:*");
});

it("marks the tabs of the samples publishing an architecture map, and only those", () => {
    const page = readFileSync(new URL("index.html", import.meta.url), "utf8");
    const marked = [...page.matchAll(/<a href="#([^"]+)" data-map>/g)].map(([, name]) => name).sort();
    const publishing = samples().map(({ name }) => name).filter(name => {
        const manifest: unknown = JSON.parse(readFileSync(new URL(`../${name}/package.json`, import.meta.url), "utf8"));
        const pages: unknown = Reflect.get(Object(manifest), "pages");
        return Array.isArray(pages) && pages.some(entry => String(Reflect.get(Object(entry), "to")).endsWith(`/${name}/architecture`));
    }).sort();
    expect(marked).toEqual(publishing);
});
