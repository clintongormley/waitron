import { networkStatus } from "./installer-network.mjs";
import { installerStatus } from "./installer-policy.mjs";

/** Local display only. The public status must never identify the venue.
 * @param {import("./installer-policy.mjs").InstallerState} state
 * @param {import("./installer-network.mjs").NetworkState|null} network for the current network search
 * @param {{keyboardConnected?:boolean, bootFailed?:boolean, address?:string|null, hotspotActive?:boolean}} local  address: where a phone on the same network opens the box's page; hotspotActive: the installer's Wi-Fi is really open
 */
export function installerScreen(
  state,
  network = null,
  { keyboardConnected = false, bootFailed = false, address = null, hotspotActive = false } = {},
) {
  const { stage, hardware, notLocked, stopReason, releaseVersion, safeToRemove } =
    installerStatus(state);
  const returning = stage === "waitron-found" || stage === "reinstall-screen";
  const asking = stage === "not-locked";
  const search = network === null ? null : networkStatus(network);
  // The search says "hotspot" even on a box whose Wi-Fi never opened.
  const unopened = asking && search?.stage === "hotspot" && !hotspotActive;
  const failed = stage === "booting" && bootFailed;
  const disk = state.target?.recognised ?? null;
  // Early removal stops the policy before it updates the stick flag.
  const usbPresent = state.usbPresent && stopReason !== "usb-removed-early";
  const removable = safeToRemove || (failed && state.ramReady);
  const removal = stage === "remove-usb" ? "required" : removable && usbPresent ? "allowed" : null;
  return {
    stage: failed ? "refused" : stage,
    disk: disk === "bitlocker" ? "windows" : disk,
    keyboardConnected,
    showStopKey:
      keyboardConnected &&
      (asking || stage === "erase-countdown" || (stage === "waitron-found" && hardware === null)),
    usbPresent,
    hardware,
    notLocked,
    address: asking ? address : null,
    stopReason: failed ? "boot-failed" : stopReason,
    ...(failed && { writingStarted: state.confirmed !== null }),
    ...((stopReason === "write-failed" || stopReason === "sequence-invalid") && {
      writingStarted: state.refusal?.writingStarted !== false,
    }),
    releaseVersion,
    remainingSeconds:
      state.deadlineMs === null
        ? null
        : Math.max(0, Math.ceil((state.deadlineMs - state.atMs) / 1000)),
    returnNotice: returning
      ? { tag: state.target?.venueTag ?? null, reinstallBlockedBy: hardware }
      : null,
    network: (asking || stage === "network") && !unopened ? search : null,
    removal,
  };
}
