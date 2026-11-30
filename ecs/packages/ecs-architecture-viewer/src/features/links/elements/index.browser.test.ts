// © 2026 Adobe. MIT License. See /LICENSE for details.
import "../../main/view/viewer.css";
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
        { points: [{ x: 0, y: 10 }, { x: 200, y: 10 }], kind: "read", violation: false, groups: ["a", "b"], labels: ["bindRows reads done"] },
        { points: [{ x: 0, y: 14 }, { x: 200, y: 14 }], kind: "write", violation: true, groups: ["a", "c"], labels: ["toggleTodo writes done", "bindRows reads done"] },
        { points: [{ x: 0, y: 200 }, { x: 100, y: 200 }, { x: 100, y: 250 }], kind: "runs", violation: false, groups: ["d"], labels: ["todos view todo-add listener calls addTodo"] },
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

    it("draws the hot groups' links in front, and the link at the pointer over them", () => {
        const links = layer();
        links.hot = ["a"];
        expect(links.front).toEqual([0, 1]);
        expect(links.querySelectorAll("svg.front > g.hot")).toHaveLength(2);
        links.hot = ["d"];
        expect(links.front).toEqual([2]);
        links.hot = ["c", "d"];
        expect(links.front).toEqual([1, 2]);
        const back = links.querySelector("svg.links");
        const box = back?.getBoundingClientRect() ?? new DOMRect();
        back?.dispatchEvent(new MouseEvent("mousemove", { clientX: box.left + 100, clientY: box.top + 11 }));
        expect(links.front).toEqual([1, 2, 0]);
        back?.dispatchEvent(new MouseEvent("mouseleave"));
        expect(links.front).toEqual([1, 2]);
        links.hot = [];
        expect(links.querySelectorAll("svg.front > g")).toHaveLength(0);
    });

    it("draws in front only the link nearest the pointer while it's on a link, the topmost of equally near ones", () => {
        const links = layer();
        const back = links.querySelector("svg.links");
        const box = back?.getBoundingClientRect() ?? new DOMRect();
        back?.dispatchEvent(new MouseEvent("mousemove", { clientX: box.left + 100, clientY: box.top + 11 }));
        expect(links.front).toEqual([0]);
        back?.dispatchEvent(new MouseEvent("mousemove", { clientX: box.left + 100, clientY: box.top + 13 }));
        expect(links.front).toEqual([1]);
        back?.dispatchEvent(new MouseEvent("mousemove", { clientX: box.left + 100, clientY: box.top + 12 }));
        expect(links.front).toEqual([1]);
        back?.dispatchEvent(new MouseEvent("mousemove", { clientX: box.left + 103, clientY: box.top + 225 }));
        expect(links.front).toEqual([2]);
        back?.dispatchEvent(new MouseEvent("mouseleave"));
        expect(links.front).toEqual([]);
    });

    it("leaves the links in front as they are while locked: no link at the pointer or port brought forward, a tip only for a hot one", async () => {
        const links = layer();
        links.hot = ["d"];
        const back = links.querySelector("svg.links");
        const tip = links.querySelector<HTMLElement>(".link-tip");
        const box = back?.getBoundingClientRect() ?? new DOMRect();
        back?.dispatchEvent(new MouseEvent("mousemove", { clientX: box.left + 100, clientY: box.top + 11 }));
        expect(links.front).toEqual([2, 0]);
        links.locked = true;
        expect(links.front).toEqual([2]);
        back?.dispatchEvent(new MouseEvent("mousemove", { clientX: box.left + 100, clientY: box.top + 13 }));
        await new Promise(resolve => setTimeout(resolve, 150));
        expect(links.front).toEqual([2]);
        expect(tip?.hidden).toBe(true);
        // A hot link still shows its tip.
        back?.dispatchEvent(new MouseEvent("mousemove", { clientX: box.left + 103, clientY: box.top + 225 }));
        await new Promise(resolve => setTimeout(resolve, 150));
        expect(links.front).toEqual([2]);
        expect(tip?.hidden).toBe(false);
        expect(tip?.textContent).toBe("todos view todo-add listener calls addTodo");
        back?.dispatchEvent(new MouseEvent("mousemove", { clientX: box.left + 100, clientY: box.top + 13 }));
        expect(tip?.hidden).toBe(true);
        links.locked = false;
        back?.dispatchEvent(new MouseEvent("mousemove", { clientX: box.left + 100, clientY: box.top + 13 }));
        expect(links.front).toEqual([2, 1]);
    });

    it("lists what the link at the pointer is, each once, beside it a moment after, until it leaves them", async () => {
        const links = layer();
        const back = links.querySelector("svg.links");
        const tip = links.querySelector<HTMLElement>(".link-tip");
        const box = back?.getBoundingClientRect() ?? new DOMRect();
        const wait = (milliseconds: number): Promise<void> => new Promise(resolve => setTimeout(resolve, milliseconds));
        back?.dispatchEvent(new MouseEvent("mousemove", { clientX: box.left + 100, clientY: box.top + 225 }));
        expect(tip?.hidden).toBe(true);
        await wait(150);
        expect(tip?.hidden).toBe(false);
        expect(tip?.textContent).toBe("todos view todo-add listener calls addTodo");
        expect(tip?.getBoundingClientRect().left).toBeGreaterThan(box.left + 100);
        const style = getComputedStyle(tip ?? document.body);
        expect(Number(style.opacity)).toBeCloseTo(0.88);
        expect(style.pointerEvents).toBe("none");
        // The nearest link alone, each of its connections once, one to a line, at once while the tip shows.
        back?.dispatchEvent(new MouseEvent("mousemove", { clientX: box.left + 100, clientY: box.top + 13 }));
        expect(tip?.textContent).toBe("toggleTodo writes done\nbindRows reads done");
        back?.dispatchEvent(new MouseEvent("mouseleave"));
        expect(tip?.hidden).toBe(true);
    });
});
