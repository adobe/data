// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * A queue of states by priority, the least first, and of equal priority the least `tie`, reusing its memory from one
 * search to the next: a binary heap of those of the least of the levels `step` apart priorities come in, those of the
 * levels above set aside unordered until the heap empties, and the state pushed last held out of it while no other
 * pushed since comes before it, so a search going straight on, its next state its least, skips the heap.
 */
export const createQueue = (): Queue => new Queue();

/** The queue, a class, so its fields keep one shape in the search's hot loop. */
class Queue {
    priorities = new Float64Array(1024);
    ties = new Float64Array(1024);
    states = new Int32Array(1024);
    size = 0;
    held = false;
    heldPriority = 0;
    heldTie = 0;
    heldState = 0;
    step = Infinity;
    ceiling = Infinity;
    abovePriorities = new Float64Array(1024);
    aboveTies = new Float64Array(1024);
    aboveStates = new Int32Array(1024);
    aboveSize = 0;

    get empty(): boolean {
        return this.size === 0 && !this.held && this.aboveSize === 0;
    }

    /** Empties it, for priorities in levels `step` apart. */
    clear(step: number): void {
        this.size = 0;
        this.held = false;
        this.aboveSize = 0;
        this.step = step;
        this.ceiling = step;
    }

    push(priority: number, tie: number, state: number): void {
        if (priority >= this.ceiling) {
            this.setAside(priority, tie, state);
            return;
        }
        if (!this.held) {
            this.hold(priority, tie, state);
            return;
        }
        if (priority < this.heldPriority || (priority === this.heldPriority && tie < this.heldTie)) {
            this.heapPush(this.heldPriority, this.heldTie, this.heldState);
            this.hold(priority, tie, state);
            return;
        }
        this.heapPush(priority, tie, state);
    }

    pop(): number {
        if (this.size === 0 && !this.held) this.rise();
        if (this.held) {
            const top = this.priorities[0];
            if (this.size === 0 || this.heldPriority < top || (this.heldPriority === top && this.heldTie <= this.ties[0])) {
                this.held = false;
                return this.heldState;
            }
        }
        return this.heapPop();
    }

    /** Moves those set aside in the least level of them into the heap, in the order they came. */
    private rise(): void {
        let least = Infinity;
        for (let at = 0; at < this.aboveSize; at++) least = Math.min(least, this.abovePriorities[at]);
        this.ceiling = (Math.floor(least / this.step) + 1) * this.step;
        let kept = 0;
        for (let at = 0; at < this.aboveSize; at++) {
            const priority = this.abovePriorities[at], tie = this.aboveTies[at], state = this.aboveStates[at];
            if (priority < this.ceiling) this.heapPush(priority, tie, state);
            else {
                this.abovePriorities[kept] = priority;
                this.aboveTies[kept] = tie;
                this.aboveStates[kept] = state;
                kept++;
            }
        }
        this.aboveSize = kept;
    }

    private setAside(priority: number, tie: number, state: number): void {
        if (this.aboveSize === this.abovePriorities.length) {
            const priorities = new Float64Array(this.aboveSize * 2), ties = new Float64Array(this.aboveSize * 2), states = new Int32Array(this.aboveSize * 2);
            priorities.set(this.abovePriorities);
            ties.set(this.aboveTies);
            states.set(this.aboveStates);
            this.abovePriorities = priorities;
            this.aboveTies = ties;
            this.aboveStates = states;
        }
        this.abovePriorities[this.aboveSize] = priority;
        this.aboveTies[this.aboveSize] = tie;
        this.aboveStates[this.aboveSize] = state;
        this.aboveSize++;
    }

    private hold(priority: number, tie: number, state: number): void {
        this.held = true;
        this.heldPriority = priority;
        this.heldTie = tie;
        this.heldState = state;
    }

    private heapPush(priority: number, tie: number, state: number): void {
        if (this.size === this.priorities.length) this.grow();
        const priorities = this.priorities, ties = this.ties, states = this.states;
        let at = this.size++;
        while (at > 0) {
            const above = (at - 1) >> 1, abovePriority = priorities[above];
            if (abovePriority < priority || (abovePriority === priority && ties[above] <= tie)) break;
            priorities[at] = abovePriority;
            ties[at] = ties[above];
            states[at] = states[above];
            at = above;
        }
        priorities[at] = priority;
        ties[at] = tie;
        states[at] = state;
    }

    private heapPop(): number {
        const priorities = this.priorities, ties = this.ties, states = this.states;
        const top = states[0], size = --this.size;
        const priority = priorities[size], tie = ties[size], state = states[size];
        let at = 0;
        for (;;) {
            const left = at * 2 + 1;
            if (left >= size) break;
            let least = left;
            const right = left + 1;
            if (right < size) {
                const leftPriority = priorities[left], rightPriority = priorities[right];
                if (!(leftPriority < rightPriority || (leftPriority === rightPriority && ties[left] <= ties[right]))) least = right;
            }
            const leastPriority = priorities[least];
            if (leastPriority > priority || (leastPriority === priority && ties[least] >= tie)) break;
            priorities[at] = leastPriority;
            ties[at] = ties[least];
            states[at] = states[least];
            at = least;
        }
        priorities[at] = priority;
        ties[at] = tie;
        states[at] = state;
        return top;
    }

    private grow(): void {
        const priorities = new Float64Array(this.size * 2), ties = new Float64Array(this.size * 2), states = new Int32Array(this.size * 2);
        priorities.set(this.priorities);
        ties.set(this.ties);
        states.set(this.states);
        this.priorities = priorities;
        this.ties = ties;
        this.states = states;
    }
}
