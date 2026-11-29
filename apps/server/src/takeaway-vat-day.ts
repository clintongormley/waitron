import type { Transaction } from "@waitron/db";
import type { TrustedClock } from "@waitron/fiscal";
import { venueDateAt, venueDateOrNullAt } from "@waitron/menu";
import { AppError } from "@waitron/shared";
import type { MenuApiDeps } from "./menu-api-deps.js";
import "./errors.js";

/** The day a takeaway-rate write starts from: the venue's calendar day, at `at` (one reading of the
 * clock issue reads), in the zone issue reads. Refused while the start waits for its time, since an
 * unconfirmed clock could date the row on the wrong day. */
export async function takeawayVatDay(
  tx: Transaction,
  deps: Pick<MenuApiDeps, "clock" | "clockUnconfirmed">,
  at: Date = deps.clock.now().instant,
): Promise<string> {
  if (deps.clockUnconfirmed()) throw new AppError("clock.unconfirmed", {});
  return venueDateAt(tx, at);
}

/** {@link takeawayVatDay} for display only: answered while the time waits, and null while the saved
 * zone is broken, so the menu settings still load. */
export async function takeawayVatToday(
  tx: Transaction,
  clock: Pick<TrustedClock, "now">,
): Promise<string | null> {
  return venueDateOrNullAt(tx, clock.now().instant);
}
