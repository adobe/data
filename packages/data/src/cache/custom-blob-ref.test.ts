// © 2026 Adobe. MIT License. See /LICENSE for details.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BlobRef,
  BlobRefSchema,
  createBlobStore,
  isBlobRef,
  registerBlobRefType,
} from "./blob-store.js";
import { getBlobRefs } from "./data-cache.js";
import { validate } from "../schema/validation/validate.js";

type SeededImageBlobRef = {
  readonly customBlobRef: "seeded-image";
  readonly seed: number;
  readonly width: number;
  readonly height: number;
};

function isSeededImageBlobRef(value: unknown): value is SeededImageBlobRef {
  return (
    typeof value === "object" &&
    value !== null &&
    "customBlobRef" in value &&
    value.customBlobRef === "seeded-image" &&
    "seed" in value &&
    typeof value.seed === "number" &&
    "width" in value &&
    typeof value.width === "number" &&
    value.width > 0 &&
    "height" in value &&
    typeof value.height === "number" &&
    value.height > 0
  );
}

function createSeededImageBlobRef(
  seed: number,
  width = 8,
  height = 8
): SeededImageBlobRef {
  return { customBlobRef: "seeded-image", seed, width, height };
}

// Mulberry32 deterministic PRNG producing bytes in [0, 255].
function createPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) & 0xff;
  };
}

// Encodes a deterministic 24-bit uncompressed BMP image for the given seed.
async function generateDeterministicBmp(
  ref: SeededImageBlobRef
): Promise<Blob> {
  const { seed, width, height } = ref;
  const rowStride = Math.ceil((width * 3) / 4) * 4;
  const pixelDataSize = rowStride * height;
  const headerSize = 54;
  const fileSize = headerSize + pixelDataSize;
  const bytes = new Uint8Array(fileSize);
  const view = new DataView(bytes.buffer);

  // BITMAPFILEHEADER
  bytes[0] = 0x42; // 'B'
  bytes[1] = 0x4d; // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(10, headerSize, true);

  // BITMAPINFOHEADER
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true); // color planes
  view.setUint16(28, 24, true); // bits per pixel
  view.setUint32(34, pixelDataSize, true);

  const nextByte = createPrng(seed);
  for (let y = 0; y < height; y++) {
    const rowOffset = headerSize + y * rowStride;
    for (let x = 0; x < width; x++) {
      const pixelOffset = rowOffset + x * 3;
      bytes[pixelOffset] = nextByte(); // B
      bytes[pixelOffset + 1] = nextByte(); // G
      bytes[pixelOffset + 2] = nextByte(); // R
    }
  }

  return new Blob([bytes], { type: "image/bmp" });
}

describe("custom BlobRef types", () => {
  const unregisters: Array<() => void> = [];

  afterEach(() => {
    while (unregisters.length > 0) {
      unregisters.pop()?.();
    }
  });

  function registerSeededImage() {
    const unregister = registerBlobRefType({
      name: "seeded-image",
      is: isSeededImageBlobRef,
      load: generateDeterministicBmp,
    });
    unregisters.push(unregister);
    return unregister;
  }

  describe("seeded deterministic image", () => {
    it("generates byte-for-byte identical images across repeated loads", async () => {
      registerSeededImage();
      const store = createBlobStore();
      const ref = createSeededImageBlobRef(12345, 4, 4);

      const first = await store.getBlob(ref);
      const second = await store.getBlob(ref);

      expect(first).not.toBeNull();
      expect(second).not.toBeNull();
      expect(first?.type).toBe("image/bmp");
      expect(second?.type).toBe("image/bmp");

      const firstBytes = new Uint8Array(await first!.arrayBuffer());
      const secondBytes = new Uint8Array(await second!.arrayBuffer());

      // Valid BMP header ("BM") and expected size (54 header + 4 rows * 12 bytes).
      expect(firstBytes[0]).toBe(0x42);
      expect(firstBytes[1]).toBe(0x4d);
      expect(firstBytes.byteLength).toBe(54 + 4 * 12);
      expect(firstBytes).toEqual(secondBytes);
    });

    it("produces different images for different seeds", async () => {
      registerSeededImage();
      const store = createBlobStore();
      const refA = createSeededImageBlobRef(1, 4, 4);
      const refB = createSeededImageBlobRef(2, 4, 4);

      const blobA = await store.getBlob(refA);
      const blobB = await store.getBlob(refB);

      const bytesA = new Uint8Array(await blobA!.arrayBuffer());
      const bytesB = new Uint8Array(await blobB!.arrayBuffer());

      expect(bytesA).not.toEqual(bytesB);
    });
  });

  describe("type guard, schema, and discovery", () => {
    it("recognizes registered custom refs via isBlobRef and BlobRef.is", () => {
      registerSeededImage();
      const valid = createSeededImageBlobRef(7, 4, 4);

      expect(isBlobRef(valid)).toBe(true);
      expect(BlobRef.is(valid)).toBe(true);

      // Malformed refs fail the custom predicate guard.
      expect(isBlobRef({ customBlobRef: "seeded-image", seed: "bad" })).toBe(
        false
      );
      expect(isBlobRef({ customBlobRef: "unregistered" })).toBe(false);
    });

    it("validates custom refs against BlobRefSchema", () => {
      const ref = createSeededImageBlobRef(99, 8, 8);
      expect(validate(BlobRefSchema, ref)).toEqual([]);
      expect(validate(BlobRefSchema, { customBlobRef: 123 }).length).toBeGreaterThan(
        0
      );
    });

    it("discovers custom refs recursively in getBlobRefs", () => {
      registerSeededImage();
      const ref1 = createSeededImageBlobRef(10, 4, 4);
      const ref2 = createSeededImageBlobRef(20, 4, 4);

      const found = getBlobRefs({
        title: "gallery",
        items: [
          { image: ref1, label: "first" },
          { nested: { deep: ref2 } },
        ],
      });

      expect(found).toEqual([ref1, ref2]);
    });
  });

  describe("registry lifecycle and optional handlers", () => {
    it("stops recognizing and loading a type after unregister (idempotent)", async () => {
      const unregister = registerSeededImage();
      const store = createBlobStore();
      const ref = createSeededImageBlobRef(42, 4, 4);

      expect(isBlobRef(ref)).toBe(true);
      expect(await store.hasBlob(ref)).toBe(true);

      unregister();
      unregister(); // idempotent

      expect(isBlobRef(ref)).toBe(false);
      expect(await store.hasBlob(ref)).toBe(false);
      expect(await store.getBlob(ref)).toBeNull();
    });

    it("rejects empty or duplicate type names, and allows re-registration after unregister", () => {
      expect(() =>
        registerBlobRefType({
          name: "",
          is: isSeededImageBlobRef,
          load: generateDeterministicBmp,
        })
      ).toThrow(/non-empty/);

      const unregister = registerSeededImage();
      expect(() =>
        registerBlobRefType({
          name: "seeded-image",
          is: isSeededImageBlobRef,
          load: generateDeterministicBmp,
        })
      ).toThrow(/already registered/);

      unregister();
      const unregisterAgain = BlobRef.register({
        name: "seeded-image",
        is: isSeededImageBlobRef,
        load: generateDeterministicBmp,
      });
      unregisters.push(unregisterAgain);

      expect(isBlobRef(createSeededImageBlobRef(1, 2, 2))).toBe(true);
    });

    it("invokes optional hasBlob and release hooks when provided", async () => {
      let available = true;
      const onRelease = vi.fn();

      const unregister = registerBlobRefType({
        name: "seeded-image",
        is: isSeededImageBlobRef,
        load: generateDeterministicBmp,
        hasBlob: () => available,
        release: (ref) => {
          onRelease(ref);
          available = false;
        },
      });
      unregisters.push(unregister);

      const store = createBlobStore();
      const ref = createSeededImageBlobRef(5, 2, 2);

      expect(await store.hasBlob(ref)).toBe(true);
      await store.releaseBlob(ref);
      expect(onRelease).toHaveBeenCalledWith(ref);
      expect(await store.hasBlob(ref)).toBe(false);
    });
  });
});
