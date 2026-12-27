import type { SetupApi } from "../api/client.js";
import type { FirstSetupResolutionSnapshot, FirstSetupStatus } from "../api/first-setup-types.js";
import { unreadableSetupReply } from "../first-setup-reply-words.js";

const recoveryDestination = "waitron-setup-after-recovery";

function unclaimed(first: FirstSetupStatus | undefined) {
  return first?.claimed === false && !first.busy && !first.conflict;
}

export function takeRecoveryDestination(first: FirstSetupStatus) {
  if (first.busy || first.resolution) return undefined;
  const saved = sessionStorage.getItem(recoveryDestination);
  if (saved !== null) sessionStorage.removeItem(recoveryDestination);
  if (unclaimed(first) && (saved === "role" || saved === "mode")) return saved;
  return undefined;
}

export async function sendRecovery(
  api: SetupApi,
  snapshot: FirstSetupResolutionSnapshot,
  sales: boolean,
  confirmed: boolean,
  destination: "role" | "mode",
) {
  sessionStorage.setItem(recoveryDestination, destination);
  try {
    await api.recoverFirstSetup(snapshot, sales, confirmed);
  } catch (error) {
    if (unreadableSetupReply(error)) return;
    sessionStorage.removeItem(recoveryDestination);
    throw error;
  }
}

export async function waitForRecovery(api: SetupApi, current: () => boolean) {
  const deadline = performance.now() + 60_000;
  while (current() && performance.now() < deadline) {
    const first = await api
      .firstSetupStatus(undefined, AbortSignal.timeout(3000))
      .catch(() => undefined);
    if (unclaimed(first)) return current();
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return false;
}
