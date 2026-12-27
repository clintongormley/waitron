import type { FirstSetupStatus } from "../api/first-setup-types.js";

const recoveryDestination = "waitron-setup-after-recovery";

export function takeRecoveryDestination(first: FirstSetupStatus) {
  const saved = sessionStorage.getItem(recoveryDestination);
  if (saved !== null) sessionStorage.removeItem(recoveryDestination);
  if (
    first.claimed === false &&
    !first.busy &&
    !first.conflict &&
    (saved === "role" || saved === "mode")
  )
    return saved;
  return undefined;
}
