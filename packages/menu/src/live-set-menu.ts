import type { Transaction } from "@waitron/db";
import type { PublishedSetMenu } from "@waitron/shared";
import { liveVersions } from "./menu-publication.js";

export async function readLiveSetMenu(
  tx: Transaction,
  setId: string,
  at?: Date,
): Promise<PublishedSetMenu | undefined> {
  let latest: { menuId: string; since: number; set: PublishedSetMenu } | undefined;
  for (const [menuId, release] of await liveVersions(tx, undefined, "document", at)) {
    const set = release.document?.setMenus?.[setId];
    if (!set) continue;
    const since = release.since.getTime();
    if (!latest || since > latest.since || (since === latest.since && menuId < latest.menuId))
      latest = { menuId, since, set };
  }
  return latest?.set;
}
