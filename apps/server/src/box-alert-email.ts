import type { FiscalOutboxSeat } from "@waitron/fiscal";
import type { NodeId } from "@waitron/shared";
import { refusedInvoices, type ReturnStops } from "./return-stop-alert.js";
import type { MailLogo } from "./mail-brand.js";
import { noticeEmail, readNoticeLogo, type NoticeDetails } from "./text-email.js";
import { catalanTemplate } from "./i18n/catalan-mail.js";
import { mailWords, type RegionalMailLocale } from "./i18n/mail-words.js";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { KeyRing } from "@waitron/credentials";
import {
  cancelMail,
  enqueueMail,
  incidents,
  MAIL_LIFETIME_MS,
  outgoingMail,
  readVenue,
  withTransaction,
  type Database,
} from "@waitron/db";
import { codeOf } from "@waitron/server-kit";
import { formatAbsoluteDate, formatBytes, formatDuration } from "@waitron/shared";
import type { BackupOutcomeHolder } from "./alert-sources.js";
import {
  backupEmailWords,
  createBackupWatch,
  type BackupEmailFacts,
  type BackupReads,
} from "./backup-stopped-email.js";
import type { LastOfferedUpgrade } from "./box-host-client.js";
import { isCloudBoxAlert, isPaidCloudBoxAlert } from "./cloud-email.js";
import type { DiskFullState } from "./disk-full-state.js";
import { resolveEmailDeliveryIn, type EmailDelivery } from "./email-delivery.js";
import { fillTemplate } from "./fill-template.js";
import type { FreeSpaceState } from "./free-space-watch.js";
import {
  BACKUP_DELETED_EMAIL_WORDS,
  BACKUP_DOWNLOADED_EMAIL_WORDS,
  BANK_ACCOUNT_CHANGED_EMAIL_WORDS,
  BACKUP_REFUSED_EMAIL_WORDS,
  BOX_EMAIL_WORDS,
  FILING_WARNING_WORDS,
  CLOCK_CORRECTED_EMAIL_WORDS,
  REPLACED_EMAIL_WORDS,
  SELLING_UNCONFIRMED_EMAIL_WORDS,
  SHUTDOWN_PAUSED_EMAIL_WORDS,
  SHUTDOWN_UPLOAD_STALLED_EMAIL_WORDS,
  UNPLANNED_STOP_EMAIL_WORDS,
  UPGRADE_ROLLBACK_EMAIL_WORDS,
} from "./i18n/box-emails.js";
import type { Logger } from "./logger.js";
import { receiptDateTimeNumeric } from "./receipt-dates.js";
import {
  readManagerEmailRecipients,
  type ManagerEmailRecipient,
} from "./manager-email-recipients.js";
import type { StaffNoticesRead } from "./staff-notices.js";
import type { TextEmailOutcome, TextEmailSender } from "./text-email.js";
import type { JobDefinition } from "./job-runner.js";

export type BoxEmailCode = keyof typeof BOX_EMAIL_WORDS;

/** The codes the duty reads from the stop and the warning. */
export const STORAGE_EMAIL_CODES = ["storage.space_low", "storage.disk_full"] as const;

export function isBoxEmailCode(code: string): code is BoxEmailCode {
  return Object.hasOwn(BOX_EMAIL_WORDS, code);
}

/** The alerts the duty emails while they stay open, read from the incidents table; a
 * `clock.corrected` one is emailed even once handled, see `createBoxEmailDuty`'s `remember`. */
export const INCIDENT_EMAIL_CODES = [
  "backup.archives_deleted",
  "clock.corrected",
  "start.unplanned_stop",
  "start.shutdown_paused",
  "start.shutdown_upload_stalled",
  "start.selling_unconfirmed",
  "start.replaced",
] as const;

export type IncidentEmailCode = (typeof INCIDENT_EMAIL_CODES)[number];

export interface EmailedIncident {
  readonly id: string;
  readonly code: IncidentEmailCode;
  readonly params: Readonly<Record<string, unknown>>;
}

/** Emailed once for each unbroken string of backup runs whose `runStopped` names
 * `backup.staging_space_low` that one of its checks sees. */
export const BACKUP_REFUSED_EMAIL_CODE = "backup.run_stopped";

const UPGRADE_ROLLBACK_EMAIL_CODE = "upgrade.rolled_back";

/** Queued by `queueBankAccountChangedMail`, outside the duty's episodes. */
export const BANK_ACCOUNT_CHANGED_EMAIL_CODE = "venue.bank_account_changed";

/** Queued by `queueBackupDownloadedMail`, for holders of `node.manage` only. */
export const BACKUP_DOWNLOADED_EMAIL_CODE = "backup.downloaded";

export type BoxAlertCode =
  | "fiscal.filing_warning"
  | BoxEmailCode
  | IncidentEmailCode
  | typeof BACKUP_REFUSED_EMAIL_CODE
  | BackupEmailFacts["code"]
  | typeof UPGRADE_ROLLBACK_EMAIL_CODE
  | typeof BANK_ACCOUNT_CHANGED_EMAIL_CODE
  | typeof BACKUP_DOWNLOADED_EMAIL_CODE;
type EmailCode = BoxAlertCode;
export const boxAlertMailKey = (episodeId: string, personId: string) =>
  `alert:${episodeId}:${personId}`;

export function transientBoxAlertMail() {
  return and(
    eq(outgoingMail.kind, "box_alert"),
    isNull(outgoingMail.subjectId),
    inArray(outgoingMail.status, ["pending", "rejected"]),
    isNull(outgoingMail.finishedAt),
    sql`coalesce(json_extract(${outgoingMail.params}, '$.code'), '') not in (${UPGRADE_ROLLBACK_EMAIL_CODE}, ${BANK_ACCOUNT_CHANGED_EMAIL_CODE}, ${BACKUP_DOWNLOADED_EMAIL_CODE}, ${"backup.overdue"}, ${"backup.resumed"})`,
  );
}

/** Each time placeholder and the param holding the offset it is written in. */
const TIME_PLACEHOLDERS = {
  clockAt: "offsetMinutes",
  before: "beforeOffsetMinutes",
  after: "afterOffsetMinutes",
  changedAt: "changedAtOffset",
  downloadedAt: "downloadedAtOffset",
  lastRunningAt: "lastRunningOffsetMinutes",
} as const;

/** A code's subject and text, with the slots only that code fills in `values`. */
function wordsFor(
  code: EmailCode,
  language: "en" | "es" | RegionalMailLocale | "gl-ES",
  params?: Readonly<Record<string, unknown>>,
): { subject: string; text: string; values?: Record<string, string>; details?: NoticeDetails } {
  if (code === "fiscal.filing_warning") return FILING_WARNING_WORDS[language];
  if (language === "gl-ES") language = "es";
  const locale = language === "es" ? "es-ES" : language === "en" ? "en-GB" : language;
  if (code === "start.shutdown_paused") return mailWords(SHUTDOWN_PAUSED_EMAIL_WORDS, language);
  if (code === "start.shutdown_upload_stalled")
    return mailWords(SHUTDOWN_UPLOAD_STALLED_EMAIL_WORDS, language);
  if (code === "start.unplanned_stop") return mailWords(UNPLANNED_STOP_EMAIL_WORDS, language);
  if (code === "start.selling_unconfirmed")
    return mailWords(SELLING_UNCONFIRMED_EMAIL_WORDS, language);
  if (code === "start.replaced") return mailWords(REPLACED_EMAIL_WORDS, language);
  if (code === "backup.archives_deleted") {
    const words = mailWords(BACKUP_DELETED_EMAIL_WORDS, language);
    const count = params?.["count"];
    const day = (name: string) => {
      const value = params?.[name];
      return typeof value === "string" ? formatAbsoluteDate(value, locale) : "";
    };
    const template =
      params?.["severalDays"] === true ? words.severalDays : count === 1 ? words.one : words.text;
    return {
      subject: words.subject,
      text: template,
      values: { count: String(count), date: day("date"), lastDate: day("lastDate") },
    };
  }
  if (code === BACKUP_REFUSED_EMAIL_CODE) {
    const words = mailWords(BACKUP_REFUSED_EMAIL_WORDS, language);
    return {
      subject: words.subject,
      text: words.text,
      values: {
        needed: formatBytes(params?.["neededBytes"], language),
        available: formatBytes(params?.["availableBytes"], language),
      },
    };
  }
  if (code === "backup.overdue" || code === "backup.resumed")
    return backupEmailWords({ code, ...params } as BackupEmailFacts, language, locale);
  if (code === UPGRADE_ROLLBACK_EMAIL_CODE) {
    return {
      ...mailWords(UPGRADE_ROLLBACK_EMAIL_WORDS, language),
      values: {
        fromVersion: String(params?.["fromVersion"] ?? ""),
        toVersion: String(params?.["toVersion"] ?? ""),
      },
    };
  }
  if (code === BACKUP_DOWNLOADED_EMAIL_CODE)
    return {
      ...mailWords(BACKUP_DOWNLOADED_EMAIL_WORDS, language),
      values: { editorName: String(params?.["editorName"] ?? "") },
    };
  if (code === BANK_ACCOUNT_CHANGED_EMAIL_CODE) {
    const words = mailWords(BANK_ACCOUNT_CHANGED_EMAIL_WORDS, language);
    const account = (name: string) => {
      const value = params?.[name];
      return typeof value === "string" ? value : words.none;
    };
    const editor = params?.["editorName"];
    const editorName = typeof editor === "string" ? editor.trim() : "";
    const body = editorName ? words.changed : words.changedWithoutName;
    const previousAccount = account("previousAccount");
    const newAccount = account("newAccount");
    return {
      subject: words.subject,
      details: {
        body,
        rows: [
          [
            fillTemplate(words.previous, { previousAccount: "" }).trim().replace(/:$/, ""),
            previousAccount,
          ],
          [fillTemplate(words.current, { newAccount: "" }).trim().replace(/:$/, ""), newAccount],
        ],
        notice: [words.check],
      },
      text: [`${body}\n`, words.previous, `${words.current}\n`, words.check].join("\n"),
      values: {
        editorName,
        previousAccount,
        newAccount,
      },
    };
  }
  if (code === "clock.corrected") {
    const words = mailWords(CLOCK_CORRECTED_EMAIL_WORDS, language);
    const direction = params?.["direction"];
    const step = fillTemplate(
      direction === "forward" ? words.forward : direction === "back" ? words.back : words.moved,
      { duration: formatDuration(params?.["stepMs"], locale) },
    );
    const name = params?.["person"];
    const person = typeof name === "string" ? name : "—";
    const source = params?.["source"];
    let subject: string = words.subject;
    let text: string = words.admin;
    const values: Record<string, string> = { step, person };
    if (params?.["unverified"] === true) {
      subject = words.unverifiedSubject;
      text = words.unverified;
    } else if (source === "staff") {
      const device = params?.["device"];
      values["till"] =
        typeof device === "string" ? fillTemplate(words.namedTill, { device }) : words.unnamedTill;
      text = words.staff;
    } else if (source === "setup") {
      values["person"] =
        typeof name === "string"
          ? fillTemplate(
              language === "ca-ES" || language === "ca-ES-valencia"
                ? catalanTemplate(words.setupPerson, { name })
                : words.setupPerson,
              { name },
            )
          : "";
      text = words.setup;
    }
    return { subject, text, values };
  }
  return mailWords(BOX_EMAIL_WORDS[code], language);
}

export function boxEmailMessage(
  code: EmailCode,
  language: "en" | "es" | RegionalMailLocale | "gl-ES",
  venue: string,
  params?: Readonly<Record<string, unknown>>,
): { subject: string; text: string; details?: NoticeDetails } {
  const words = wordsFor(code, language, params);
  const values: Record<string, string> = { ...words.values };
  for (const [name, offsetName] of Object.entries(TIME_PLACEHOLDERS)) {
    const at = params?.[name];
    const offset = params?.[offsetName];
    if (typeof at === "string" && typeof offset === "number")
      values[name] = receiptDateTimeNumeric(at, "en-GB", offset);
  }
  const slots = { venue, ...values };
  const render = (template: string) =>
    fillTemplate(
      language === "ca-ES" || language === "ca-ES-valencia"
        ? catalanTemplate(template, values)
        : template,
      slots,
    );
  return {
    subject: render(words.subject),
    text: render(words.text),
    ...(words.details && { details: { ...words.details, body: render(words.details.body) } }),
  };
}

/** The open alerts of `INCIDENT_EMAIL_CODES`, oldest first, read in one write-lock turn with no
 * change-log drain. */
export async function readOpenEmailedIncidents(db: Database): Promise<EmailedIncident[]> {
  return db.withWriteLock(async () => {
    const rows = await db
      .select({ id: incidents.id, code: incidents.code, params: incidents.params })
      .from(incidents)
      .where(
        and(inArray(incidents.code, [...INCIDENT_EMAIL_CODES]), isNull(incidents.acknowledgedAt)),
      )
      .orderBy(asc(incidents.detectedAt), asc(incidents.id));
    return rows.map((row) => ({ ...row, code: row.code as IncidentEmailCode }));
  });
}

export const BOX_EMAIL_CHECK_MS = 60_000;

export interface BoxEmailContext {
  readonly venue: string;
  readonly logo?: MailLogo;
  readonly recipients: readonly ManagerEmailRecipient[];
  readonly delivery: EmailDelivery;
}

/** Read in one write-lock turn with no change-log drain, so the reads answer on a full disk with a
 * change waiting. */
export async function readBoxEmailContext(
  db: Database,
  deps: {
    log?: Logger;
    ring: KeyRing;
    practiceMode: boolean;
    captureOnly?: boolean;
    venueLanguage: string;
  },
): Promise<BoxEmailContext> {
  return db.withWriteLock(async () => {
    const logo = await readNoticeLogo(db, deps.log);
    return {
      ...(logo && { logo }),
      venue: (await readVenue(db)).name,
      recipients: await readManagerEmailRecipients(db, deps.venueLanguage),
      delivery: await resolveEmailDeliveryIn(db, deps.ring, deps.practiceMode, deps.captureOnly),
    };
  });
}

interface Episode {
  readonly id: string;
  readonly incidentId?: string;
  readonly notAfter?: Date;
  readonly queuedFor: Set<string>;
  readonly code: EmailCode;
  /** The module that gave the notice; absent for the disk's episodes and the alerts'. */
  readonly owner?: string;
  /** Set for an open alert's episode, which lasts while the alert stays open. */
  readonly incident?: true;
  readonly untilSent?: true;
  /** The params of the notice that began the episode, kept for its whole length. */
  readonly params?: Readonly<Record<string, unknown>>;
  readonly sentTo: Set<string>;
  readonly said: Set<string>;
  readonly logged: Map<string, Set<TextEmailOutcome>>;
}

function recipientKey(recipient: ManagerEmailRecipient): string {
  return recipient.email.trim().toLowerCase();
}

/** `remember` retains a clock-step episode until a check queues it, even if already handled.
 * A restart before that check loses its email; the alert remains in the bell. */
export function createBoxEmailDuty(deps: {
  db: Database;
  now: () => Date;
  disk: Pick<DiskFullState, "since">;
  space: Pick<FreeSpaceState, "current">;
  filingWarning?: () => Promise<boolean>;
  /** The enabled modules' notices, read in turns. */
  moduleNotices: () => Promise<StaffNoticesRead>;
  emailedIncidents: () => Promise<readonly EmailedIncident[]>;
  /** The backup run's memory of its last stop. */
  backupStopped: () => BackupOutcomeHolder["runStopped"];
  /** Absent, no email says that backups have stopped or are back. */
  backupReads?: BackupReads;
  lastOfferedUpgrade?: () => Promise<LastOfferedUpgrade | null>;
  context: () => Promise<BoxEmailContext>;
  cloudRelayEnabled?: () => Promise<boolean>;
  paidCloudRelayEnabled?: () => Promise<boolean>;
  send: TextEmailSender;
  isPrimary: () => boolean;
  log: Logger;
}): { check(): Promise<void>; halt(): void; remember: (incident: EmailedIncident) => void } {
  let episodes = new Map<string, Episode>();
  let cleanedUp = false;
  /** The refusal episode's `runStopped.since`; a different one is a new refusal. */
  let refusedSince: string | undefined;
  let stopped = false;
  const cloudRelayEnabled = async () =>
    (await deps.cloudRelayEnabled?.().catch((error: unknown) => {
      if (codeOf(error) !== "cloud.state_invalid") throw error;
      return false;
    })) ?? false;
  const checkBackups =
    deps.backupReads &&
    createBackupWatch({
      ...deps.backupReads,
      db: deps.db,
      isPrimary: () => !stopped && deps.isPrimary(),
      recipients: async () => {
        const { delivery, recipients } = await deps.context();
        if (recipients.length === 0) return [];
        return delivery.mode !== "unconfigured" || (await cloudRelayEnabled()) ? recipients : [];
      },
    });
  function begin(
    key: string,
    code: EmailCode,
    {
      owner,
      params,
      incident,
      notAfter,
    }: Pick<Episode, "owner" | "params" | "incident" | "notAfter"> = {},
  ): Episode {
    let episode = episodes.get(key);
    if (episode === undefined) {
      episode = {
        id:
          incident || code === UPGRADE_ROLLBACK_EMAIL_CODE
            ? key
            : code === BACKUP_REFUSED_EMAIL_CODE
              ? `${code}:${deps.backupStopped()!.since}`
              : randomUUID(),
        ...(incident ? { incidentId: key.slice("incident:".length) } : {}),
        queuedFor: new Set(),
        code,
        ...(owner === undefined ? {} : { owner }),
        ...(incident === undefined ? {} : { incident }),
        ...(incident && code === "clock.corrected" ? { untilSent: true as const } : {}),
        ...(params === undefined ? {} : { params }),
        ...(notAfter === undefined ? {} : { notAfter }),
        sentTo: new Set(),
        said: new Set(),
        logged: new Map(),
      };
      episodes.set(key, episode);
    }
    return episode;
  }

  function sayOnce(episode: Episode, event: string): void {
    if (episode.said.has(event)) return;
    episode.said.add(event);
    deps.log("warn", event, { code: episode.code });
  }

  async function deliver(episode: Episode, ctx: BoxEmailContext): Promise<void> {
    if (ctx.recipients.length === 0) {
      sayOnce(episode, "box_email.no_recipients");
      return;
    }
    const pending = ctx.recipients.filter((r) => {
      const key = recipientKey(r);
      return !episode.sentTo.has(key);
    });
    if (pending.length === 0) return;
    if (ctx.delivery.mode === "unconfigured") {
      sayOnce(episode, "box_email.not_configured");
      return;
    }
    for (const recipient of pending) {
      if (stopped) return;
      let outcome: TextEmailOutcome;
      try {
        const language = recipient.regionalLocale ?? recipient.language;
        const words = boxEmailMessage(episode.code, language, ctx.venue, episode.params);
        const message = await noticeEmail(ctx.venue, language, words, ctx.logo, deps.log);
        if (stopped) return;
        outcome = await deps.send({
          smtp: ctx.delivery.smtp,
          recipient: recipient.email,
          ...message,
        });
      } catch {
        outcome = "unknown";
      }
      const key = recipientKey(recipient);
      if (outcome === "sent") {
        episode.sentTo.add(key);
        deps.log("info", "box_email.sent", { code: episode.code });
        continue;
      }
      const logged = episode.logged.get(key) ?? new Set<TextEmailOutcome>();
      episode.logged.set(key, logged);
      if (logged.has(outcome)) continue;
      logged.add(outcome);
      deps.log("warn", "box_email.send_failed", { code: episode.code, outcome });
    }
  }

  async function check(): Promise<void> {
    const beforeCheck = episodes;
    const beforeRefusal = refusedSince;
    try {
      if (stopped || !deps.isPrimary()) return;
      const full = deps.disk.since() !== null;
      const low = deps.space.current().lowSince !== null;
      if (full) {
        const episode = begin("storage.disk_full", "storage.disk_full");
        const ctx = await deps.context();
        if (!stopped) await deliver(episode, ctx);
        return;
      }
      await checkBackups?.().catch((error: unknown) =>
        deps.log("warn", "box_email.check_failed", { errorCode: codeOf(error) }),
      );
      if (stopped) return;
      const previous = episodes;
      episodes = new Map(episodes);
      const due: { episode: Episode; key?: string; toldAlready?: ReadonlySet<string> }[] = [];
      if (!low) {
        episodes.delete("storage.disk_full");
        episodes.delete("storage.space_low");
      } else {
        due.push({
          episode: begin("storage.space_low", "storage.space_low"),
          toldAlready: episodes.get("storage.disk_full")?.sentTo,
        });
      }
      const filing = "fiscal.filing_warning";
      const warn = await deps.filingWarning?.().catch((error: unknown) => {
        deps.log("warn", "box_email.check_failed", { errorCode: codeOf(error) });
        return undefined;
      });
      if (warn) due.push({ episode: begin(filing, filing) });
      else if (warn === false) episodes.delete(filing);
      const stoppedRun = deps.backupStopped();
      const refusal = stoppedRun?.code === "backup.staging_space_low" ? stoppedRun : undefined;
      if (refusal?.since !== refusedSince) episodes.delete(BACKUP_REFUSED_EMAIL_CODE);
      refusedSince = refusal?.since;
      if (refusal) {
        due.push({
          episode: begin(BACKUP_REFUSED_EMAIL_CODE, BACKUP_REFUSED_EMAIL_CODE, {
            params: { ...refusal.sizes },
          }),
        });
      }
      const upgrade = await deps.lastOfferedUpgrade?.();
      if (stopped) return;
      let rollbackKey: string | undefined;
      if (upgrade?.status === "rolled-back") {
        const notAfter = new Date(Date.parse(upgrade.finishedAt) + MAIL_LIFETIME_MS.box_alert);
        if (notAfter > deps.now()) {
          rollbackKey = `${UPGRADE_ROLLBACK_EMAIL_CODE}:${upgrade.attemptId}`;
          due.push({
            episode: begin(rollbackKey, UPGRADE_ROLLBACK_EMAIL_CODE, {
              params: { fromVersion: upgrade.fromVersion, toVersion: upgrade.toVersion },
              notAfter,
            }),
          });
        }
      }
      const notices = await deps.moduleNotices();
      if (stopped) return;
      const moduleSeen = new Set<string>();
      for (const notice of notices.notices) {
        if (!isBoxEmailCode(notice.code)) continue;
        if ((STORAGE_EMAIL_CODES as readonly string[]).includes(notice.code)) continue;
        const key = `module:${notice.owner}:${notice.key}`;
        begin(key, notice.code, { owner: notice.owner, params: notice.params });
        moduleSeen.add(key);
      }
      const open = await deps.emailedIncidents();
      if (stopped) return;
      const incidentSeen = new Set<string>();
      for (const incident of open) {
        const key = `incident:${incident.id}`;
        begin(key, incident.code, { params: incident.params, incident: true });
        incidentSeen.add(key);
      }
      for (const [key, episode] of episodes) {
        if (episode.incident) {
          // A handled alert is never open again, so its episode ends for good.
          if (incidentSeen.has(key)) due.push({ episode });
          else if (episode.untilSent && episode.queuedFor.size === 0) due.push({ episode, key });
          else episodes.delete(key);
          continue;
        }
        if (episode.code === UPGRADE_ROLLBACK_EMAIL_CODE && key !== rollbackKey) {
          episodes.delete(key);
          continue;
        }
        if (episode.owner === undefined) continue;
        // While an owner's check fails, its episodes neither start nor end.
        if (moduleSeen.has(key) || notices.unavailable.includes(episode.owner)) {
          due.push({ episode });
        } else {
          episodes.delete(key);
        }
      }
      const ended = [...previous]
        .filter(
          ([key, episode]) =>
            episode.incidentId === undefined &&
            key !== "storage.disk_full" &&
            episode.code !== UPGRADE_ROLLBACK_EMAIL_CODE &&
            episodes.get(key) !== episode,
        )
        .map(([, episode]) => episode);
      const ctx = due.length === 0 ? undefined : await deps.context();
      const needsRelay = ctx?.delivery.mode === "unconfigured" && ctx.recipients.length > 0;
      const paidRelay =
        needsRelay &&
        due.some(({ episode }) => isPaidCloudBoxAlert(episode.code)) &&
        (await deps.paidCloudRelayEnabled?.());
      const cloudRelay =
        needsRelay &&
        due.some(({ episode }) => isCloudBoxAlert(episode.code)) &&
        (await cloudRelayEnabled());
      if (stopped) {
        episodes = previous;
        return;
      }
      const queued: { episode: Episode; personId: string }[] = [];
      const additions: { episode: Episode; personId: string }[] = [];
      const suppressed: { episode: Episode; personId: string }[] = [];
      const dropped: string[] = [];
      for (const { episode, key, toldAlready } of due) {
        if (ctx!.recipients.length === 0) sayOnce(episode, "box_email.no_recipients");
        else if (
          ctx!.delivery.mode === "unconfigured" &&
          !(cloudRelay && isCloudBoxAlert(episode.code)) &&
          !(paidRelay && isPaidCloudBoxAlert(episode.code))
        )
          sayOnce(episode, "box_email.not_configured");
        else
          for (const recipient of ctx!.recipients) {
            if (
              toldAlready?.has(recipientKey(recipient)) &&
              episode.queuedFor.has(recipient.personId)
            )
              suppressed.push({ episode, personId: recipient.personId });
            if (
              !episode.queuedFor.has(recipient.personId) &&
              !toldAlready?.has(recipientKey(recipient))
            )
              additions.push({ episode, personId: recipient.personId });
          }
        if (key !== undefined) dropped.push(key);
      }
      if (
        !cleanedUp ||
        ended.some((episode) => episode.queuedFor.size !== 0) ||
        additions.length !== 0 ||
        suppressed.length !== 0
      ) {
        await withTransaction(deps.db, async (tx) => {
          if (stopped || !deps.isPrimary()) return;
          const now = deps.now();
          if (!cleanedUp) {
            const leftovers = await tx
              .select({ key: outgoingMail.dedupeKey })
              .from(outgoingMail)
              .where(transientBoxAlertMail());
            for (const row of leftovers) await cancelMail(tx, row.key, now);
          }
          for (const episode of ended)
            for (const personId of episode.queuedFor)
              await cancelMail(tx, boxAlertMailKey(episode.id, personId), now);
          for (const { episode, personId } of suppressed)
            await cancelMail(tx, boxAlertMailKey(episode.id, personId), now);
          for (const pair of additions) {
            const { episode, personId } = pair;
            const notAfter =
              episode.notAfter ?? new Date(now.getTime() + MAIL_LIFETIME_MS.box_alert);
            if (notAfter <= now) continue;
            await enqueueMail(tx, {
              kind: "box_alert",
              dedupeKey: boxAlertMailKey(episode.id, personId),
              subjectId: episode.incidentId ?? null,
              personId,
              params: {
                code: episode.code,
                wording: episode.incidentId ? null : JSON.stringify(episode.params ?? null),
              },
              now,
              notAfter,
            });
            queued.push(pair);
          }
        });
        if (stopped || !deps.isPrimary()) {
          episodes = previous;
          return;
        }
        cleanedUp = true;
      }
      for (const { episode, personId } of suppressed) episode.queuedFor.delete(personId);
      for (const { episode, personId } of queued) episode.queuedFor.add(personId);
      for (const key of dropped) episodes.delete(key);
    } catch (error) {
      episodes = beforeCheck;
      refusedSince = beforeRefusal;
      deps.log("warn", "box_email.check_failed", { errorCode: codeOf(error) });
    }
  }

  return {
    check,
    halt: () => {
      stopped = true;
    },
    remember: (incident) => {
      if (incident.code !== "clock.corrected") return;
      begin(`incident:${incident.id}`, incident.code, { params: incident.params, incident: true });
    },
  };
}

export function boxAlertMailJob(
  duty: ReturnType<typeof createBoxEmailDuty>,
  intervalMs: number,
): JobDefinition {
  let listening = false;
  return {
    name: "box.alert_mail",
    applies: () => true,
    firstPassAfterMs: intervalMs,
    // A failed shutdown check wakes the job before the normal polling interval.
    minSleepMs: 0,
    maxSleepMs: intervalMs,
    backoff: { firstMs: intervalMs, maxMs: intervalMs },
    async pass({ signal }) {
      if (!listening) {
        signal.addEventListener("abort", () => duty.halt(), { once: true });
        listening = true;
      }
      await duty.check();
      return { nextDueAt: null };
    },
    async onStop() {
      duty.halt();
    },
  };
}

export function filingWarning(
  db: Database,
  nodeId: NodeId,
  filesRecords: () => boolean,
  outbox: FiscalOutboxSeat | undefined,
  stops: ReturnStops,
) {
  return async () => {
    const read = outbox?.needsAttention;
    if (!filesRecords() || !read) return false;
    return db.withWriteLock(
      async () => (await read(db, nodeId)) || (await refusedInvoices(db, stops)),
    );
  };
}
