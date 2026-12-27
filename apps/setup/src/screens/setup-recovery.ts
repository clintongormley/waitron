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

import { html, nothing, type LitElement } from "lit";
import { tickListStyles } from "@waitron/ui";
import { currentLocale, t } from "../i18n/t.js";
import { initialOwnerWords } from "../i18n/initial-owner-strings.js";
import { focusOldBoxQuestion, oldBoxQuestion, oldBoxStyles } from "./old-box-question.js";
import type { ApiError } from "../api/client.js";

export class SetupRecovery {
  static styles = [tickListStyles, oldBoxStyles];
  private phase: "ready" | "sending" | "waiting" | "offline" | "full" | "failed" = "ready";
  private successor?: string | null;
  private checked = false;
  private invalid = false;
  private destination: "role" | "mode" = "mode";

  render(
    host: LitElement,
    api: SetupApi,
    inspection: FirstSetupResolutionSnapshot,
    sales: boolean,
    arrive: (screen: "role" | "mode" | "connection") => void,
  ) {
    const words = initialOwnerWords(currentLocale());
    const update = () => host.requestUpdate();
    const current = () => host.isConnected;
    const run = async (target: "role" | "mode") => {
      if (this.phase === "sending" || this.phase === "waiting") return;
      if (this.successor !== undefined && !this.checked) {
        this.invalid = true;
        return update();
      }
      this.destination = target;
      if (this.phase !== "offline") {
        this.phase = "sending";
        update();
        const { inspectionId, revision, ownerGeneration } = inspection;
        try {
          await sendRecovery(
            api,
            { inspectionId, revision, ownerGeneration },
            sales,
            this.checked,
            target,
          );
        } catch (error) {
          const { code, params } = error as ApiError;
          if (code === "setup.connection_insecure") return arrive("connection");
          this.phase = code === "storage.disk_full" ? "full" : "failed";
          if (code === "restore.successor_unconfirmed") {
            this.phase = "ready";
            this.successor =
              typeof params?.successorNodeId === "string" ? params.successorNodeId : null;
            this.checked = false;
            update();
            await host.updateComplete;
            if (current()) focusOldBoxQuestion(host.shadowRoot!, "successor");
          }
          return update();
        }
      }
      this.phase = "waiting";
      update();
      if (await waitForRecovery(api, current)) {
        sessionStorage.removeItem(recoveryDestination);
        arrive(target);
      } else {
        this.phase = "offline";
        update();
      }
    };
    const offline = this.phase === "offline";
    const full = this.phase === "full";
    const waiting = this.phase === "waiting";
    const sending = this.phase === "sending";
    const title = sales ? words.restaurantClosed : words.setupStopped;
    const error = offline
      ? words.boxMissing
      : this.phase === "failed"
        ? t("shell.provision.failed")
        : "";
    return html`<section data-test="screen-first-owner">
      <h1>
        ${waiting || offline ? (this.destination === "mode" ? words.startingAgain : words.recoverBackup) : title}
      </h1>
      ${
        waiting
          ? html`<p role="status"><wt-spinner></wt-spinner> ${words.boxRestarting}</p>`
          : offline
            ? nothing
            : full
              ? html`<p>${t("shell.configuration.disk_full")}</p>`
              : html` <p>${sales ? words.salesWarning : words.cannotContinue}</p>
                  <p>${sales ? words.withoutBackup : words.startOptions}</p>
                  ${oldBoxQuestion({
                    successorNodeId: this.successor,
                    reason: words.otherBox,
                    liveSince: undefined,
                    liveUnknown: false,
                    checked: this.checked,
                    invalid: this.invalid,
                    onChange: (value) => {
                      this.checked = value;
                      this.invalid = false;
                      update();
                    },
                  })}`
      }
      ${
        waiting
          ? nothing
          : html`<wt-form-actions .error=${error}>
              ${
                offline || full
                  ? html`<wt-button data-test="retry-recovery" @click=${() => run(this.destination)}
                      >${t("connect.try_again")}</wt-button
                    >`
                  : html` <wt-button
                        data-test="start-again"
                        slot=${sales ? "cancel" : ""}
                        variant=${sales ? "ghost" : "primary"}
                        ?disabled=${sending}
                        @click=${() => run("mode")}
                        >${sales ? words.setupAgain : words.startAgain}</wt-button
                      >
                      ${sales ? html`<wt-button data-test="recover-backup" ?disabled=${sending} @click=${() => run("role")}>${words.recoverBackup}</wt-button>` : nothing}`
              }
            </wt-form-actions>`
      }
    </section>`;
  }
}
