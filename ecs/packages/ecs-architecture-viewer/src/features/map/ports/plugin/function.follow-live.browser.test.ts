// © 2026 Adobe. MIT License. See /LICENSE for details.
import { afterEach, describe, expect, it, vi } from "vitest";
import { followLive } from "./function.follow-live.js";

/** An event source the test sends messages through. */
class Source extends EventTarget {
    static opened: Source[] = [];
    closed = false;
    constructor(readonly url: string) {
        super();
        Source.opened.push(this);
    }
    close(): void {
        this.closed = true;
    }
}

afterEach(() => {
    vi.unstubAllGlobals();
    Source.opened = [];
});

describe("followLive", () => {
    it("calls back on each change the server sends, until stopped", () => {
        vi.stubGlobal("EventSource", Source);
        let changes = 0;
        const stop = followLive("/architecture/events", () => changes++);
        const [source] = Source.opened;
        expect(source?.url).toBe("/architecture/events");
        source?.dispatchEvent(new MessageEvent("message", { data: "change" }));
        expect(changes).toBe(1);
        stop();
        expect(source?.closed).toBe(true);
    });
});
