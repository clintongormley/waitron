import { generationPrefix, writePointer, type SignedPointer } from "@waitron/stream";
import {
  createMemoryObjectStore,
  type MemoryObjectStore,
} from "@waitron/stream/testing/memory-store.js";

/**
 * A memory bucket holding `pointer`, whose generation's one change file was written at
 * `lastChangeAt` on the bucket's clock. The bucket's clock then reads `now`.
 */
export async function locationWrittenAt(
  pointer: SignedPointer,
  lastChangeAt: Date,
  now: () => Date = () => new Date(),
): Promise<MemoryObjectStore> {
  let clock = () => lastChangeAt;
  const store = createMemoryObjectStore({ now: () => clock() });
  await writePointer(store, pointer.body.streamId, pointer, null);
  await store.put(
    `${generationPrefix(pointer.body.generation)}ltx/0/0000000000000001.ltx`,
    Uint8Array.from([1]),
  );
  clock = now;
  return store;
}
