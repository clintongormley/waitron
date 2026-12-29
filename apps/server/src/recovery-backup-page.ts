import { BACKUP_FAILURES } from "@waitron/shared/src/i18n/backup-failures.js";
import { formLine, type BoxMessage } from "./guide-pages.js";
import { escapeHtml as html } from "./html-page.js";
import { RECOVERY_BACKUP_WORDS } from "./i18n/recovery-backup.js";
import { START_AGAIN_PAGE_WORDS } from "./i18n/start-again-page.js";
import { WAITING_PAGE_WORDS } from "./i18n/waiting-page.js";
import { administratorPasswordField, type AdministratorView } from "./recovery-administrator.js";
import { address } from "./start-failure-page.js";

export function backupForm(
  { locale, message }: AdministratorView,
  altered: boolean,
  preparationFailed = false,
): BoxMessage {
  const words = RECOVERY_BACKUP_WORDS[locale];
  const shared = START_AGAIN_PAGE_WORDS[locale];
  const wrong = message?.kind === "wrongPassword";
  const missing = message?.kind === "passwordMissing";
  const error = preparationFailed
    ? formLine(BACKUP_FAILURES[locale]["backup.download.notice_failed"])
    : !message || wrong || missing
      ? ""
      : formLine(
          message.kind === "throttled"
            ? shared.throttled(message.minutes)
            : WAITING_PAGE_WORDS[locale].carryOn.failed,
        );
  const lines = [words.where, words.keep, altered ? words.altered : words.key];
  return {
    title: words.save,
    body:
      lines.map((line) => `<p class="line">${html(line)}</p>`).join("") +
      `
<form method="post" action="/recovery-api/backup" class="box-form" novalidate>
${administratorPasswordField(locale, message, "backup-password")}
${error}<div class="foot"><a class="quiet" href="${address(locale)}">${html(words.cancel)}</a>
<button type="submit" name="choice" value="move">${html(words.save)}</button></div></form>`,
    style: `.box-form .foot button { margin: 0; }
.form-message + .foot { margin-block-start: 0; }`,
  };
}

import { formatBytes, type SupportedLocale } from "@waitron/shared";
import { START_FAILURE_CAUSE_WORDS } from "./i18n/start-failure-page.js";
import { alteredProtection, failedUpdate } from "./start-failure-cause.js";
import type { RecoveryState } from "./recovery-state.js";
import { otherBoxSections } from "./start-failure-page.js";

export type BackupOffer =
  | true
  | { name: string; bytes: number }
  | { cause: "damaged" | "no_key" | "older_key" | "no_room" | "over_limit" };
export function backupOffer(
  locale: SupportedLocale,
  state: RecoveryState,
  title: string,
  lines: string,
  retry: string,
  rows: string,
  result: BackupOffer,
): BoxMessage {
  const words = RECOVERY_BACKUP_WORDS[locale];
  const { recoverElsewhere, join, shutDown, salesLost, openSetup, chooseJoin } =
    START_FAILURE_CAUSE_WORDS[locale];
  const older = otherBoxSections([
    { title: recoverElsewhere, join, line: salesLost, steps: [shutDown, openSetup, chooseJoin] },
  ]);
  if (result !== true && "cause" in result) {
    const refusal = formLine(
      result.cause === "damaged"
        ? words.damaged
        : BACKUP_FAILURES[locale][`backup.download.refused.${result.cause}`],
    );
    return {
      title,
      body: failedUpdate(state) ? refusal + rows : lines + refusal + retry + rows + older,
    };
  }
  const saved = result !== true;
  const check = saved
    ? html(
        words.check +
          ": " +
          result.name.split("T")[0] +
          "…, " +
          formatBytes(result.bytes, locale) +
          ".",
      )
    : "";
  const button = `<a class="box-button${saved ? " secondary" : ""}" href="${address(locale, undefined, { backup: "" })}">${html(saved ? words.again : words.save)}</a>`;
  const section =
    failedUpdate(state) || alteredProtection(state)
      ? (saved
          ? `<p class="line">${check}</p>` +
            (alteredProtection(state) ? `<p class="line">${html(words.altered)}</p>` : "")
          : "") +
        `<div class="main-action">${button}</div>` +
        (alteredProtection(state) ? older : "")
      : `<h2>${html(recoverElsewhere)}</h2><p class="line">${html(words.sales)}</p>
<ol class="steps"><li>${saved ? check + "<br>" : ""}${button}</li><li>${html(saved ? words.off : shutDown)}</li><li>${html(words.setup)}</li>
<li>${html(words.choose).replace("{join}", `<strong>${html(join)}</strong>`)}</li></ol>`;
  return {
    title,
    body: lines + retry + rows + section,
    style: `.main-action { margin-block-start: var(--wt-space-4); }
main { overflow-wrap: anywhere; }
.steps .box-button.secondary { margin-block-start: var(--wt-space-2); }
.steps .box-button { margin: 0; }
.steps li:has(> .box-button) { margin-block-end: var(--wt-space-1); }`,
  };
}

export function preparingBackup(locale: SupportedLocale): BoxMessage {
  const words = RECOVERY_BACKUP_WORDS[locale];
  return {
    title: words.save,
    body: `<p role="status" class="line"><span class="spinner" aria-hidden="true"></span>${html(words.preparing)}</p>
<form class="box-form" method="post" action="/recovery-api/backup/cancel"><button class="secondary">${html(words.cancel)}</button></form>
<script>(() => {
  let started = false;
  const poll = async () => {
    try {
      const response = await fetch("/recovery-api/backup/progress");
      if (!response.ok) return location.reload();
      const { status } = await response.json();
      if (status !== "making" && status !== "ready") return location.reload();
      if (status === "ready" && !started) {
        started = true;
        document.querySelector("form").hidden = true;
        const link = document.createElement("a");
        link.href = "/recovery-api/backup/file";
        link.download = "";
        link.click();
      }
    } catch {}
    setTimeout(poll, 750);
  };
  poll();
})();</script>`,
  };
}
