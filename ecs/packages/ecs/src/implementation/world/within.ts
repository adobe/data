// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * The sorted components an entity with sorted `components` keeps: each declared within a host only while its host is
 * kept. `hosts[id]` is the host of a component declared within one, or -1; registration rejects cycles.
 */
export const keptWithin = (components: readonly number[], hosts: readonly number[]): number[] => {
    const kept = (id: number): boolean => {
        const host = hosts[id] ?? -1;
        return host < 0 || (components.includes(host) && kept(host));
    };
    return components.filter(kept);
};
