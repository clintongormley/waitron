import {
  boxEmailMessage,
  BOX_EMAIL_WORDS,
  INCIDENT_EMAIL_CODES,
  BACKUP_REFUSED_EMAIL_CODE,
  UPGRADE_ROLLBACK_EMAIL_CODE,
  BANK_ACCOUNT_CHANGED_EMAIL_CODE,
  BACKUP_DOWNLOADED_EMAIL_CODE,
  type BoxEmailCode,
  type IncidentEmailCode,
  type BoxAlertCode as EmailCode,
} from "@waitron/ui-core/email";
export {
  boxEmailMessage,
  INCIDENT_EMAIL_CODES,
  BACKUP_REFUSED_EMAIL_CODE,
  BANK_ACCOUNT_CHANGED_EMAIL_CODE,
  BACKUP_DOWNLOADED_EMAIL_CODE,
  type BoxEmailCode,
  type IncidentEmailCode,
  type BoxAlertCode,
} from "@waitron/ui-core/email";
import type { MailLogo } from "./mail-brand.js";
import { noticeEmail, readNoticeLogo } from "./text-email.js";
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
import type { OutputLanguage } from "@waitron/shared";
import type { BackupOutcomeHolder } from "./alert-sources.js";
import { createBackupWatch, type BackupReads } from "./backup-stopped-email.js";
import type { LastOfferedUpgrade } from "./box-host-client.js";
import { isCloudBoxAlert, isPaidCloudBoxAlert } from "./cloud-email.js";
import type { DiskFullState } from "./disk-full-state.js";
import { resolveEmailDeliveryIn, type EmailDelivery } from "./email-delivery.js";
import type { FreeSpaceState } from "./free-space-watch.js";
import type { Logger } from "./logger.js";
import {
  readStaffEmailRecipients,
  type ManagerEmailRecipient,
} from "./manager-email-recipients.js";
import type { StaffNoticesRead } from "./staff-notices.js";
import type { TextEmailOutcome, TextEmailSender } from "./text-email.js";
import { quietStart, type JobDefinition } from "./job-runner.js";

/** The codes the duty reads from the stop and the warning. */
export const STORAGE_EMAIL_CODES = ["storage.space_low", "storage.disk_full"] as const;

export function isBoxEmailCode(code: string): code is BoxEmailCode {
  return Object.hasOwn(BOX_EMAIL_WORDS, code);
}

export interface EmailedIncident {
  readonly id: string;
  readonly code: IncidentEmailCode;
  readonly params: Readonly<Record<string, unknown>>;
}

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
  readonly recipients: readonly (ManagerEmailRecipient & { localLanguage?: OutputLanguage })[];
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
      recipients: (await readStaffEmailRecipients(db, deps.venueLanguage, "system.manage")).map(
        ({ personId, email, language, regionalLocale, localLanguage }) => ({
          personId,
          email,
          language,
          ...(regionalLocale && { regionalLocale }),
          ...(localLanguage === "gl-ES" && { localLanguage }),
        }),
      ),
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
  /** While true, `storage.space_low` and the filing warning wait, and so do `backup.overdue` and
   * `backup.resumed` unless a waiting one must be cancelled. The rest never do: `clock.unusable`
   * says that no sale can be recorded. By default true just after a start. */
  quiet?: () => boolean;
  log: Logger;
}): { check(): Promise<void>; halt(): void; remember: (incident: EmailedIncident) => void } {
  let filingSince: number | undefined;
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
  const quiet = deps.quiet ?? quietStart();
  const checkBackups =
    deps.backupReads &&
    createBackupWatch({
      ...deps.backupReads,
      db: deps.db,
      isPrimary: () => !stopped && deps.isPrimary(),
      quiet,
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
        const language = recipient.localLanguage ?? recipient.regionalLocale ?? recipient.language;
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
    const previousFiling = filingSince;
    filingSince = undefined;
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
      } else if (!quiet()) {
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
      if (warn) {
        // A shutdown pause can wake the job before the next minute check.
        const now = deps.now().getTime();
        filingSince = Math.min(previousFiling ?? now, now);
        if (now - filingSince >= BOX_EMAIL_CHECK_MS && !quiet())
          due.push({ episode: begin(filing, filing) });
      } else if (warn === false) episodes.delete(filing);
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
