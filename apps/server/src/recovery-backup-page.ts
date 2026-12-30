import { BACKUP_FAILURES } from "@waitron/shared/src/i18n/backup-failures.js";
import { formLine, type BoxMessage } from "./guide-pages.js";
import { escapeHtml as html } from "./html-page.js";
import { RECOVERY_BACKUP_WORDS } from "./i18n/recovery-backup.js";
import { recoveryKeyField, SIGN_IN_STYLE } from "./recovery-sign-in.js";
import { WAITING_PAGE_WORDS } from "./i18n/waiting-page.js";
import { type AdministratorView } from "./recovery-administrator.js";
import type { StartFailureBox } from "./start-failure-box.js";
import { address } from "./start-failure-page.js";

export function backupForm(
  view: AdministratorView,
  altered: boolean,
  preparationFailed = false,
): BoxMessage {
  const { locale, message } = view;
  const words = RECOVERY_BACKUP_WORDS[locale];
  const wrong = message?.kind === "wrongPassword";
  const missing = message?.kind === "passwordMissing";
  const error = preparationFailed
    ? formLine(BACKUP_FAILURES[locale]["backup.download.notice_failed"])
    : !message || wrong || missing
      ? ""
      : formLine(
          message.kind === "throttled"
            ? WAITING_PAGE_WORDS[locale].carryOn.throttled(message.minutes)
            : WAITING_PAGE_WORDS[locale].carryOn.failed,
        );
  const lines = altered ? [words.where, words.altered] : [words.where];
  return {
    title: words.save,
    body:
      lines.map((line) => `<p class="line">${html(line)}</p>`).join("") +
      `
<form method="post" action="/recovery-api/backup" class="box-form" novalidate>
${recoveryKeyField(view, "backup-password")}
${error}<div class="foot"><a class="quiet" href="${address(locale, undefined, { saved: "" })}">${html(words.cancel)}</a>
<button type="submit" name="choice" value="move">${html(words.save)}</button></div></form>`,
    style: SIGN_IN_STYLE,
  };
}

import { formatRecentMinute, formatBytes, type SupportedLocale } from "@waitron/shared";
import { START_FAILURE_CAUSE_WORDS } from "./i18n/start-failure-page.js";
import { alteredProtection, beforeAlteration, isBrokenVersion } from "./start-failure-cause.js";
import type { RecoveryState } from "./recovery-state.js";
import { copyFact, choiceRows, otherBoxSections, guideButton } from "./start-failure-page.js";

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
  destination?: StartFailureBox["backupDestination"],
): BoxMessage {
  const words = RECOVERY_BACKUP_WORDS[locale];
  const { recoverElsewhere, salesLost, chooseJoin } = START_FAILURE_CAUSE_WORDS[locale];
  const altered = alteredProtection(state);
  const backupDestination = destination?.kind;
  const confirmed = destination?.confirmed;
  const fact: [string, string] | undefined = confirmed && [
    words.lastUpload,
    formatRecentMinute(confirmed.at, locale, { timeZone: confirmed.timeZone }),
  ];
  const warning = fact ? words.liveOlder : words.liveUnknown;
  const liveDestination = backupDestination === "storage" || backupDestination === "cloud";
  const older = (refusal?: string, damaged = false) => {
    const live = !damaged && liveDestination;
    const none = !damaged && backupDestination === "none";
    return altered
      ? otherBoxSections([{ ...beforeAlteration(locale), refusal }])
      : otherBoxSections([
          {
            title: recoverElsewhere,
            refusal,
            join: words.join,
            fact: live ? fact : undefined,
            line: live ? warning : none ? words.noneSent : salesLost,
            hint: live
              ? [
                  words.needKey,
                  backupDestination === "cloud" ? words.needCloud : words.needStorage,
                ].join(" ")
              : words.needKey,
            howTo: words.howTo,
            steps: [
              words.setup,
              words.off,
              live
                ? words.chooseLive
                : none
                  ? words.chooseFile
                  : damaged
                    ? words.chooseAny
                    : chooseJoin,
            ],
          },
        ]);
  };
  if (result !== true && "cause" in result) {
    const { cause } = result;
    const refusal =
      cause === "damaged"
        ? words.damaged
        : cause === "no_key" || cause === "older_key"
          ? BACKUP_FAILURES[locale]["backup.download.notice_failed"]
          : BACKUP_FAILURES[locale][`backup.download.refused.${cause}`];
    return {
      title,
      body: isBrokenVersion(state)
        ? lines + formLine(refusal) + rows
        : lines + retry + rows + older(refusal, cause === "damaged"),
    };
  }
  const saved = result !== true;
  const broken = isBrokenVersion(state);
  if (!saved && !broken && (altered || confirmed?.afterSale)) {
    return {
      title,
      body:
        lines +
        (altered ? "" : retry) +
        rows +
        older() +
        choiceRows(locale, [
          {
            query: "backup",
            name: words.save,
            detail: altered ? words.saveAltered : words.saveRow,
          },
        ]),
    };
  }
  if (broken && !saved) {
    return {
      title,
      body:
        lines +
        rows +
        choiceRows(locale, [{ query: "backup", name: words.save, detail: words.saveRow }]),
    };
  }
  let check = "";
  if (saved) {
    const { bytes, name } = result;
    const other = bytes >= 1024 ** 3 ? (bytes / 1024 ** 3) * 1e9 : (bytes / 1024 ** 2) * 1e6;
    const size = words.sizeTwo
      .replace("{size}", formatBytes(bytes, locale))
      .replace("{other}", formatBytes(other, locale));
    check = `${html(words.check)}:<span class="file">${html(name)}</span>${html(size)}`;
  }
  const button = `<a class="box-button${saved ? " secondary" : ""}" href="${address(locale, undefined, { backup: "" })}">${html(saved ? words.again : words.save)}</a>`;
  const action = `<div class="main-action">${button}</div>`;
  const file = saved ? `<p class="line">${check}</p>` : "";
  const live = backupDestination === undefined ? "" : liveDestination ? warning : words.noLive;
  const guidance = saved
    ? ""
    : (fact ? copyFact(fact) : "") +
      [live, words.sales, words.needKey]
        .filter(Boolean)
        .map((line) => `<p class="line">${html(line)}</p>`)
        .join("");
  const section = altered
    ? file + `<p class="line">${html(words.altered)}</p>` + action + older()
    : `<h2>${html(recoverElsewhere)}</h2>${guidance}
<ol class="steps"><li>${saved ? check + "<br>" : ""}${button}</li><li>${html(words.setup)}${guideButton(words.howTo, !saved)}</li><li>${html(words.off)}</li>
<li>${html(words.choose).replace("{join}", `<strong>${html(words.join)}</strong>`)}</li></ol>`;
  return {
    title,
    body: broken
      ? file + action + `<p class="line">${html(words.keep)}</p>` + lines
      : lines + retry + rows + section,
    style: `.main-action { margin-block-start: var(--wt-space-4); }
main { overflow-wrap: anywhere; }
.file { display: block; margin-block: var(--wt-space-1); font-weight: var(--wt-font-weight-bold); overflow-wrap: anywhere; }
.steps .box-button:is(.secondary, [data-how]) { margin-block-start: var(--wt-space-2); }
.steps .box-button { margin: 0; }`,
  };
}

export function preparingBackup(locale: SupportedLocale): BoxMessage {
  const words = RECOVERY_BACKUP_WORDS[locale];
  return {
    title: words.save,
    style: ".line[role=status] + .box-form { margin-block-start: var(--wt-space-4); }",
    body: `<p role="status" class="line"><span class="spinner" aria-hidden="true"></span>${html(words.preparing)}</p>
<form method="post" action="/recovery-api/backup/cancel" class="box-form"><button class="secondary">${html(words.cancel)}</button></form>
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
