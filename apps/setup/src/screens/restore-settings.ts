import { isRecoveryAnswer } from "./done-answers.js";
import { html, type LitElement } from "lit";
import {
  EMPTY_REQUIRED,
  submitOnEnter,
  tickListRows,
  type MasterKeyChangeDetail,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-master-key-input.js";
import { MAX_PACK_PDF } from "@waitron/recovery-pack/src/pack-file.js";
import { loadRecoveryPackReader } from "@waitron/recovery-pack/src/load-pack-reader.js";
import { recoveryStatus, unreadableSetupReply } from "../first-setup-reply-words.js";
import type { SetupApi, ApiError } from "../api/client.js";
import type { FirstSetupResolutionSnapshot } from "../api/first-setup-types.js";
import { initialOwnerWords } from "../i18n/initial-owner-strings.js";
import { keyFieldWords, refusedKeyName } from "../i18n/master-key-words.js";
import { currentLocale, t } from "../i18n/t.js";

export type RecoveryHost = LitElement & {
  api: SetupApi;
  page: Pick<Location, "protocol" | "assign">;
};

export class RestoreSettings {
  unusable = false;
  private key = "";
  private checked = new Set<string>();
  private attempted = false;
  private wrong?: string | null;
  private expectedName?: string;
  constructor(private failure?: "shell.configuration.disk_full" | "shell.provision.failed") {}
  private sending = false;
  private restarting = false;
  private slow = false;

  render(
    host: RecoveryHost,
    inspection: FirstSetupResolutionSnapshot,
    focus: (name: string) => Promise<void>,
    refresh: () => void,
    alternative?: string,
  ) {
    const words = initialOwnerWords(currentLocale());
    const field = keyFieldWords();
    const root = host.shadowRoot!;
    const update = () => host.requestUpdate();
    const submit = async () => {
      if (this.sending) return;
      this.attempted = true;
      this.failure = undefined;
      update();
      const input = root.querySelector("wt-master-key-input")!;
      if (!this.key) return input.focus();
      if (!this.checked.size)
        return root.querySelector<HTMLInputElement>("input[type=checkbox]")!.focus();
      this.sending = true;
      try {
        await host.api.restoreSettings(inspection, this.key).catch((error: unknown) => {
          if (!unreadableSetupReply(error)) throw error;
        });
      } catch (error) {
        this.sending = false;
        const refusal = error as ApiError;
        if (refusal.code === "setup.attempt_conflict") return refresh();
        if (refusal.code === "backup.artifact_invalid") {
          this.unusable = true;
          this.key = "";
          update();
          return focus("recovery-title");
        }
        if (refusal.code === "promotion.break_glass_invalid") {
          input.clear();
          this.wrong = refusedKeyName(refusal) ?? null;
          this.expectedName = this.wrong ?? undefined;
          update();
          await host.updateComplete;
          await input.updateComplete;
          await input.shadowRoot!.querySelector("wt-input")!.updateComplete;
          input.focus();
        } else {
          this.failure =
            refusal.code === "storage.disk_full"
              ? "shell.configuration.disk_full"
              : "shell.provision.failed";
          update();
        }
        return;
      }
      this.key = "";
      this.restarting = true;
      update();
      void focus("restart-title");
      const start = performance.now();
      while (host.isConnected) {
        if ((await host.api.getBoxHealth(AbortSignal.timeout(3000))) !== "waiting") {
          if (host.isConnected) host.page.assign("/");
          return;
        }
        if (this.slow) {
          if ((await recoveryStatus(host.api))?.resolution) {
            if (host.isConnected) refresh();
            return;
          }
          const recovery = await host.api
            .getRecoveryStatus(AbortSignal.timeout(3000))
            .catch(() => undefined);
          if (isRecoveryAnswer(recovery)) {
            if (host.isConnected) host.page.assign("/");
            return;
          }
        }
        if (!this.slow && performance.now() - start >= 60000) {
          this.slow = true;
          update();
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    };
    if (this.restarting)
      return html`<h1 data-test="restart-title" tabindex="-1">${words.restartTitle}</h1>
        <p role="status">
          <wt-spinner></wt-spinner> ${this.slow ? t("provisioning.slow") : words.continues}
        </p>`;
    if (host.page.protocol !== "https:")
      return html`<p>${words.secureSetup}</p>
        <a data-test="secure-connection" href="/setup/connection">${words.secureConnection}</a>`;
    return html`<h2 class="confirm-heading">${alternative ?? words.settingsRestoreHeading}</h2>
      <p>${words.settingsNothingLost}</p>
      <p>${words.settingsNeedKey}</p>
      <wt-master-key-input
        class="field"
        required
        .copy=${field}
        .readPack=${loadRecoveryPackReader}
        .maxPdfBytes=${MAX_PACK_PDF}
        .keyName=${this.expectedName}
        .attempted=${this.attempted}
        ?disabled=${this.sending}
        .error=${this.wrong !== undefined ? field.wrongKey(this.wrong) : this.attempted && !this.key ? EMPTY_REQUIRED : ""}
        @keydown=${(event: KeyboardEvent) => submitOnEnter(event, root.querySelector("[data-test=restore-settings]"))}
        @wt-change=${(event: CustomEvent<MasterKeyChangeDetail>) => {
          event.stopPropagation();
          this.key = event.detail.masterKey ?? "";
          this.wrong = undefined;
          this.failure = undefined;
          update();
        }}
      ></wt-master-key-input>
      <fieldset class="tick-list tick-list-full-size">
        <legend>${words.settingsRestoreHeading}</legend>
        ${tickListRows({
          name: "settings",
          inputIdPrefix: "settings-",
          disabled: this.sending,
          rows: [
            {
              id: "alone",
              label: words.settingsNoOther,
              description: words.onlyOne,
              required: true,
              error: this.attempted && !this.checked.size ? EMPTY_REQUIRED : undefined,
            },
          ],
          getSelected: () => this.checked,
          change: (selected) => {
            this.checked = new Set(selected);
            this.failure = undefined;
            update();
          },
        })}
      </fieldset>
      <wt-form-actions .error=${this.failure ? t(this.failure) : ""}>
        <wt-button
          variant="primary"
          data-test="restore-settings"
          ?loading=${this.sending}
          @click=${submit}
          >${words.settingsRestore}</wt-button
        >
      </wt-form-actions>`;
  }
  get waiting() {
    return this.restarting;
  }
}
