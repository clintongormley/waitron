import { diskFullIn } from "@waitron/shared";
import { fullDiskShaped } from "./boot-failure.js";
import { diskFullRefusal } from "./disk-full-state.js";
import "./errors.js";

/**
 * Pay for items' failure as `storage.disk_full` when it is {@link fullDiskShaped} and `venueFull`
 * answers true: SQLite refuses a temporary file it cannot make as "cannot open" (14), which the
 * store does not map, so `note` stands in for the store's notice. `venueFull` answers only whether
 * the venue's folder has under FULL_DISK_BYTES free.
 */
export async function itemsOnFullDisk<T>(
  venueFull: (() => Promise<boolean>) | undefined,
  work: () => Promise<T>,
  note: () => void = () => {},
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (diskFullIn(error)) throw error;
    if (!fullDiskShaped(error) || (await venueFull?.()) !== true) throw error;
    note();
    throw diskFullRefusal();
  }
}
