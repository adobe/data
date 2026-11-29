// © 2026 Adobe. MIT License. See /LICENSE for details.
import { afterEach, describe, expect, it } from "vitest";
import { define } from "../../../view/index.js";
import { linksElements } from "./index.js";

define(linksElements);

afterEach(() => {
    document.body.replaceChildren();
});

const layer = (): HTMLElementTagNameMap["map-links"] => {
    const element = document.body.appendChild(document.createElement("map-links"));
    element.style.cssText = "position: absolute; top: 0; left: 0";
    element.width = 400;
    element.height = 300;
    element.links = [
        { points: [{ x: 0, y: 10 }, { x: 200, y: 10 }], kind: "read", violation: false, groups: ["a", "b"] },
        { points: [{ x: 0, y: 14 }, { x: 200, y: 14 }], kind: "write", violation: true, groups: ["a", "c"] },
        { points: [{ x: 0, y: 200 }, { x: 100, y: 200 }, { x: 100, y: 250 }], kind: "runs", violation: false, groups: ["d"] },
    ];
    return element;
};

describe("map-links", () => {
    it("draws each link by its kind, a violation marked", () => {
        const links = layer();
        const groups = [...links.querySelectorAll("svg.links:not(.front) > g")];
        expect(groups.map(group => group.getAttribute("class"))).toEqual(["read", "write violation", "runs"]);
        expect(groups[2]?.querySelector(".line")?.getAttribute("d")).toBe("M0 200 L96 200 Q100 200 100 204 L100 250");
        expect(links.querySelector("svg")?.getAttribute("width")).toBe("400");
    });

    it("draws the hot group's links in front", () => {
        const links = layer();
        links.hot = "a";
        expect(links.front).toEqual([0, 1]);
        expect(links.querySelectorAll("svg.front > g.hot")).toHaveLength(2);
        links.hot = "d";
        expect(links.front).toEqual([2]);
        links.hot = null;
        expect(links.querySelectorAll("svg.front > g")).toHaveLength(0);
    });

    it("draws in front every link stacked near the pointer while it's on a link", () => {
        const links = layer();
        const back = links.querySelector("svg.links");
        const box = back?.getBoundingClientRect() ?? new DOMRect();
        back?.dispatchEvent(new MouseEvent("mousemove", { clientX: box.left + 100, clientY: box.top + 12 }));
        expect(links.front).toEqual([0, 1]);
        back?.dispatchEvent(new MouseEvent("mouseleave"));
        expect(links.front).toEqual([]);
    });
});
