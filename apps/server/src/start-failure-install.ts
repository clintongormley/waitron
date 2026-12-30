import { readGoLiveSwap } from "@waitron/provisioning";
import type { BoxHostClient } from "./box-host-client.js";
import { runningVersion } from "./recovery-state.js";
import type { StartFailureBox } from "./start-failure-box.js";

export type InstallHost = Pick<BoxHostClient, "readUpgradeSettings" | "upgradeStatus">;
/** When a main box installs a repaired version. Undefined: not tonight, or not known, so the page
 * promises nothing. */
export type InstallsItself = "tonight" | "off" | undefined;

/** The host alone decides, within the saved hours (`scripts/box/upgrades`): this rules out some
 * of its refusals, not all. Never rejects. */
export async function installsItself(
  host: InstallHost,
  stateDir: string,
  { alone }: StartFailureBox,
): Promise<InstallsItself> {
  try {
    const asked = [host.readUpgradeSettings?.(), host.upgradeStatus?.()] as const;
    const [saved, upgrade] = await Promise.all(asked);
    if (!saved?.ok) return undefined;
    const { automatic, start } = saved.settings;
    if (!automatic || start === null) return "off";
    if (!upgrade || upgrade.unread || upgrade.installing || !alone) return undefined;
    const swap = await readGoLiveSwap(stateDir);
    if (!runningVersion() || (swap && !swap.opened)) return undefined;
    return start >= "20:00" || start < "07:00" ? "tonight" : undefined;
  } catch {
    return undefined;
  }
}
