// © 2026 Adobe. MIT License. See /LICENSE for details.

/** The radius of a path's rounded corners, or less where a stretch is shorter than twice it. */
const radius = 4;

/** An SVG path through points at 90 degrees to each other, its corners rounded; points on a straight stretch are dropped. */
export const pathOf = (points: readonly { readonly x: number; readonly y: number }[]): string => {
    const corners = points.filter((point, at) => {
        const before = points[at - 1], after = points[at + 1];
        if (before === undefined || after === undefined) return true;
        if (before.x === point.x && point.y === before.y) return false;
        return !((before.x === point.x && point.x === after.x) || (before.y === point.y && point.y === after.y));
    });
    const first = corners[0];
    if (first === undefined) return "";
    let d = `M${first.x} ${first.y}`;
    for (let at = 1; at < corners.length; at++) {
        const point = corners[at], before = corners[at - 1], after = corners[at + 1];
        if (point === undefined || before === undefined) break;
        if (after === undefined) {
            d += ` L${point.x} ${point.y}`;
            break;
        }
        const r = Math.min(radius, Math.hypot(point.x - before.x, point.y - before.y) / 2, Math.hypot(after.x - point.x, after.y - point.y) / 2);
        const inX = Math.sign(point.x - before.x), inY = Math.sign(point.y - before.y);
        const outX = Math.sign(after.x - point.x), outY = Math.sign(after.y - point.y);
        d += ` L${point.x - inX * r} ${point.y - inY * r} Q${point.x} ${point.y} ${point.x + outX * r} ${point.y + outY * r}`;
    }
    return d;
};
