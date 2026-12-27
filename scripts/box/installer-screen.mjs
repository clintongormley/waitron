import { networkStatus } from "./installer-network.mjs";
import { installerStatus } from "./installer-policy.mjs";

/** Local display only. The public status must never identify the venue.
 * @param {import("./installer-policy.mjs").InstallerState} state
 * @param {import("./installer-network.mjs").NetworkState|null} network for the current network search
 */
export function installerScreen(state, network = null) {
  const { stage, hardware, stopReason, releaseVersion, safeToRemove } = installerStatus(state);
  const returning = stage === "waitron-found" || stage === "reinstall-screen";
  const removal =
    stage === "remove-usb" ? "required" : safeToRemove && state.usbPresent ? "allowed" : null;
  return {
    stage,
    hardware,
    stopReason,
    releaseVersion,
    remainingMs: state.deadlineMs === null ? null : Math.max(0, state.deadlineMs - state.atMs),
    returnNotice: returning
      ? { tag: state.target?.venueTag ?? null, reinstallBlockedBy: hardware }
      : null,
    network: stage === "network" && network !== null ? networkStatus(network) : null,
    removal,
  };
}
