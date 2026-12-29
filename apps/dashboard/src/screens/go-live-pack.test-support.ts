import { vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { MadeRecoveryPack, RecoveryPackStatus } from "../api/backup-api.js";
import type { GoLivePack } from "./go-live-pack.js";

export const KEY = "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5";
const NAME = "2026-12-29 · QZJV";
export const LOST = { code: "connection.failed" };
export const TAKEN = {
  code: "recovery.pack_invalid",
  params: { reason: "already_taken" },
  status: 409,
};

/** The box's answer when it reads which key it uses: the shown pack's, or an older one. */
export const boxStatus = (current: boolean, waiting = false): RecoveryPackStatus => ({
  latest: null,
  cloudMissing: false,
  copiesChanged: false,
  keep: null,
  backupsUseOlderKey: false,
  masterKey: { name: current ? NAME : "2026-10-12 · ABCD", pack: 4 },
  newKeyWaiting: waiting,
  timeZone: "Europe/Madrid",
  backupKey: null,
});

export function packApi() {
  return {
    makeRecoveryPack: vi.fn<(body: unknown) => Promise<MadeRecoveryPack>>().mockResolvedValue({
      pdf: new Blob(["%PDF-1.7 pack"], { type: "application/pdf" }),
      number: 4,
      madeAt: "2026-12-29T09:00:00.000Z",
      masterKey: { key: KEY, name: NAME },
    }),
    markRecoveryPackReceived: vi
      .fn<(number: number, key: string, signal?: AbortSignal) => Promise<undefined>>()
      .mockResolvedValue(undefined),
    getRecoveryPackStatus: vi
      .fn<() => Promise<RecoveryPackStatus>>()
      .mockResolvedValue(boxStatus(false)),
    reportSetupPackUse: vi.fn<(key: string) => Promise<boolean>>().mockResolvedValue(true),
  };
}

const box = (el: GoLivePack) => el.shadowRoot!.querySelector("wt-master-key-box")?.shadowRoot;
export const shownKey = (el: GoLivePack) => box(el)?.querySelector("[data-test=master-key]");
export const button = (el: GoLivePack, name: string) =>
  (el.shadowRoot!.querySelector(`wt-button[data-test=${name}]`) ??
    box(el)?.querySelector(`wt-button[data-test=${name}]`) ??
    null) as HTMLElementTagNameMap["wt-button"] | null;

export async function press(el: GoLivePack, name: string) {
  await userEvent.click(button(el, name)!);
  await el.updateComplete;
}
