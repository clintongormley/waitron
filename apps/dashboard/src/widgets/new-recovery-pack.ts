import type { ReactiveControllerHost, TemplateResult } from "lit";
import { html, nothing } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { confirmedPack } from "@waitron/dashboard-kit";
import type { MasterKeyUsedDetail } from "@waitron/ui";
import "@waitron/ui/src/components/wt-banner.js";
import "@waitron/ui/src/components/wt-master-key-box.js";
import { packKeyDate } from "@waitron/recovery-pack/src/i18n/pack-words.js";
import type { DashboardApi } from "../api/client.js";
import type { MadeRecoveryPack, RecoveryPackStatus } from "../api/backup-api.js";
import { wasSignInCancelled } from "../api/fresh-sign-in.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { packDownloadName } from "./recovery-pack-words.js";

export type PackApi = Pick<
  DashboardApi,
  "reportSetupPackUse" | "makeRecoveryPack" | "markRecoveryPackReceived" | "getRecoveryPackStatus"
>;
type NewKeyPack = MadeRecoveryPack & { masterKey: { key: string; name: string } };
type ShownPack = { key: string; name: string; url: string; fileName: string };

/** "not-kept": the box answered that it kept the current key; "not-known": it could not tell;
 * undefined: the pack was forgotten meanwhile. */
type Confirmed = "shown" | "not-known" | "not-kept" | "taken" | undefined;
/** `made`: a pack without a new master key. */
type Made = Confirmed | "cancelled" | "lost" | { refused: unknown } | { made: MadeRecoveryPack };

type Host = ReactiveControllerHost & { api: PackApi };
interface Listeners {
  changed: () => void;
  status?: (status: RecoveryPackStatus) => void;
  /** The box took the new master key. */
  confirmed?: (api: PackApi, made: MadeRecoveryPack) => void;
}

/** A refusal envelope carries the status the box answered with; a lost answer has none. */
export function answeredByBox(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    typeof (error as { status?: unknown }).status === "number"
  );
}

export function packRefusalText(error: unknown): string {
  const code = codeOf(error, "server.internal");
  return code === "recovery.rate_limited" ? t("recovery_pack_dialog.limited") : codeMessage(code);
}

/**
 * Makes a recovery pack and, when it has a new master key, confirms that key with the box and holds
 * it while the host shows it. Nothing else holds the key, so the host calls `forget` when it stops
 * showing it.
 */
export class NewRecoveryPack {
  shown: ShownPack | null = null;
  used = false;
  /** The latest report that the shown pack was used: whether the box accepted it. */
  reported?: Promise<boolean>;
  #backupKeyUnchanged = false;
  #diskRefusal: "unavailable" | "retry" | undefined;
  #pendingOnly = false;
  /** Draws a repeated "not-known" anew, so it is announced again. */
  #notKnowns = 0;
  #generation = 0;
  /** The new master key's pack while the box has not confirmed taking it. */
  #unconfirmed: NewKeyPack | null = null;
  /** Drops the confirm still out: the box refuses a confirm whose request is gone before it takes
   * the key. */
  #confirming: AbortController | null = null;
  readonly #host: Host;
  readonly #on: Listeners;

  constructor(host: Host, on: Listeners) {
    this.#host = host;
    this.#on = on;
  }

  /** A master key that may be the box's, and that nobody has saved, would be lost now. */
  get unkept(): boolean {
    return (this.#confirming !== null || this.shown !== null) && !this.used;
  }

  forget(): void {
    this.#generation++;
    this.#unconfirmed = null;
    this.#confirming?.abort();
    this.#confirming = null;
    this.reported = undefined;
    this.#forgetShown();
  }

  #forgetShown(): void {
    if (this.shown) URL.revokeObjectURL(this.shown.url);
    this.shown = null;
    this.used = false;
    this.#backupKeyUnchanged = false;
    this.#host.requestUpdate();
  }

  #changed(): void {
    this.#on.changed();
    this.#host.requestUpdate();
  }

  #alreadyTaken(error: unknown): boolean {
    return (
      this.#pendingOnly &&
      codeOf(error) === "recovery.pack_invalid" &&
      (error as { params?: { reason?: unknown } }).params?.reason === "already_taken"
    );
  }

  async make(body: Parameters<PackApi["makeRecoveryPack"]>[0]): Promise<Made> {
    const generation = this.#generation;
    const { api } = this.#host;
    this.#pendingOnly = "pendingOnly" in body;
    let made;
    try {
      made = await api.makeRecoveryPack(body);
    } catch (error) {
      if (generation !== this.#generation) return;
      if (this.#pendingOnly && wasSignInCancelled(error)) return "cancelled";
      if (answeredByBox(error)) return this.#alreadyTaken(error) ? "taken" : { refused: error };
      await this.#readStatus(api, generation);
      return generation === this.#generation ? "lost" : undefined;
    }
    if (generation !== this.#generation) return;
    if (!("newMasterKey" in body) || !made.masterKey) return { made };
    this.#unconfirmed = { ...made, masterKey: made.masterKey };
    return this.#confirm(api, generation, this.#unconfirmed);
  }

  /** Sends back again the key the box has not confirmed taking. */
  async confirmAgain(): Promise<Confirmed> {
    if (!this.#unconfirmed) return;
    return this.#confirm(this.#host.api, this.#generation, this.#unconfirmed);
  }

  /** Sends the shown key back, which is when the box takes it. */
  async #confirm(api: PackApi, generation: number, made: NewKeyPack): Promise<Confirmed> {
    const confirming = new AbortController();
    this.#confirming = confirming;
    this.#changed();
    const answer = await this.#markReceived(
      api,
      made.number,
      made.masterKey.key,
      confirming.signal,
    );
    if (answer === "taken") {
      if (generation !== this.#generation) return;
      this.#confirming = null;
      this.#unconfirmed = null;
      this.#forgetShown();
      this.#changed();
      return "taken";
    }
    const diskRefusal = typeof answer === "string" ? answer : undefined;
    let confirmed = answer !== null && diskRefusal === undefined;
    let after: RecoveryPackStatus | null = null;
    if (!confirmed) {
      if (generation !== this.#generation) return;
      after = await this.#readStatus(api, generation);
      if (generation !== this.#generation) return;
      confirmed = confirmedPack(after, made.masterKey.name, made.number);
    }
    if (confirmed) {
      this.#unconfirmed = null;
      this.#on.confirmed?.(api, made);
    }
    if (generation !== this.#generation) return;
    this.#confirming = null;
    this.#diskRefusal = confirmed ? undefined : diskRefusal;
    if (!confirmed) this.#notKnowns++;
    const kept =
      !confirmed &&
      after !== null &&
      !after.newKeyWaiting &&
      after.masterKey?.name !== made.masterKey.name;
    if (kept) {
      this.#unconfirmed = null;
      this.#forgetShown();
    } else {
      this.#backupKeyUnchanged =
        answer === null || typeof answer === "string"
          ? after?.backupKey?.fromCurrentMasterKey === false || after?.backupsUseOlderKey === true
          : answer?.backupKeyChanged === false;
      this.shown ??= {
        key: made.masterKey.key,
        name: made.masterKey.name,
        url: URL.createObjectURL(made.pdf),
        fileName: packDownloadName(made),
      };
    }
    this.#changed();
    return kept ? "not-kept" : confirmed ? "shown" : "not-known";
  }

  async #markReceived(
    api: PackApi,
    number: number,
    masterKey: string,
    signal: AbortSignal,
  ): Promise<{ backupKeyChanged: false } | undefined | null | "unavailable" | "retry" | "taken"> {
    let diskRefusal: null | "unavailable" | "retry" = null;
    for (let attempt = 0; attempt < 2 && !signal.aborted; attempt++) {
      try {
        return await api.markRecoveryPackReceived(number, masterKey, signal);
      } catch (error) {
        if (this.#alreadyTaken(error)) return "taken";
        const code = codeOf(error);
        if (code === "box_host.unavailable") diskRefusal = "unavailable";
        if (code === "box_host.busy" || code === "box_host.failed") diskRefusal = "retry";
      }
    }
    return diskRefusal;
  }

  /** Hands the host the status only while the pack is not forgotten. */
  async #readStatus(api: PackApi, generation: number): Promise<RecoveryPackStatus | null> {
    let status: RecoveryPackStatus;
    try {
      status = await api.getRecoveryPackStatus();
    } catch {
      return null;
    }
    if (api !== this.#host.api || generation !== this.#generation) return null;
    this.#on.status?.(status);
    return status;
  }

  async reportUse(key: string): Promise<boolean> {
    const { api } = this.#host;
    return (await api.reportSetupPackUse(key)) || api.reportSetupPackUse(key);
  }

  /** Whether the box now uses another master key than the one shown. */
  async replaced(): Promise<boolean> {
    const status = await this.#readStatus(this.#host.api, this.#generation);
    return status !== null && this.shown !== null && status.masterKey?.name !== this.shown.name;
  }

  reportShown(): void {
    if (this.shown) this.reported = this.reportUse(this.shown.key);
  }

  /** The person has the shown pack: leaving no longer loses it. */
  keep(): void {
    this.used = true;
    this.#changed();
  }

  /** `earlier` adds the sentence about an earlier pack. */
  renderShown(earlier: boolean, used: (detail: MasterKeyUsedDetail) => void): TemplateResult {
    return html`<p>
        <span data-test="shown-lead">${t("master_key_shown.lead")}</span
        >${earlier ? " " + t("master_key_shown.earlier") : nothing}
      </p>
      <wt-banner tone="warning"
        ><span slot="message" data-test="shown-warning"
          >${t("master_key_shown.warning")}</span
        ></wt-banner
      >
      ${
        this.#backupKeyUnchanged
          ? html`<wt-banner tone="warning" role="alert"
              ><span slot="message" data-test="backup-key-unchanged">
                ${t("master_key_shown.backup_key_unchanged")}
              </span></wt-banner
            >`
          : nothing
      }
      ${this.#keyBox(used)}`;
  }

  renderNotKnown(used: (detail: MasterKeyUsedDetail) => void): TemplateResult {
    return html`${keyed(
      this.#notKnowns,
      html`<div data-test="not-known" role="alert" tabindex="-1">
        <wt-banner tone="warning" role="presentation"
          ><span slot="message">
            ${t(this.#diskRefusal ? `recovery_pack_dialog.disk_host_${this.#diskRefusal}` : "recovery_pack_dialog.not_known")}
          </span></wt-banner
        >
      </div>`,
    )}
    ${this.#keyBox(used)}`;
  }

  #keyBox(used: (detail: MasterKeyUsedDetail) => void) {
    const { shown } = this;
    if (!shown) return nothing;
    return html`<wt-master-key-box
      data-test="master-key-box"
      .masterKey=${shown.key}
      .keyName=${shown.name}
      .pdfUrl=${shown.url}
      fileName=${shown.fileName}
      .copy=${{
        name: (name: string) =>
          fill("master_key_shown.key_name", { date: packKeyDate(name, currentLocale()) }),
        download: t("master_key_shown.download"),
        print: t("master_key_shown.print"),
        copy: t("master_key_shown.copy"),
        copied: t("master_key_shown.copied"),
        downloaded: t("master_key_shown.downloaded"),
        copyFailed: t("master_key_shown.copy_failed"),
        printFailed: t("master_key_shown.print_failed"),
      }}
      @wt-master-key-used=${(event: CustomEvent<MasterKeyUsedDetail>) => used(event.detail)}
    ></wt-master-key-box>`;
  }
}
