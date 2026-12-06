// © 2026 Adobe. MIT License. See /LICENSE for details.
import { newer, within } from './ticks.js';
import { failureOf } from './failures.js';
import type { OutOfBand } from './out-of-band.js';
import { layout } from '../../interface/gpu/layout.js';
import { recordBytes } from '../../interface/gpu/record.js';
import type { Archetype, Storage } from './archetype.js';
import type { TypedArrayLayout } from '../../interface/registry/layout.js';
import { chunkShift } from './kernel.js';

export { recordBytes };
export const recordWords = recordBytes / 4;

/** Smallest heap block, and the alignment of every block. */
const minimumBlockBytes = 256;
const initialHeapBytes = 1 << 20;

/**
 * The GPU copy of one storage: a block of the heap holding `capacity` rows at the storage's stride. `dirty` rows
 * changed on the CPU since they were last uploaded, beyond those in chunks a ticked storage stamped after `uploaded`;
 * `ahead` rows were written on the GPU since they were last read back. Each is a row range, empty when `low >= high`.
 */
type Resident = {
    readonly storage: Storage;
    readonly archetype: Archetype;
    /** Bytes of a row on the CPU, and in the GPU copy, which holds each element of a widened array as a word. */
    readonly stride: number;
    readonly gpuStride: number;
    /** A typed array of 1- or 2-byte elements, which WGSL can't store alone: its copy holds one in each word. */
    readonly widened: TypedArrayLayout | null;
    offset: number;
    bytes: number;
    capacity: number;
    dirtyLow: number;
    dirtyHigh: number;
    aheadLow: number;
    aheadHigh: number;
    /** The tick of the run that last uploaded it: CPU writes since stamp later ticks. */
    uploaded: number;
};

/**
 * A world's GPU state: a heap buffer holding the GPU copies of the storages GPU systems use, one buffer of 256-byte
 * records, and the run's command encoder. Nothing here is exposed: render bodies get bind calls, not buffers, so
 * both buffers can be replaced as they grow.
 */
export type GpuEngine = {
    readonly device: GPUDevice;
    /** Heap (read-only storage) at binding 0, a table record (uniform, dynamic offset) at binding 1. */
    readonly renderLayout: GPUBindGroupLayout;
    /** Heap (read-write storage) at binding 0, a parameter record (read-only storage, dynamic offset) at binding 1. */
    readonly computeLayout: GPUBindGroupLayout;
    readonly renderGroup: () => GPUBindGroup;
    readonly computeGroup: () => GPUBindGroup;
    /** The run's encoder, created on first use. */
    readonly encoder: () => GPUCommandEncoder;
    readonly submit: () => void;
    /** Drops the run's encoder unsubmitted, after a body failed partway through recording. */
    readonly discard: () => void;
    /** The word address of a storage's GPU copy, uploading rows the CPU changed first, for a run at `tick`. */
    readonly upload: (archetype: Archetype, storage: Storage, tick: number) => number;
    /** The word address of row `row` of a storage's GPU copy, as `upload` gives its first. */
    readonly rowAddress: (archetype: Archetype, storage: Storage, row: number, tick: number) => number;
    /**
     * The word address of a block for `key` holding the first `count` elements of `array`, written when `changed` or
     * when the block moves, such as the row lists an `up` system's dispatches read.
     */
    readonly uploadIndexes: (key: string, array: Int32Array, count: number, changed: boolean) => number;
    /** Writes a record for `key` (one per system and archetype) and returns its dynamic offset. */
    readonly record: (key: string, words: Uint32Array) => number;
    /** Frees the records and index blocks of keys starting with `prefix`, a system's, once nothing runs it again. */
    readonly release: (prefix: string) => void;
    /** For tests of what a world holds: how many records and index blocks it keeps. */
    readonly records: () => number;
    /** Lets go of the GPU copies of a reclaimed archetype's storages (`reclaim.ts`): it has no rows, and starts again empty. */
    readonly forget: (archetype: Archetype) => void;
    /** Marks every row of a storage changed on the CPU, for writes that may not stamp its chunks. */
    readonly markCpuWrites: (archetype: Archetype, storage: Storage) => void;
    readonly markGpuWrites: (archetype: Archetype, storage: Storage) => void;
    /** Whether a storage has GPU writes the CPU hasn't seen. */
    readonly isAhead: (storage: Storage) => boolean;
    readonly anyAhead: () => boolean;
    /** Copies GPU writes back into the CPU storages; every storage when `storages` is omitted. */
    readonly readback: (storages?: readonly Storage[]) => Promise<void>;
    /** Before a sync point: notes row counts, so the rows it only appends are uploaded alone. */
    readonly beforeSync: () => void;
    /** Once a sync point is planned: the archetypes whose existing rows it moves or writes, read back first and uploaded whole. */
    readonly disturb: (disturbed: ReadonlySet<Archetype>) => void;
    /** After a sync point: the archetypes it changed, whose new rows, or all rows if disturbed, are uploaded next. */
    readonly touched: (archetypes: Iterable<Archetype>) => void;
    /** Set once the device is lost; later runs that use the GPU reject with it, and readbacks keep the CPU's copies. */
    readonly lost: () => string | null;
    /**
     * Reports a run's GPU work out of band once its scopes give their errors, as a `"gpu"` failure of the system whose
     * run submitted it; a run whose scopes give none takes that system as recovered.
     */
    readonly reportErrors: (system: { readonly name: string }, validation: Promise<GPUError | null>, memory: Promise<GPUError | null>) => void;
    readonly destroy: () => void;
};

const sizeClass = (bytes: number): number => Math.max(0, Math.ceil(Math.log2(Math.max(bytes, minimumBlockBytes) / minimumBlockBytes)));

export const createGpu = (device: GPUDevice, outOfBand: OutOfBand): GpuEngine => {
    const renderLayout = layout(device);
    const computeLayout = device.createBindGroupLayout({
        entries: [
            { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: "storage" } },
            { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: "read-only-storage", hasDynamicOffset: true, minBindingSize: recordBytes } },
        ],
    });
    const heapUsage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
    const recordUsage = GPUBufferUsage.STORAGE | GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
    let heap = device.createBuffer({ size: initialHeapBytes, usage: heapUsage });
    let top = 0;
    const freeBlocks: number[][] = [];
    let records = device.createBuffer({ size: 64 * recordBytes, usage: recordUsage });
    const slots = new Map<string, number>();
    /** Record slots released, reused before new ones. */
    const freeSlots: number[] = [];
    let nextSlot = 0;
    let groups: { render: GPUBindGroup; compute: GPUBindGroup } | null = null;
    let encoder: GPUCommandEncoder | null = null;
    let lostReason: string | null = null;
    const residents = new Map<Storage, Resident>();
    const ahead = new Set<Resident>();
    void device.lost.then(info => { lostReason = info.message === "" ? info.reason : info.message; });

    const bindGroups = (): { render: GPUBindGroup; compute: GPUBindGroup } => groups ??= {
        render: device.createBindGroup({ layout: renderLayout, entries: [{ binding: 0, resource: { buffer: heap } }, { binding: 1, resource: { buffer: records, size: recordBytes } }] }),
        compute: device.createBindGroup({ layout: computeLayout, entries: [{ binding: 0, resource: { buffer: heap } }, { binding: 1, resource: { buffer: records, size: recordBytes } }] }),
    };

    const submit = (): void => {
        if (encoder === null) return;
        device.queue.submit([encoder.finish()]);
        encoder = null;
    };

    const limit = Math.min(device.limits.maxBufferSize, device.limits.maxStorageBufferBindingSize);

    /** Replaces a buffer with one of `size` bytes holding its first `used` bytes. Work recorded so far is submitted first. */
    const replace = (old: GPUBuffer, size: number, usage: number, used: number): GPUBuffer => {
        submit();
        const grown = device.createBuffer({ size, usage });
        if (used > 0) {
            const copy = device.createCommandEncoder();
            copy.copyBufferToBuffer(old, 0, grown, 0, used);
            device.queue.submit([copy.finish()]);
        }
        old.destroy();
        groups = null;
        return grown;
    };

    const allocate = (bytes: number): number => {
        const size = sizeClass(bytes);
        const reused = freeBlocks[size]?.pop();
        if (reused !== undefined) return reused;
        const offset = top;
        const end = top + minimumBlockBytes * 2 ** size;
        if (end > heap.size) {
            if (end > limit) throw new Error(`The GPU copy of the world needs ${end} bytes, over this device's limit of ${limit}; request a higher maxBufferSize and maxStorageBufferBindingSize.`);
            let next = heap.size;
            while (next < end) next *= 2;
            heap = replace(heap, Math.min(next, limit), heapUsage, offset);
        }
        top = end;
        return offset;
    };

    const residentOf = (archetype: Archetype, storage: Storage): Resident => {
        let resident = residents.get(storage);
        if (resident === undefined) {
            const { layout } = storage;
            const stride = layout.kind === "linear" ? layout.stride : 0;
            const widened = layout.kind === "linear" && layout.array !== undefined && layout.array.bytes < 4 ? layout.array : null;
            // A word per element, the one past the end included.
            const gpuStride = widened === null ? stride : (widened.length + 1) * 4;
            resident = { storage, archetype, stride, gpuStride, widened, offset: 0, bytes: 0, capacity: 0, dirtyLow: 0, dirtyHigh: 0, aheadLow: 0, aheadHigh: 0, uploaded: 0 };
            residents.set(storage, resident);
        }
        if (resident.capacity < archetype.capacity) {
            const bytes = Math.max(minimumBlockBytes, archetype.capacity * resident.gpuStride);
            const offset = allocate(bytes);
            if (resident.bytes === 0) {
                resident.dirtyLow = 0;
                resident.dirtyHigh = archetype.count;
            }
            else {
                // The old rows move on the GPU, where they may be newer than the CPU's; a buffer can't copy into itself.
                submit();
                const used = resident.capacity * resident.gpuStride;
                const scratch = device.createBuffer({ size: used, usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
                const copy = device.createCommandEncoder();
                copy.copyBufferToBuffer(heap, resident.offset, scratch, 0, used);
                copy.copyBufferToBuffer(scratch, 0, heap, offset, used);
                device.queue.submit([copy.finish()]);
                scratch.destroy();
                (freeBlocks[sizeClass(resident.bytes)] ??= []).push(resident.offset);
            }
            resident.offset = offset;
            resident.bytes = bytes;
            resident.capacity = archetype.capacity;
        }
        return resident;
    };

    const forget = (archetype: Archetype): void => {
        for (const storage of archetype.storages) {
            const resident = residents.get(storage);
            if (resident === undefined) continue;
            if (resident.bytes > 0) (freeBlocks[sizeClass(resident.bytes)] ??= []).push(resident.offset);
            residents.delete(storage);
            ahead.delete(resident);
        }
    };

    /** Writes rows `low` to `high` of a storage into its GPU copy, a widened array's elements a word each. */
    const write = (resident: Resident, low: number, high: number): void => {
        // A queue write lands before work recorded but not yet submitted, which may read these rows.
        submit();
        const { widened, storage } = resident;
        if (widened === null) {
            const start = low * resident.stride;
            // The storage's view is over shared memory, which the queue takes whole, with a byte offset into it.
            const { u8 } = storage.views;
            device.queue.writeBuffer(heap, resident.offset + start, u8.buffer, u8.byteOffset + start, (high - low) * resident.stride);
            return;
        }
        const words = resident.gpuStride / 4;
        const wide = new Int32Array((high - low) * words);
        for (let row = low; row < high; row++) wide.set(widened.live(storage.views, row), (row - low) * words);
        device.queue.writeBuffer(heap, resident.offset + low * resident.gpuStride, wide);
    };

    const upload = (archetype: Archetype, storage: Storage, tick: number): number => {
        const resident = residentOf(archetype, storage);
        const { count } = archetype;
        const low = resident.dirtyLow;
        const high = Math.min(resident.dirtyHigh, count);
        // Rows the GPU wrote and the CPU hasn't read back are newer there, so only the dirty rows are written: CPU
        // systems read them back before writing them, so nothing else changed.
        if (storage.ticked && !ahead.has(resident)) {
            // A write per run of adjacent chunks stamped since the last upload or holding dirty rows. Outside the dirty
            // rows the CPU's rows are the GPU's, so writing whole chunks costs only bytes.
            const { chunkChanged } = storage;
            const uploaded = within(resident.uploaded, tick);
            const chunks = (count + (1 << chunkShift) - 1) >> chunkShift;
            const dirtyFirst = low < high ? low >> chunkShift : chunks;
            const dirtyEnd = low < high ? ((high - 1) >> chunkShift) + 1 : 0;
            let first = -1;
            for (let chunk = 0; chunk < chunks; chunk++) {
                if (newer(chunkChanged[chunk], uploaded) || (chunk >= dirtyFirst && chunk < dirtyEnd)) {
                    if (first < 0) first = chunk;
                }
                else if (first >= 0) {
                    write(resident, first << chunkShift, chunk << chunkShift);
                    first = -1;
                }
            }
            if (first >= 0) write(resident, first << chunkShift, count);
        }
        else if (low < high) write(resident, low, high);
        resident.dirtyLow = resident.dirtyHigh = 0;
        resident.uploaded = tick;
        return resident.offset / 4;
    };

    const rowAddress = (archetype: Archetype, storage: Storage, row: number, tick: number): number => {
        const address = upload(archetype, storage, tick);
        return address + row * ((residents.get(storage)?.gpuStride ?? 0) / 4);
    };

    const indexBlocks = new Map<string, { offset: number; bytes: number }>();
    const uploadIndexes = (key: string, array: Int32Array, count: number, changed: boolean): number => {
        const bytes = Math.max(minimumBlockBytes, count * 4);
        let block = indexBlocks.get(key);
        let write = changed;
        if (block === undefined || block.bytes < bytes) {
            if (block !== undefined) (freeBlocks[sizeClass(block.bytes)] ??= []).push(block.offset);
            block = { offset: allocate(bytes), bytes: minimumBlockBytes * 2 ** sizeClass(bytes) };
            indexBlocks.set(key, block);
            write = true;
        }
        if (write && count > 0) {
            // A queue write lands before work recorded but not yet submitted, which may read the old lists.
            submit();
            // The queue takes a buffer of shared memory whole, with a byte offset into it.
            device.queue.writeBuffer(heap, block.offset, array.buffer, array.byteOffset, count * array.BYTES_PER_ELEMENT);
        }
        return block.offset / 4;
    };

    const scratch = new Uint32Array(recordWords);
    const record = (key: string, words: Uint32Array): number => {
        let slot = slots.get(key);
        if (slot === undefined) {
            slot = freeSlots.pop() ?? nextSlot++;
            // Records written earlier in this run may not be bound yet, so they move with the buffer.
            if ((slot + 1) * recordBytes > records.size) records = replace(records, records.size * 2, recordUsage, slot * recordBytes);
            slots.set(key, slot);
        }
        scratch.fill(0);
        scratch.set(words.subarray(0, recordWords));
        device.queue.writeBuffer(records, slot * recordBytes, scratch);
        return slot * recordBytes;
    };

    const release = (prefix: string): void => {
        for (const [key, slot] of slots) {
            if (!key.startsWith(prefix)) continue;
            slots.delete(key);
            freeSlots.push(slot);
        }
        for (const [key, block] of indexBlocks) {
            if (!key.startsWith(prefix)) continue;
            indexBlocks.delete(key);
            (freeBlocks[sizeClass(block.bytes)] ??= []).push(block.offset);
        }
    };

    const markCpuWrites = (archetype: Archetype, storage: Storage): void => {
        const resident = residents.get(storage);
        if (resident === undefined) return;
        resident.dirtyLow = 0;
        resident.dirtyHigh = Math.max(resident.dirtyHigh, archetype.count);
    };

    const markGpuWrites = (archetype: Archetype, storage: Storage): void => {
        const resident = residents.get(storage);
        if (resident === undefined) return;
        resident.aheadLow = 0;
        resident.aheadHigh = Math.max(resident.aheadHigh, archetype.count);
        ahead.add(resident);
    };

    const readback = async (storages?: readonly Storage[]): Promise<void> => {
        // A lost device's copies are gone, so the CPU's last copies stand.
        if (lostReason !== null) {
            ahead.clear();
            return;
        }
        const pending = storages === undefined ? [...ahead] : storages.flatMap(storage => {
            const resident = residents.get(storage);
            return resident !== undefined && ahead.has(resident) ? [resident] : [];
        });
        if (pending.length === 0) return;
        submit();
        const copy = device.createCommandEncoder();
        const staged = pending.map(resident => {
            const start = resident.aheadLow * resident.gpuStride;
            const bytes = (resident.aheadHigh - resident.aheadLow) * resident.gpuStride;
            const staging = device.createBuffer({ size: Math.max(4, bytes), usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
            if (bytes > 0) copy.copyBufferToBuffer(heap, resident.offset + start, staging, 0, bytes);
            return { resident, staging, start, bytes };
        });
        device.queue.submit([copy.finish()]);
        await Promise.all(staged.map(({ staging }) => staging.mapAsync(GPUMapMode.READ)));
        for (const { resident, staging, start, bytes } of staged) {
            const { widened, storage } = resident;
            if (bytes > 0 && widened === null) storage.views.u8.set(new Uint8Array(staging.getMappedRange(0, bytes)), start);
            else if (bytes > 0 && widened !== null) {
                // Each word's element, converted as the array converts what's assigned it.
                const wide = new Int32Array(staging.getMappedRange(0, bytes));
                const words = resident.gpuStride / 4;
                for (let row = resident.aheadLow; row < resident.aheadHigh; row++) {
                    const first = (row - resident.aheadLow) * words;
                    widened.live(storage.views, row).set(wide.subarray(first, first + widened.length));
                }
            }
            staging.destroy();
            resident.aheadLow = resident.aheadHigh = 0;
            ahead.delete(resident);
        }
    };

    let disturbedNow: ReadonlySet<Archetype> = new Set();
    /** Row counts of archetypes with GPU copies, before the sync point. */
    const countsBefore = new Map<Archetype, number>();
    const beforeSync = (): void => {
        disturbedNow = new Set();
        countsBefore.clear();
        for (const resident of residents.values()) countsBefore.set(resident.archetype, resident.archetype.count);
    };

    const touched = (archetypes: Iterable<Archetype>): void => {
        for (const archetype of archetypes) {
            const from = disturbedNow.has(archetype) ? 0 : countsBefore.get(archetype) ?? 0;
            for (const storage of archetype.storages) {
                const resident = residents.get(storage);
                if (resident === undefined || from >= archetype.count) continue;
                // A disturbed archetype was read back whole, so every row is the CPU's; otherwise only the new ones are.
                resident.dirtyLow = resident.dirtyHigh > resident.dirtyLow ? Math.min(resident.dirtyLow, from) : from;
                resident.dirtyHigh = Math.max(resident.dirtyHigh, archetype.count);
            }
        }
        disturbedNow = new Set();
    };

    return {
        device,
        renderLayout,
        computeLayout,
        renderGroup: () => bindGroups().render,
        computeGroup: () => bindGroups().compute,
        encoder: () => encoder ??= device.createCommandEncoder(),
        submit,
        discard: () => { encoder = null; },
        upload,
        rowAddress,
        uploadIndexes,
        record,
        release,
        forget,
        records: () => slots.size + indexBlocks.size,
        markCpuWrites,
        markGpuWrites,
        isAhead: storage => {
            const resident = residents.get(storage);
            return resident !== undefined && ahead.has(resident);
        },
        anyAhead: () => ahead.size > 0,
        readback,
        beforeSync,
        disturb: disturbed => { disturbedNow = disturbed; },
        touched,
        lost: () => lostReason,
        reportErrors: (system, validation, memory) => {
            void (async () => {
                const [invalid, exhausted] = await Promise.all([validation, memory]);
                if (invalid === null && exhausted === null) outOfBand.recovered(system);
                else {
                    const error = invalid !== null ? new Error(`validation: ${invalid.message}`, { cause: invalid }) : new Error(`out of memory: ${exhausted?.message}`, { cause: exhausted });
                    outOfBand.report(failureOf("gpu", system, error));
                }
            })();
        },
        destroy: () => {
            submit();
            heap.destroy();
            records.destroy();
        },
    };
};
