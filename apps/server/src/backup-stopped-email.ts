import { randomUUID } from "node:crypto";
import { and, gte, lt } from "drizzle-orm";
import {
  cancelMail,
  defineSettingsDocument,
  enqueueMail,
  MAIL_LIFETIME_MS,
  outgoingMail,
  readSettings,
  readVenue,
  saveSettings,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import { steadyNow } from "@waitron/shared";
import { streamUpToDate, type backupAlertSource } from "./alert-sources.js";
import { BUCKET_ID, LOCAL_ID } from "./archive-settings.js";
import { BACKUP_STALE_AFTER_MS } from "./backup-config.js";
import { longestFireAheadMs } from "./backup-schedule.js";
import type { BackupSupervisor } from "./backup-supervisor.js";
import { dayIn } from "./cloud-billing.js";
import { fillTemplate } from "./fill-template.js";
import { BACKUP_STOPPED_EMAIL_WORDS } from "./i18n/box-emails.js";
import { mailWords, type RegionalMailLocale } from "./i18n/mail-words.js";
import type { ManagerEmailRecipient } from "./manager-email-recipients.js";
import { receiptDay } from "./receipt-dates.js";

type Place = keyof (typeof BACKUP_STOPPED_EMAIL_WORDS)["en"]["places"];

/** Days are `YYYY-MM-DD` in the venue's zone. Waitron Cloud refuses any other shape: a failing
 * entry has `lastGood` or `failingSince`, another place `lastGood`, and the continuous copy
 * `upToDate`. */
interface BackupState {
  place: Place;
  lastGood?: string;
  failingSince?: string;
  refused?: true;
  upToDate?: true;
}
export type BackupEmailFacts =
  | { code: "backup.overdue"; failing: BackupState[]; others: BackupState[] }
  | {
      code: "backup.resumed";
      working: { place: Place; day: string }[];
      failing: { place: Place }[];
    };

const placeOf = (destination: string): Place =>
  (({ [LOCAL_ID]: "folder", [BUCKET_ID]: "off_box", cloud: "cloud" }) as const)[destination] ??
  "other";

export function backupEmailWords(
  facts: BackupEmailFacts,
  language: "en" | "es" | RegionalMailLocale,
  locale: string,
): { subject: string; text: string } {
  const words = mailWords(BACKUP_STOPPED_EMAIL_WORDS, language);
  const list = ([one, many]: readonly [string, string], places: string[], gap: string) =>
    places.length === 0
      ? []
      : [fillTemplate(places.length === 1 ? one : many, { places: places.join(gap) })];
  const name = ({ place }: { place: Place }) => words.places[place];
  if (facts.code === "backup.resumed") {
    const working = facts.working.map((at) => `${name(at)}, ${receiptDay(at.day, locale)}`);
    const text = [
      ...list(words.working, working, "; "),
      ...list(words.failing, facts.failing.map(name), ", "),
    ];
    return { subject: words.resumedSubject, text: text.join(" ") };
  }
  const state = ({ lastGood, failingSince }: BackupState) => {
    const day = lastGood ?? failingSince;
    if (day === undefined) return words.upToDate;
    const template = lastGood === undefined ? words.failingSince : words.lastGood;
    return fillTemplate(template, { date: receiptDay(day, locale) });
  };
  const text = [
    words.heading,
    ...facts.failing.map(
      (at) => `${name(at)}: ${state(at)}.` + (at.refused ? ` ${words.refused}` : ""),
    ),
    ...list(
      [words.others, words.others],
      facts.others.map((at) => `${name(at)}, ${state(at)}`),
      "; ",
    ),
  ];
  return { subject: words.overdueSubject, text: text.join("\n\n") };
}

interface WatchedPlace {
  /** When the run that stored the last good backup began. */
  lastGood?: string;
  /** The first failure since then. */
  failingSince?: string;
  /** The emails that named this place as failing, oldest first. */
  told?: string[];
}

interface BackupWatch {
  /** The box and its installation, which a restore replaces; another one starts afresh. */
  box: string;
  /** By destination id. */
  places: Record<string, WatchedPlace>;
}
export const BACKUP_WATCH = defineSettingsDocument<BackupWatch>({
  module: "backup_watch",
  version: 1,
  transfers: false,
  defaults: () => ({ box: "", places: {} }),
  parse(value) {
    const doc = value as BackupWatch;
    if (typeof doc.box !== "string") return { ok: false, field: "box" };
    if (doc.places?.constructor !== Object) return { ok: false, field: "places" };
    return { ok: true, doc };
  },
});

export type BackupReads = Parameters<typeof backupAlertSource>[0] & {
  supervisor: Pick<BackupSupervisor, "current" | "running">;
  nodeId: string;
  readInstallationStart: () => Promise<Date | null>;
  /** DI for tests; defaults to `steadyNow`. */
  steadyNow?: () => number;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const OVERDUE_KEY = "backup-overdue:";

/** The emails that named places as failing. `reached`: it went out, or may have. */
async function readTold(db: Database | Transaction) {
  // A range, which the key's index serves; ";" is the character after ":".
  const named = and(
    gte(outgoingMail.dedupeKey, OVERDUE_KEY),
    lt(outgoingMail.dedupeKey, "backup-overdue;"),
  );
  return (await db.select().from(outgoingMail).where(named)).map((row) => ({
    key: row.dedupeKey,
    personId: row.personId!,
    episode: row.dedupeKey.split(":")[1]!,
    sending: row.status === "sending",
    waiting: ["pending", "rejected"].includes(row.status) && row.finishedAt === null,
    reached: ["sending", "sent", "unknown"].includes(row.status),
  }));
}

/**
 * Emails the managers once when the last good backup in a place is over two days old and backups
 * there have been failing for a day, and once when one is stored there again. The storage is read
 * only when an email looks due. A failure counts only since this start, so time switched off never
 * sends one.
 */
export function createBackupWatch(
  deps: BackupReads & {
    db: Database;
    isPrimary: () => boolean;
    /** Nobody while no email can be sent. */
    recipients: () => Promise<readonly ManagerEmailRecipient[]>;
  },
): () => Promise<void> {
  const steady = deps.steadyNow ?? steadyNow;
  let revision: string | null = null;
  let quietFrom = steady();

  return async function check() {
    const { outcomes } = deps;
    const now = deps.now();
    const nowIso = now.toISOString();
    const settings = deps.supervisor.current();
    if (!settings.enabled || settings.revision !== revision) {
      revision = settings.revision;
      quietFrom = steady();
    }
    const quietMs = steady() - Math.max(quietFrom, outcomes.runEndedAt ?? 0);
    const quiet =
      settings.schedule !== undefined && quietMs > longestFireAheadMs(settings.schedule);
    if (deps.supervisor.running && !quiet) return;

    const stopped =
      outcomes.runStopped?.code === "backup.settings_changed" ? undefined : outcomes.runStopped;
    const failedAt = (id: string) =>
      outcomes.failed.get(id)?.at ??
      stopped?.since ??
      (quiet ? new Date(now.getTime() - quietMs).toISOString() : undefined) ??
      (settings.loadErrorCode === null ? undefined : nowIso);

    const saved = await readSettings(deps.db, BACKUP_WATCH);
    const box = `${deps.nodeId} ${(await deps.readInstallationStart())?.toISOString() ?? ""}`;
    const before = saved.doc.box === box ? saved.doc.places : {};
    // Without a revision the settings did not load, which says nothing about a person's choice.
    const ids = settings.storedDisabled
      ? []
      : settings.revision === null
        ? Object.keys(before)
        : [...settings.destinations.map(({ id }) => id), ...(settings.cloud ? ["cloud"] : [])];
    const places: Record<string, WatchedPlace> = {};
    for (const id of ids) {
      const stored = outcomes.stored?.get(id) ?? before[id]?.lastGood;
      const place = stored === before[id]?.lastGood ? { ...before[id] } : { lastGood: stored };
      const failed = failedAt(id);
      if (failed !== undefined && !(place.failingSince! <= nowIso)) place.failingSince = failed;
      if (place.lastGood !== undefined || place.failingSince !== undefined) places[id] = place;
    }

    /** Unknown while the saved date is ahead of the clock. */
    const lastGood = (id: string) => {
      const at = places[id]?.lastGood;
      return at !== undefined && at <= nowIso ? at : undefined;
    };
    const olderThan = (at: string, ms: number) => now.getTime() - Date.parse(at) > ms;
    let mails = await readTold(deps.db);
    const naming = (place: WatchedPlace | undefined) =>
      mails.filter((mail) => place?.told?.includes(mail.episode));
    const untold = (id: string) => !naming(places[id]).some((mail) => mail.waiting || mail.reached);
    let failing = Object.entries(places).flatMap(([id, { failingSince }]) =>
      failingSince !== undefined &&
      failedAt(id) !== undefined &&
      olderThan(failingSince, DAY_MS) &&
      olderThan(lastGood(id) ?? failingSince, BACKUP_STALE_AFTER_MS)
        ? [id]
        : [],
    );
    const recipients = failing.some(untold) ? await deps.recipients() : [];
    if (recipients.length > 0) {
      const status = await deps.listStatus();
      if (status.configured) {
        const overdue = status.destinations.filter((d) => d.stale).map((d) => d.id);
        failing = failing.filter((id) => overdue.includes(id));
      } else if (status.loadErrorCode === undefined) failing = [];
    }
    const notify = recipients.length > 0 && failing.some(untold);
    if (!notify && JSON.stringify(places) === JSON.stringify(saved.doc.places)) return;
    const stream = deps.readStream();
    const upToDate = streamUpToDate(stream, (await deps.readSpare?.()) ?? null);

    await withTransaction(deps.db, async (tx) => {
      if (!deps.isPrimary()) return;
      const { timeZone } = await readVenue(tx);
      const day = (at: string) => dayIn(at, timeZone);
      const queue = async (
        key: string,
        people: string[],
        { code, ...facts }: BackupEmailFacts,
      ): Promise<void> => {
        const notAfter = new Date(now.getTime() + MAIL_LIFETIME_MS.box_alert);
        const params = { code, wording: JSON.stringify(facts) };
        for (const personId of new Set(people))
          await enqueueMail(tx, {
            kind: "box_alert",
            dedupeKey: `${key}:${personId}`,
            personId,
            params,
            now,
            notAfter,
          });
      };
      mails = await readTold(tx);
      const ended = Object.entries(saved.doc.places).filter(([id]) => !places[id]?.told);
      const endedMails = ended.flatMap(([, place]) => naming(place));
      // Whether that person needs the second email is known at the next check.
      if (endedMails.some((mail) => mail.sending)) return;
      for (const mail of notify ? mails : endedMails)
        if (mail.waiting) await cancelMail(tx, mail.key, now);

      const reached = (place: WatchedPlace) => naming(place).filter((mail) => mail.reached);
      const back = ended.filter(
        ([id, place]) =>
          id in before && id in places && failedAt(id) === undefined && reached(place).length > 0,
      );
      if (back.length > 0)
        await queue(
          `backup-resumed:${randomUUID()}`,
          back.flatMap(([, place]) => reached(place).map((mail) => mail.personId)),
          {
            code: "backup.resumed",
            working: back.map(([id]) => ({ place: placeOf(id), day: day(places[id]!.lastGood!) })),
            failing: ids.filter((id) => places[id]?.told).map((id) => ({ place: placeOf(id) })),
          },
        );

      if (notify) {
        const episode = randomUUID();
        const dated = (id: string): BackupState => {
          const at = lastGood(id);
          const days = at
            ? { lastGood: day(at) }
            : { failingSince: day(places[id]!.failingSince!) };
          return { place: placeOf(id), ...days };
        };
        const others = ids
          .filter((id) => !failing.includes(id) && lastGood(id) !== undefined)
          .map(dated);
        if (upToDate)
          others.push(
            "toSpare" in stream
              ? { place: "spare", lastGood: day(nowIso) }
              : { place: "stream", upToDate },
          );
        await queue(
          OVERDUE_KEY + episode,
          recipients.map(({ personId }) => personId),
          {
            code: "backup.overdue",
            failing: failing.map((id) => ({
              ...dated(id),
              ...(outcomes.failed.get(id)?.refused && { refused: true }),
            })),
            others,
          },
        );
        for (const id of failing) {
          const earlier = reached(places[id]!).map((mail) => mail.episode);
          places[id]!.told = [...new Set(earlier), episode];
        }
      }
      await saveSettings(tx, BACKUP_WATCH, {
        doc: { box, places },
        expectedRevision: saved.revision,
        personId: null,
      });
    });
  };
}
