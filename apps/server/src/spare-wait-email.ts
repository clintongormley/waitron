import { readNodeMembership } from "@waitron/db";
import { standingOf } from "@waitron/membership";
import { codeOf } from "@waitron/server-kit";
import { timeZoneOffsetMinutes } from "@waitron/shared";
import { boxEmailMessage, WAITING_FOR_SPARE_EMAIL_CODE as code } from "@waitron/ui-core/email";
import { readBoxEmailContext } from "./box-alert-email.js";
import { boxHostnameFor } from "./box-name.js";
import { WAITING_PAGE_WORDS } from "./i18n/waiting-page.js";
import type { Logger } from "./logger.js";
import { readBoxAddresses } from "./restricted-page.js";
import { sendSmtpMessage } from "./smtp-send.js";
import type { WaitingDeps } from "./startup-wait.js";
import { noticeEmail } from "./text-email.js";
import { venueLocaleIn } from "./venue-locale.js";
import { venueTimeZoneIn } from "./venue-time-zone.js";

const MINUTE_MS = 60_000;
const MINUTES_BEFORE_EMAIL = 10;

/**
 * Emails each manager once when the main box has waited ten minutes for its silent spare, trying
 * again each minute. It writes nothing to the venue's data, not even a change-log drain: an upgrade
 * goes back only while no table has changed.
 */
export function emailWhileWaitingForSpare(
  deps: Pick<WaitingDeps, "db" | "nodeId" | "ring" | "now" | "log"> & {
    config: Pick<WaitingDeps["config"], "devMode" | "onboardingIntent">;
  },
  silent: () => readonly string[],
  ended: AbortSignal,
): () => void {
  const { db, nodeId, ring, config, now } = deps;
  const demo = config.onboardingIntent === "demo";
  const done = new Set<string>();
  const said = new Set<string>();
  const log: Logger = (level, event, fields) => {
    const line = JSON.stringify([event, fields]);
    if (!said.has(line)) deps.log(level, event, fields);
    said.add(line);
  };

  const attempt = async (since: Date, signal: AbortSignal) => {
    const held = await readNodeMembership(db);
    if (held === null || standingOf(held, nodeId) !== "serving-primary") return;
    const spareId = silent().find((id) => standingOf(held, id) === "serving-secondary");
    if (spareId === undefined) return;
    const [main, spare] = await readBoxAddresses(db, [nodeId, spareId]);
    const [venueLanguage, timeZone] = await db.withWriteLock(async () => [
      await venueLocaleIn(db),
      await venueTimeZoneIn(db),
    ]);
    const { venue, logo, recipients, delivery } = await readBoxEmailContext(db, {
      log,
      ring,
      venueLanguage,
      practiceMode: config.devMode || demo,
      captureOnly: !config.devMode && demo,
    });
    if (recipients.length === 0) return log("warn", "box_email.no_recipients", { code });
    if (delivery.mode === "unconfigured") return log("warn", "box_email.not_configured", { code });
    for (const { personId, email, language: base, ...regional } of recipients) {
      if (done.has(personId)) continue;
      const language = regional.localLanguage ?? regional.regionalLocale ?? base;
      const page = language === "en" ? "en-GB" : language === "es" ? "es-ES" : language;
      const words = boxEmailMessage(code, language, venue, {
        main: main ?? boxHostnameFor(nodeId),
        spare: spare ?? boxHostnameFor(spareId),
        since: since.toISOString(),
        sinceOffsetMinutes: timeZoneOffsetMinutes(timeZone, since),
        action: WAITING_PAGE_WORDS[page].carryOn.action,
      });
      const message = await noticeEmail(venue, language, words, logo, log);
      if (signal.aborted || silent().length === 0) return;
      const sent = await sendSmtpMessage(delivery.smtp, { to: email, ...message }, { signal });
      // As in the mail queue, a message the server may have taken is not sent again.
      if (sent.status !== "rejected") done.add(personId);
      if (sent.status === "sent") deps.log("info", "box_email.sent", { code });
      else if (!signal.aborted)
        log("warn", "box_email.send_failed", { code, outcome: sent.status, reason: sent.reason });
    }
  };

  let minutes = 0;
  let trying: AbortController | undefined;
  const drop = () => trying?.abort();
  const timer = setInterval(() => {
    minutes = silent().length === 0 ? 0 : minutes + 1;
    if (minutes < MINUTES_BEFORE_EMAIL || trying !== undefined) return;
    const { signal } = (trying = new AbortController());
    attempt(new Date(now().getTime() - minutes * MINUTE_MS), signal)
      .catch((error: unknown) => {
        if (!signal.aborted) log("warn", "box_email.check_failed", { errorCode: codeOf(error) });
      })
      .finally(() => (trying = undefined));
  }, MINUTE_MS);
  ended.addEventListener("abort", () => (clearInterval(timer), drop()), { once: true });
  return drop;
}
