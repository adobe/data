// © 2026 Adobe. MIT License. See /LICENSE for details.

export {
  type BlobStore,
  type CustomBlobRef,
  type CustomBlobRefHandler,
  BlobRef,
  blobStore,
  isBlobRef,
  BlobRefSchema,
  registerBlobRefType,
} from "./blob-store.js";
export { getBlobRefs, getDataCache, type DataCache } from "./data-cache.js";
export {
  type MemoryAllocator,
  createSimpleMemoryAllocator,
  createWasmMemoryAllocator,
  createSharedArrayBufferAllocator,
  isSharedArrayBufferAllocatorSupported,
  defaultMemoryAllocator,
  type SharedArrayBufferAllocatorOptions,
  type WasmMemoryAllocatorOptions,
} from "./memory-allocator.js";
export * from "./functions/index.js";
