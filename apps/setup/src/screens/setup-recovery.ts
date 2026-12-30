import { isRecoveryAnswer } from "@waitron/ui/src/recovery-answer.js";
import { formatDecimalNumber, shortNodeId } from "@waitron/shared";
import type { SetupApi, SetupStatus } from "../api/client.js";
import type { FirstSetupResolutionSnapshot, FirstSetupStatus } from "../api/first-setup-types.js";
import { recoveryStatus, unreadableSetupReply } from "../first-setup-reply-words.js";

type Destination = "role" | "mode" | "connect";
const recoveryDestination = "waitron-setup-after-recovery";

function unclaimed(first: FirstSetupStatus | undefined) {
  return first?.claimed === false && !first.busy && !first.conflict;
}

export function takeRecoveryDestination(first: FirstSetupStatus) {
  if (first.busy || first.resolution) return undefined;
  const saved = sessionStorage.getItem(recoveryDestination);
  if (saved !== null) sessionStorage.removeItem(recoveryDestination);
  const url = new URL(location.href);
  if (unclaimed(first) && url.searchParams.get("recover") === "backup") {
    url.searchParams.delete("recover");
    history.replaceState(history.state, "", url);
    return "role";
  }
  if (unclaimed(first) && (saved === "role" || saved === "mode" || saved === "connect"))
    return saved;
  return undefined;
}

export async function sendRecovery(
  api: SetupApi,
  snapshot: FirstSetupResolutionSnapshot,
  sales: boolean,
  confirmed: boolean,
  destination: Destination,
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

export async function waitForRecovery(api: SetupApi, current: () => boolean, failedStart = false) {
  const deadline = performance.now() + 60_000;
  let stopped = false;
  while (current() && performance.now() < deadline) {
    const first = await recoveryStatus(api);
    if (unclaimed(first)) return current();
    if (failedStart && !first) {
      if ((await api.getBoxHealth(AbortSignal.timeout(3000))) !== "waiting") return "home";
      const recovery = await api
        .getRecoveryStatus(AbortSignal.timeout(3000))
        .catch(() => undefined);
      if (isRecoveryAnswer(recovery)) return "home";
    }
    stopped = first?.resolution === true;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return stopped && current() ? "stopped" : false;
}

import { fieldStyles } from "../form-styles.js";
import { settingsSpare } from "../i18n/settings-spare.js";
import { RestoreSettings, type RecoveryHost } from "./restore-settings.js";
import { css, html, nothing } from "lit";
import { formMessage, pageTitleStyles, tickListStyles } from "@waitron/ui";
import { matchBrowserLocale } from "../i18n/match-browser-locale.js";
import { currentLocale, t } from "../i18n/t.js";
import { initialOwnerWords } from "../i18n/initial-owner-strings.js";
import {
  focusOldBoxQuestion,
  oldBoxQuestion,
  oldBoxSentence,
  oldBoxStyles,
  revealUnansweredTick,
} from "./old-box-question.js";
import type { ApiError } from "../api/client.js";

export const boxHome = () => "/?box-language=" + currentLocale();

export class SetupRecovery {
  static query() {
    const query = new URLSearchParams(location.search);
    return query.has("recover") ? query : undefined;
  }

  static initialLocale(languages: readonly string[]) {
    const language = this.query()?.get("box-language");
    return matchBrowserLocale(language ? [language, ...languages] : languages);
  }

  static details() {
    return html`<wt-button
      class="technical-details"
      variant="ghost"
      data-test="technical-details"
      href="/?report&amp;from-setup&amp;box-language=${currentLocale()}"
      >${initialOwnerWords(currentLocale()).technicalDetails}<wt-icon name="chevron-right"></wt-icon
    ></wt-button>`;
  }

  static styles = [
    pageTitleStyles,
    fieldStyles,
    tickListStyles,
    oldBoxStyles,
    css`
      .technical-details {
        --wt-button-padding-inline: var(--wt-space-2);
        margin-inline-start: calc(-1px - var(--wt-space-2));
        margin-block-start: var(--wt-space-5);
      }
      .technical-details wt-icon {
        color: var(--wt-color-text-muted);
      }
      .recovery-write time {
        white-space: nowrap;
      }
      wt-master-key-input + .tick-list {
        margin-block-end: var(--wt-space-5);
      }
      .confirm-heading + p {
        margin-block-start: var(--wt-space-2);
      }
      .spare-steps {
        margin: var(--wt-space-3) 0 0;
        padding-inline-start: var(--wt-space-5);
        display: grid;
        gap: var(--wt-space-2);
      }
      .recovery-choices + form,
      .recovery-choices + wt-form-actions {
        margin-block-start: var(--wt-space-4);
      }
      .recovery-choices[inert] {
        opacity: var(--wt-opacity-disabled);
      }
    `,
  ];
  private phase: "ready" | "changed" | "sending" | "waiting" | "offline" | "full" | "failed";

  constructor(initial: "ready" | "changed" | "failed" = "ready") {
    this.phase = initial;
    this.repair = new RestoreSettings(initial === "failed" ? "shell.provision.failed" : undefined);
  }
  private repair: RestoreSettings;
  successor?: string | null;
  private checked = false;
  private invalid = false;
  private original: "role" | "mode" = "mode";
  private destination: Destination = "mode";

  render(
    host: RecoveryHost,
    inspection: FirstSetupResolutionSnapshot,
    sales: boolean,
    status: Pick<FirstSetupStatus, "failedStart" | "salesReadable" | "unsentRecords" | "settings">,
    focus: (name: string) => Promise<void>,
    arrive: (
      screen: Destination | "connection" | "retry" | "changed",
      status?: SetupStatus,
    ) => void,
  ) {
    const { api } = host;
    const words = initialOwnerWords(currentLocale());
    const update = () => host.requestUpdate();
    const current = () => host.isConnected;
    const run = async (target: Destination) => {
      if (this.phase === "sending" || this.phase === "waiting") return;
      if (!sales && this.successor !== undefined && !this.checked) {
        this.invalid = true;
        update();
        await host.updateComplete;
        host.shadowRoot!.querySelector<HTMLInputElement>("input[type=checkbox]")?.focus();
        return revealUnansweredTick(host.shadowRoot!);
      }
      if (target !== "connect" && this.successor === undefined) this.original = target;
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
            sales ? this.successor !== undefined : this.checked,
            target,
          );
        } catch (error) {
          const { code, params } = error as ApiError;
          if (code === "setup.attempt_conflict") return arrive(sales ? "retry" : "changed");
          if (code === "setup.connection_insecure") return arrive("connection");
          this.phase = code === "storage.disk_full" ? "full" : "failed";
          if (code === "restore.successor_unconfirmed") {
            this.phase = "ready";
            this.successor =
              typeof params?.successorNodeId === "string" ? params.successorNodeId : null;
            this.checked = false;
            update();
            if (sales) return focus("successor-heading");
            await host.updateComplete;
            if (current()) focusOldBoxQuestion(host.shadowRoot!);
          }
          update();
          if (this.phase === "full") return focus("retry-recovery");
          if (sales && this.phase === "failed") {
            if (this.successor !== undefined) return focus(target === "connect" ? "spare" : "main");
            return focus(target === "role" ? "recover-backup" : "start-again");
          }
          return;
        }
      }
      this.phase = "waiting";
      update();
      void focus("restart-title");
      const result = await waitForRecovery(api, current, status.failedStart);
      if (result === "home") {
        sessionStorage.removeItem(recoveryDestination);
        if (current()) host.page.assign(boxHome());
        return;
      }
      if (result === "stopped") {
        sessionStorage.removeItem(recoveryDestination);
        return arrive("retry");
      }
      const restarted =
        result && (await api.getStatus(AbortSignal.timeout(3000)).catch(() => undefined));
      if (!current()) return;
      if (restarted) {
        sessionStorage.removeItem(recoveryDestination);
        return arrive(target, restarted);
      }
      this.phase = "offline";
      update();
    };
    const offline = this.phase === "offline";
    const full = this.phase === "full";
    const waiting = this.phase === "waiting";
    const sending = this.phase === "sending";
    const details =
      !sending && !waiting && !offline && !this.repair.sending && !this.repair.waiting
        ? SetupRecovery.details()
        : nothing;
    const readable = status.salesReadable;
    const unsent = readable ? status.unsentRecords : undefined;
    const title = !sales
      ? words.setupStopped
      : readable === false
        ? words.restaurantClosed
        : words.didNotStart;
    const error = offline
      ? words.boxMissing
      : this.phase === "failed" || (this.phase === "changed" && !sales)
        ? t("shell.provision.failed")
        : "";
    const spare = status.settings?.spare ? settingsSpare(currentLocale()) : undefined;
    const countWords = this.successor === undefined && spare ? spare : words;
    const count =
      sales && unsent && unsent > 0
        ? unsent === 1
          ? countWords.unsentOne
          : countWords.unsentMany.replace(
              "{count}",
              formatDecimalNumber(unsent, currentLocale(), 0),
            )
        : undefined;
    if (sales && !offline && !full && !waiting) {
      if (this.successor !== undefined)
        return html`<section data-test="screen-first-owner">
          ${mainOrSpare(
            this.successor,
            sending,
            error,
            (answer) => run(answer === "spare" ? "connect" : this.original),
            () => {
              this.successor = undefined;
              this.phase = "ready";
              update();
              void focus("recovery-title");
            },
            undefined,
            count && count + " " + (unsent === 1 ? words.spareOne : words.spareMany),
          )}
        </section>`;
      const settings = status.settings;
      const canRepair = settings?.copy && !this.repair.unusable;
      const steps = spare
        ? html`<h2 class="confirm-heading">${spare.title}</h2>
            <ol class="spare-steps">
              ${spare.steps.map((step) => html`<li>${step}</li>`)}
            </ol>`
        : nothing;
      const heading = html`<h1 data-test="recovery-title" tabindex="-1">${title}</h1>
        ${
          settings
            ? html`${settings.reportSent ? html`<p>${words.reportSent}</p>` : nothing}
                ${formMessage(this.repair.unusable ? words.settingsUnusable : words.settingsFault)}
                <p>
                  ${canRepair ? words.settingsUntil : (spare?.stopped ?? words.settingsUntilChoice)}
                </p>`
            : nothing
        }`;
      const summary = html`${heading} ${count ? html`<p>${count}</p>` : nothing}`;
      if (canRepair)
        return html`<section data-test="screen-first-owner">
          ${
            this.repair.waiting
              ? html`<h1 data-test="restart-title" tabindex="-1">${words.restartTitle}</h1>`
              : html`${spare ? summary : heading}${steps}`
          }
          ${this.repair.render(host, inspection, focus, () => arrive("retry"), spare?.alternative)}
          ${details}
        </section>`;
      if (spare)
        return html`<section data-test="screen-first-owner">${summary}${steps}${details}</section>`;
      return html`<section data-test="screen-first-owner">
        ${summary} ${formMessage(error)}
        <div class="recovery-choices" ?inert=${sending}>
          <wt-choice-row
            data-test="recover-backup"
            heading=${words.recoverBackup}
            @click=${() => run("role")}
            >${words.salesWarning}</wt-choice-row
          >
          <wt-choice-row
            data-test="start-again"
            heading=${words.setupAgain}
            @click=${() => run("mode")}
            >${words.withoutBackup}</wt-choice-row
          >
        </div>
        ${
          status.failedStart
            ? html`<form action="/recovery-api/setup?box-language=${currentLocale()}" method="post">
                <input type="hidden" name="choice" value="keep" />
                <wt-form-actions>
                  <wt-button
                    slot="cancel"
                    variant="ghost"
                    data-test="back"
                    ?disabled=${sending}
                    @click=${async (event: Event) => {
                      const form = (event.currentTarget as HTMLElement).closest("form")!;
                      const health = await api.getBoxHealth(AbortSignal.timeout(3000));
                      if (!form.isConnected) return;
                      if (health === "waiting") form.requestSubmit();
                      else host.page.assign(boxHome());
                    }}
                    >${t("connect.back")}</wt-button
                  >
                </wt-form-actions>
              </form>`
            : nothing
        }
        ${details}
      </section>`;
    }
    return html`<section data-test="screen-first-owner">
      <h1 data-test="restart-title" tabindex="-1">
        ${waiting || offline ? words.restartTitle : title}
      </h1>
      ${
        waiting
          ? html`<p role="status"><wt-spinner></wt-spinner> ${words.continues}</p>`
          : offline
            ? nothing
            : full
              ? html`<p>${t("shell.configuration.disk_full")}</p>`
              : html` <p>${words.cannotContinue}</p>
                  <p>${words.startOptions}</p>
                  ${oldBoxQuestion({
                    successorNodeId: this.successor,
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
                  ? html`<wt-button
                      variant="primary"
                      data-test="retry-recovery"
                      @click=${() => run(this.destination)}
                      >${t("connect.try_again")}</wt-button
                    >`
                  : html` <wt-button
                      data-test="start-again"
                      variant="primary"
                      ?disabled=${sending || this.invalid}
                      @click=${() => run("mode")}
                      >${words.startAgain}</wt-button
                    >`
              }
            </wt-form-actions>`
      }
      ${details}
    </section>`;
  }
}

export function mainOrSpare(
  successor: string | null,
  sending: boolean,
  error: string,
  choose: (answer: "spare" | "main") => void,
  back: () => void,
  liveSince?: string,
  spareWarning?: string,
) {
  const words = initialOwnerWords(currentLocale());
  return html`
    <h1 data-test="successor-heading" tabindex="-1">
      ${successor ? words.tookOver.replace("{id}", shortNodeId(successor)) : words.anotherBox}
    </h1>
    ${liveSince === undefined ? nothing : html`<p class="recovery-write" data-test="old-box-reason">${oldBoxSentence(liveSince)}</p>`}
    <p>${words.onlyOne}</p>
    <p>${words.eitherOr}</p>
    <div class="recovery-choices" ?inert=${sending}>
      <wt-choice-row data-test="spare" heading=${words.addSpare} @click=${() => choose("spare")}
        >${spareWarning}</wt-choice-row
      >
      <wt-choice-row
        data-test="main"
        heading=${words.beMain}
        @click=${() => choose("main")}
      ></wt-choice-row>
    </div>
    <wt-form-actions .error=${error}>
      <wt-button slot="cancel" variant="ghost" data-test="back" ?disabled=${sending} @click=${back}
        >${t("connect.back")}</wt-button
      >
    </wt-form-actions>
  `;
}
