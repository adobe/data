// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * Calls `changed` on each message of the server-sent events at `url`, which a dev server sends when the document it
 * serves changes; returns what stops listening.
 */
export const followLive = (url: string, changed: () => void): (() => void) => {
    const source = new EventSource(url);
    source.addEventListener("message", changed);
    return () => source.close();
};
