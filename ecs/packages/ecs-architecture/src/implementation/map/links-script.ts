// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * The page's script drawing each system's links, at 90 degrees around the boxes: from the read port of what it reads
 * to its own read port, and from its write port to the write port of what it writes (black), adds (green) or removes
 * (red). An end folded away joins the nearest box showing.
 *
 * Each link is routed on a grid of the lines just outside every box and the ports' stubs, by the cheapest path that
 * crosses no box: its length, plus a cost per bend, and for crossing a module's border and running inside one, so links
 * stay outside modules until they turn in to a port. Links may share a stretch, which keeps them bundled; a read is
 * blue, a write black.
 *
 * A plugin's \`connect\` listens for events and runs systems: a dotted orange link from each element's event of a name
 * to the listener for it, and a dashed one from the listener to each system it runs.
 *
 * A link from a system outside a component's module that its \`public\` trait doesn't allow is red and dashed.
 *
 * Hovering a tag a \`connect\` defines bolds the element of that tag, and hovering an element bolds where it's defined;
 * hovering the elements layer's constant it defines them by bolds every element it names. Hovering a plugin a
 * \`connect\` connects bolds that plugin, and hovering a plugin's name bolds where it's connected.
 *
 * Hovering a component or resource, a system, or a link brings its links to the front, thicker: a link, every link
 * stacked with it there.
 */
export const linksScript = `{
const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
svg.classList.add('links');
document.body.append(svg);
const margin = 6, stub = 12, bendCost = 24, crossCost = 2000, sideCrossCost = 40, insideCost = 60, insideSideCost = 4, radius = 4;

const shown = element => {
    let target = element;
    for (let folder = element.parentElement?.closest('details'); folder; folder = folder.parentElement?.closest('details')) {
        if (!folder.open) target = folder.querySelector(':scope > summary') ?? folder;
    }
    return target;
};
const boxOf = element => {
    const box = element.getBoundingClientRect();
    return { left: box.left + scrollX, right: box.right + scrollX, top: box.top + scrollY, bottom: box.bottom + scrollY };
};
/** A port's point and the way a link leaves or enters it: -1 to the left, 1 to the right. */
const portOf = (element, side) => {
    const box = boxOf(shown(element));
    return { x: Math.round(side < 0 ? box.left : box.right), y: Math.round((box.top + box.bottom) / 2), side };
};

class Heap {
    items = [];
    push(item) {
        const items = this.items;
        items.push(item);
        for (let at = items.length - 1; at > 0;) {
            const parent = (at - 1) >> 1;
            if (items[parent].cost <= items[at].cost) break;
            [items[parent], items[at]] = [items[at], items[parent]];
            at = parent;
        }
    }
    pop() {
        const items = this.items, top = items[0], last = items.pop();
        if (items.length > 0) {
            items[0] = last;
            for (let at = 0; ;) {
                const left = at * 2 + 1, right = left + 1;
                let least = at;
                if (left < items.length && items[left].cost < items[least].cost) least = left;
                if (right < items.length && items[right].cost < items[least].cost) least = right;
                if (least === at) break;
                [items[least], items[at]] = [items[at], items[least]];
                at = least;
            }
        }
        return top;
    }
}

/** A router over the boxes showing: it finds each link's path. */
const createRouter = (boxes, modules, ends) => {
    const blocks = boxes.map(box => ({ left: box.left - margin + 1, right: box.right + margin - 1, top: box.top - margin + 1, bottom: box.bottom + margin - 1 }));
    const values = (edges, extra) => {
        const set = new Set(extra.map(Math.round));
        for (const [low, high] of edges) { set.add(Math.round(low - margin)); set.add(Math.round(high + margin)); }
        const sorted = [...set].sort((a, b) => a - b);
        for (let at = 0; at + 1 < sorted.length; at++) if (sorted[at + 1] - sorted[at] > 4 * margin) set.add(Math.round((sorted[at] + sorted[at + 1]) / 2));
        return [...set].sort((a, b) => a - b);
    };
    const xs = values([...boxes, ...modules].map(box => [box.left, box.right]), ends.map(end => end.x));
    const ys = values([...boxes, ...modules].map(box => [box.top, box.bottom]), ends.map(end => end.y));
    const inside = (box, x, y) => box.left < x && x < box.right && box.top < y && y < box.bottom;
    const toll = new Map();
    /**
     * What a stretch costs beyond its length for the modules it's in and the borders it crosses: a link enters a module
     * sideways, straight to its port, so crossing a border up or down, or running up or down inside one, costs dearly.
     */
    const tollOf = (i, j, horizontal) => {
        const key = i + ',' + j + (horizontal ? 'h' : 'v');
        let value = toll.get(key);
        if (value === undefined) {
            const x1 = xs[i], y1 = ys[j], x2 = horizontal ? xs[i + 1] : x1, y2 = horizontal ? y1 : ys[j + 1];
            const length = Math.abs(x2 - x1) + Math.abs(y2 - y1);
            value = 0;
            for (const box of modules) {
                const a = inside(box, x1, y1), b = inside(box, x2, y2);
                if (a !== b) value += horizontal ? sideCrossCost : crossCost;
                else if (a) value += length * (horizontal ? insideSideCost : insideCost);
            }
            toll.set(key, value);
        }
        return value;
    };
    const xAt = new Map(xs.map((x, at) => [x, at])), yAt = new Map(ys.map((y, at) => [y, at]));
    const open = new Map();
    /** Whether the stretch between grid neighbours crosses no box. */
    const free = (i, j, horizontal) => {
        const key = i + ',' + j + (horizontal ? 'h' : 'v');
        let value = open.get(key);
        if (value === undefined) {
            const x1 = xs[i], y1 = ys[j], x2 = horizontal ? xs[i + 1] : x1, y2 = horizontal ? y1 : ys[j + 1];
            value = !blocks.some(block => block.left < Math.max(x1, x2) && Math.min(x1, x2) < block.right && block.top < Math.max(y1, y2) && Math.min(y1, y2) < block.bottom);
            open.set(key, value);
        }
        return value;
    };
    const moves = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    return (from, to) => {
        const start = [xAt.get(Math.round(from.x)), yAt.get(Math.round(from.y))], goal = [xAt.get(Math.round(to.x)), yAt.get(Math.round(to.y))];
        const heuristic = (i, j) => Math.abs(xs[i] - xs[goal[0]]) + Math.abs(ys[j] - ys[goal[1]]);
        const best = new Map(), came = new Map(), heap = new Heap();
        const first = from.side > 0 ? 0 : 1;
        const startKey = start[0] + ',' + start[1] + ',' + first;
        best.set(startKey, 0);
        heap.push({ i: start[0], j: start[1], move: first, spent: 0, cost: heuristic(start[0], start[1]) });
        let found;
        while (heap.items.length > 0) {
            const node = heap.pop();
            const key = node.i + ',' + node.j + ',' + node.move;
            if (node.spent > (best.get(key) ?? Infinity)) continue;
            if (node.i === goal[0] && node.j === goal[1]) { found = key; break; }
            for (let move = 0; move < 4; move++) {
                const [dx, dy] = moves[move];
                if (dx === -moves[node.move][0] && dy === -moves[node.move][1]) continue;
                const i = node.i + dx, j = node.j + dy;
                if (i < 0 || j < 0 || i >= xs.length || j >= ys.length) continue;
                if (!free(Math.min(i, node.i), Math.min(j, node.j), dy === 0)) continue;
                const arriving = i === goal[0] && j === goal[1] && moves[move][0] !== (to.side < 0 ? 1 : -1) ? 2 * bendCost : 0;
                const spent = node.spent + Math.abs(xs[i] - xs[node.i]) + Math.abs(ys[j] - ys[node.j])
                    + tollOf(Math.min(i, node.i), Math.min(j, node.j), dy === 0) + (move === node.move ? 0 : bendCost) + arriving;
                const next = i + ',' + j + ',' + move;
                if (spent >= (best.get(next) ?? Infinity)) continue;
                best.set(next, spent);
                came.set(next, key);
                heap.push({ i, j, move, spent, cost: spent + heuristic(i, j) });
            }
        }
        if (found === undefined) return [from, { x: from.x, y: to.y }, to];
        const points = [];
        for (let key = found; key !== undefined; key = came.get(key)) {
            const [i, j, move] = key.split(',').map(Number);
            points.push({ x: xs[i], y: ys[j] });
        }
        return points.reverse();
    };
};

/** An SVG path through points, its corners rounded. */
const pathOf = points => {
    const corners = points.filter((point, at) => {
        const before = points[at - 1], after = points[at + 1];
        return before === undefined || after === undefined || !((before.x === point.x && point.x === after.x) || (before.y === point.y && point.y === after.y));
    });
    let d = 'M' + corners[0].x + ' ' + corners[0].y;
    for (let at = 1; at < corners.length; at++) {
        const point = corners[at], before = corners[at - 1], after = corners[at + 1];
        if (after === undefined) { d += ' L' + point.x + ' ' + point.y; break; }
        const r = Math.min(radius, Math.hypot(point.x - before.x, point.y - before.y) / 2, Math.hypot(after.x - point.x, after.y - point.y) / 2);
        const inX = Math.sign(point.x - before.x), inY = Math.sign(point.y - before.y);
        const outX = Math.sign(after.x - point.x), outY = Math.sign(after.y - point.y);
        d += ' L' + (point.x - inX * r) + ' ' + (point.y - inY * r) + ' Q' + point.x + ' ' + point.y + ' ' + (point.x + outX * r) + ' ' + (point.y + outY * r);
    }
    return d;
};

/** Each link's points, for finding the links stacked where a link is hovered. */
let segments = new Map();
/** The links passing within a few pixels of a point on the page. */
const reach = 8;
const linksThrough = (x, y) => [...segments].filter(([, points]) => points.some((point, at) => {
    const next = points[at + 1];
    if (next === undefined) return false;
    return Math.min(point.x, next.x) - reach <= x && x <= Math.max(point.x, next.x) + reach
        && Math.min(point.y, next.y) - reach <= y && y <= Math.max(point.y, next.y) + reach;
})).map(([group]) => group);

const draw = () => {
    segments = new Map();
    svg.replaceChildren();
    hot = [];
    front.replaceChildren();
    svg.setAttribute('width', document.documentElement.scrollWidth);
    svg.setAttribute('height', document.documentElement.scrollHeight);
    const links = [];
    let systemId = 0;
    for (const system of document.querySelectorAll('.system[data-read]')) {
        system.dataset.system ??= String(systemId++);
        for (const kind of ['read', 'write', 'add', 'remove']) {
            for (const key of (system.dataset[kind] ?? '').split(' ').filter(Boolean)) {
                const row = document.querySelector('.declaration[data-key="' + CSS.escape(key) + '"]');
                if (row === null) continue;
                const from = kind === 'read' ? portOf(row.querySelector('.port.read'), 1) : portOf(system.querySelector('.port.write'), 1);
                const to = kind === 'read' ? portOf(system.querySelector('.port.read'), -1) : portOf(row.querySelector('.port.write'), -1);
                const owner = row.dataset.module, access = row.dataset.public;
                const outside = owner !== system.dataset.module && !(system.dataset.module ?? '').startsWith(owner + '/');
                const allowed = access === 'true' || (kind === 'read' ? access === 'read' : access === 'write');
                links.push({ kind, from, to, key, system: system.dataset.system, violation: outside && !allowed });
            }
        }
    }
    const visible = selector => [...document.querySelectorAll(selector)].filter(element => element.getClientRects().length > 0).map(boxOf);
    let listenerId = 0;
    for (const listener of document.querySelectorAll('.listener')) {
        listener.dataset.system ??= 'listener' + listenerId++;
        const key = 'listener:' + listener.dataset.system;
        for (const row of document.querySelectorAll('.declaration[data-event="' + CSS.escape(listener.dataset.event) + '"]')) {
            links.push({ kind: 'event', from: portOf(row.querySelector('.port.read'), 1), to: portOf(listener.querySelector('.port.write'), -1), key: row.dataset.key, system: listener.dataset.system, violation: false });
        }
        for (const id of (listener.dataset.runs ?? '').split(' ').filter(Boolean)) {
            const system = document.querySelector('.system[data-id="' + CSS.escape(id) + '"]');
            if (system === null) continue;
            system.dataset.system ??= String(systemId++);
            links.push({ kind: 'runs', from: portOf(listener.querySelector('.port.read'), 1), to: portOf(system.querySelector('.port.read'), -1), key, system: system.dataset.system, violation: false });
        }
    }
    const boxes = visible('.part, .system, details > summary, details.module:not([open])');
    const modules = visible('details.module[open]');
    const leave = end => ({ x: end.x + end.side * stub, y: end.y, side: end.side });
    const route = createRouter(boxes, modules, links.flatMap(link => [leave(link.from), leave(link.to)]));
    for (const link of links) {
        const start = leave(link.from), end = leave(link.to);
        const points = [link.from, ...route(start, end), link.to];
        const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        group.dataset.key = link.key;
        group.dataset.system = link.system;
        group.classList.add(link.kind);
        if (link.violation) group.classList.add('violation');
        for (const kind of ['line', 'hit']) {
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path.setAttribute('d', pathOf(points));
            path.classList.add(kind);
            group.append(path);
        }
        segments.set(group, points);
        svg.append(group);
    }
};

/** The links a hovered element has: those stacked on a link, a system's, or a component's or resource's. */
const linksAt = event => {
    const target = event.target;
    const link = target.closest?.('svg.links g');
    if (link) {
        const stacked = linksThrough(event.pageX, event.pageY);
        return stacked.includes(link) ? stacked : [link, ...stacked];
    }
    const listener = target.closest?.('.listener[data-system]');
    if (listener) return [...svg.querySelectorAll('g')].filter(group => group.dataset.system === listener.dataset.system || group.dataset.key === 'listener:' + listener.dataset.system);
    const system = target.closest?.('.system[data-system]');
    if (system) return [...svg.querySelectorAll('g[data-system="' + system.dataset.system + '"]')];
    const row = target.closest?.('.declaration[data-key]');
    if (row) return [...svg.querySelectorAll('g')].filter(group => group.dataset.key === row.dataset.key);
    return [];
};
/** Thick copies of the hovered links, drawn over every other, which the pointer passes through. */
const front = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
front.classList.add('links', 'front');
document.body.append(front);
let hot = [];
const highlight = groups => {
    if (groups.length === hot.length && groups.every((group, at) => group === hot[at])) return;
    hot = groups;
    front.setAttribute('width', svg.getAttribute('width'));
    front.setAttribute('height', svg.getAttribute('height'));
    front.replaceChildren(...groups.map(group => {
        const copy = group.cloneNode(true);
        copy.classList.add('hot');
        return copy;
    }));
};
document.addEventListener('mousemove', event => highlight(linksAt(event)));

/** Hovering a tag a connect defines, or an element of that tag, bolds both. */
let lit = [];
document.addEventListener('mouseover', event => {
    const hovered = event.target.closest?.('.defined[data-tag], .part.element[data-tag], .definitions[data-tags]');
    const tags = hovered?.dataset.tags?.split(' ') ?? (hovered?.dataset.tag === undefined ? [] : [hovered.dataset.tag]);
    for (const element of lit) element.classList.remove('lit');
    lit = tags.flatMap(tag => [...document.querySelectorAll('[data-tag="' + CSS.escape(tag) + '"]')]);
    if (hovered?.dataset.tags !== undefined) lit.push(hovered);
    const plugin = (event.target.closest?.('.connected[data-plugin]') ?? event.target.closest?.('.plugin > .tag')?.parentElement)?.dataset.plugin;
    if (plugin !== undefined) lit.push(...document.querySelectorAll('[data-plugin="' + CSS.escape(plugin) + '"]'));
    for (const element of lit) element.classList.add('lit');
});
document.addEventListener('mouseleave', () => highlight([]));
document.addEventListener('toggle', draw, true);
addEventListener('resize', draw);
draw();
}`;
