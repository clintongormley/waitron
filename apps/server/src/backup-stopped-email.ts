import type { BackupState, BackupEmailFacts } from "@waitron/ui-core/email";
export type { BackupEmailFacts } from "@waitron/ui-core/email";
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
import { streamUpToDate, type backupAlertSource } from "./alert-sources.js";
import { LOCAL_ID } from "./archive-settings.js";
import { BACKUP_STALE_AFTER_MS } from "./backup-config.js";
import { isOverdue } from "./backup-status.js";
import { quietStart } from "./job-runner.js";
import type { BackupSupervisor } from "./backup-supervisor.js";
import { dayIn } from "./cloud-billing.js";
import type { ManagerEmailRecipient } from "./manager-email-recipients.js";
import { FIRST_START_PENDING, type HostStreamView } from "./stream-host.js";

type Copy = "stream" | "spare";
const isCopy = (id: string): id is Copy => id === "stream" || id === "spare";
const placeOf = (id: string): BackupState["place"] =>
  isCopy(id) || id === "cloud" ? id : id === LOCAL_ID ? "folder" : "off_box";

interface WatchedPlace {
  /** When the run that stored the last good backup began; for the continuous copy, a moment it was
   * known good, not always the latest. */
  lastGood?: string;
  /** The first failure since then. */
  failingSince?: string;
  /** The emails that named this place as failing. */
  told?: string[];
}

interface BackupWatch {
  /** The box and its installation, which a restore replaces; another one starts afresh. */
  box: string;
  /** By destination id; the continuous copy is `spare` while it goes to a spare box, or `stream`. */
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
  monotonicMs?: () => number;
  supervisor: Pick<
    BackupSupervisor,
    "watchSettings" | "runStartedAt" | "openFailed" | "plannedAfter" | "cloudTiming"
  >;
  nodeId: string;
  readInstallationStart: () => Promise<Date | null>;
};

/** How long the continuous copy must be behind or stopped, since this start, to count as failing, or
 * be off to be forgotten. A settings save turns it off for a moment, and after a closure the router
 * or the spare box can start later than this box. Also the furthest behind a copy already noted as
 * good may be and still count as good. */
const COPY_SETTLE_MS = 60 * 60 * 1000;
/** The most one look adds to that hour, so that correcting the box's clock does not end it. */
const LOOK_MAX_MS = 10 * 60 * 1000;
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
    waiting: ["pending", "rejected"].includes(row.status) && row.finishedAt === null,
    reached: ["sending", "sent", "unknown"].includes(row.status),
  }));
}

/** After a closure, give scheduled backups a day to catch up before lateness alone counts.
 * The continuous copy has no schedule and still needs evidence of failure since this start. */
export function createBackupWatch(
  deps: BackupReads & {
    db: Database;
    isPrimary: () => boolean;
    quiet: () => boolean;
    /** Nobody while no email can be sent. */
    recipients: () => Promise<readonly ManagerEmailRecipient[]>;
  },
): () => Promise<void> {
  /** `forMs`: how long it has been in `state`. */
  let copy:
    | { id?: Copy; state: "good" | "bad" | "off" | "unheard"; forMs: number; good?: string }
    | undefined;
  const firstDay = quietStart(DAY_MS, deps.monotonicMs);
  let lookedAt = deps.now().getTime();
  let spareLagMs: number | null = null;

  /** Notes the continuous copy in `outcomes` as if a run had ended, and returns the ids to watch. */
  function noteCopy(
    stream: HostStreamView,
    follow: { lagMs: number | null; answered: boolean },
    before: BackupWatch["places"],
    day: (at: string) => string,
  ) {
    const now = deps.now().getTime();
    const passed = Math.min(Math.max(now - lookedAt, 0), LOOK_MAX_MS);
    lookedAt = now;
    const off = !("reason" in stream) || stream.reason === FIRST_START_PENDING;
    const id = off ? copy?.id : "toSpare" in stream ? "spare" : "stream";
    if (id !== copy?.id) copy = undefined;
    const sending = "lagMs" in stream && stream.state === "streaming";
    const lagMs = sending ? Math.max(stream.lagMs, follow.lagMs ?? 0) : Infinity;
    const { lastGood, failingSince } = (id && before[id]) ?? {};
    // A copy that keeps up, but always a little behind, never stopped.
    const keepsUp = lastGood !== undefined && failingSince === undefined && lagMs <= COPY_SETTLE_MS;
    const unreachable = id === "spare" && "lagMs" in stream && stream.bucketProblem !== null;
    const good = !unreachable && (keepsUp || streamUpToDate(stream, follow));
    // Only an answer from the spare makes the copy good; until then it is neither back nor failing.
    const unheard = good && id === "spare" && !follow.answered && copy?.state !== "good";
    const state = unheard ? "unheard" : good ? "good" : off ? "off" : "bad";
    const forMs = state === copy?.state ? copy.forMs + passed : 0;
    copy = { ...copy, id, state, forMs };
    const settled = forMs > COPY_SETTLE_MS;
    const { failed } = deps.outcomes;
    if (off || id === undefined) {
      if (id !== undefined) failed.delete(id);
      if (!settled) return Object.keys(before).filter(isCopy);
      delete copy.good;
      return [];
    }
    const stored = (deps.outcomes.stored ??= new Map());
    if (unheard) failed.delete(id);
    else if (good) {
      copy.good = new Date(now - lagMs).toISOString();
      failed.delete(id);
      // One save a day while it stays up to date, at the first look of the venue's day.
      const saved =
        failingSince === undefined && lastGood !== undefined && day(lastGood) === day(copy.good);
      stored.set(id, saved ? lastGood : copy.good);
    } else if (settled) {
      const refused = "lagMs" in stream && stream.bucketProblem?.reason === "access_denied";
      failed.set(id, { at: new Date(now - forMs).toISOString(), ...(refused && { refused }) });
      if (copy.good !== undefined) stored.set(id, copy.good);
    }
    return [id];
  }

  return async function check() {
    const { runStartedAt, openFailed } = deps.supervisor;
    if (runStartedAt && deps.now().getTime() - Date.parse(runStartedAt) < DAY_MS) return;
    const { outcomes } = deps;
    const now = deps.now();
    const nowIso = now.toISOString();
    const settings = deps.supervisor.watchSettings();
    const stopped =
      outcomes.runStopped?.code === "backup.settings_changed" ? undefined : outcomes.runStopped;
    const failedAt = (id: string) =>
      outcomes.failed.get(id)?.at ??
      (isCopy(id)
        ? undefined
        : (stopped?.since ??
          (settings.loadErrorCode === null && !openFailed ? undefined : nowIso)));

    const saved = await readSettings(deps.db, BACKUP_WATCH);
    const box = `${deps.nodeId} ${(await deps.readInstallationStart())?.toISOString() ?? ""}`;
    const before = saved.doc.box === box ? saved.doc.places : {};
    const stream = deps.readStream();
    // While the spare cannot say how far behind it is, what it said last stands.
    const toSpare = "toSpare" in stream;
    const answer = toSpare ? (await deps.readSpare?.().catch(() => null))?.lagMs : undefined;
    spareLagMs = toSpare ? (answer ?? spareLagMs) : null;
    const follow = { lagMs: spareLagMs, answered: typeof answer === "number" };
    const { timeZone } = await readVenue(deps.db);
    const day = (at: string) => dayIn(at, timeZone);
    const copies = noteCopy(stream, follow, before, day);
    // Without a revision the settings did not load, which says nothing about a person's choice.
    const configured = settings.storedDisabled
      ? []
      : settings.revision === null
        ? Object.keys(before).filter((id) => !isCopy(id))
        : [...settings.destinations.map(({ id }) => id), ...(settings.cloud ? ["cloud"] : [])];
    const archives = deps.safeMode ? configured.filter((id) => id !== "cloud") : configured;
    const ids = [...configured, ...copies];
    for (const id of Object.keys(before).filter((id) => !ids.includes(id))) {
      outcomes.failed.delete(id);
      outcomes.stored?.delete(id);
    }
    const timing = settings.cloud
      ? await deps.supervisor.cloudTiming().catch(() => undefined)
      : undefined;
    const weekly = timing?.due !== undefined ? timing : undefined;
    const places: Record<string, WatchedPlace> = {};
    for (const id of ids) {
      if (deps.safeMode && id === "cloud") continue;
      // An upload alone cannot end a warning while its confirmation is unreadable.
      if (id === "cloud" && !timing && before[id]?.told) {
        places[id] = before[id];
        continue;
      }
      if (id === "cloud" && weekly?.lost) {
        places[id] = {
          lastGood: weekly.lastGood,
          failingSince: new Date(weekly.due).toISOString(),
          told: before[id]?.told,
        };
        continue;
      }
      const stored =
        id === "cloud" && weekly
          ? weekly.lastGood
          : (outcomes.stored?.get(id) ?? before[id]?.lastGood);
      const place = stored === before[id]?.lastGood ? { ...before[id] } : { lastGood: stored };
      place.failingSince ??= failedAt(id);
      if (place.lastGood !== undefined || place.failingSince !== undefined) places[id] = place;
    }

    const olderThan = (at: string, ms: number) => now.getTime() - Date.parse(at) > ms;
    let mails = await readTold(deps.db);
    const naming = (place: WatchedPlace | undefined) =>
      mails.filter((mail) => place?.told?.includes(mail.episode));
    const ended = Object.entries(saved.doc.places).filter(
      ([id]) => !places[id]?.told && !(deps.safeMode && id === "cloud"),
    );
    if (deps.quiet() && !ended.some(([, place]) => naming(place).some((mail) => mail.waiting)))
      return;
    const untold = (id: string) => !naming(places[id]).some((mail) => mail.waiting || mail.reached);
    let failing: string[] = [];
    const planned = deps.supervisor.plannedAfter();
    for (const [id, { lastGood, failingSince }] of Object.entries(places)) {
      if (id === "cloud" && weekly) {
        if ((weekly.lost || failedAt(id) || !firstDay()) && now.getTime() - weekly.due > 2 * DAY_MS)
          failing.push(id);
        continue;
      }
      const failed =
        failingSince !== undefined && failedAt(id) !== undefined && olderThan(failingSince, DAY_MS);
      if (!failed && (isCopy(id) || !lastGood || firstDay())) continue;
      if (!olderThan(lastGood ?? failingSince!, BACKUP_STALE_AFTER_MS)) continue;
      if (
        lastGood &&
        !isCopy(id) &&
        id !== "cloud" &&
        planned &&
        !(await isOverdue(Date.parse(lastGood), BACKUP_STALE_AFTER_MS, now, planned))
      )
        continue;
      failing.push(id);
    }
    const recipients = failing.some(untold) ? await deps.recipients() : [];
    if (recipients.length > 0) {
      const status = await deps.listStatus();
      if (status.configured) {
        const overdue = status.destinations.filter((d) => d.stale).map((d) => d.id);
        failing = failing.filter((id) => isCopy(id) || overdue.includes(id));
      } else if (!openFailed && status.loadErrorCode === undefined)
        failing = failing.filter(isCopy);
    }
    // Pausing Cloud must not forget a failure already reported before this start.
    if (deps.safeMode && before.cloud) places.cloud = before.cloud;
    const notify = recipients.length > 0 && failing.some(untold);
    if (!notify && JSON.stringify(places) === JSON.stringify(saved.doc.places)) return;

    await withTransaction(deps.db, async (tx) => {
      if (!deps.isPrimary()) return;
      if (deps.supervisor.watchSettings().revision !== settings.revision) return;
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
      const endedMails = ended.flatMap(([, place]) => naming(place));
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
            failing: [...archives, ...copies]
              .filter((id) => places[id]?.told && (!isCopy(id) || copy?.state === "bad"))
              .map((id) => ({ place: placeOf(id) })),
          },
        );

      if (notify) {
        const episode = randomUUID();
        const dated = (id: string): BackupState => {
          const { lastGood, failingSince } = places[id]!;
          const days = lastGood
            ? { lastGood: day(lastGood) }
            : { failingSince: day(failingSince!) };
          return { place: placeOf(id), ...days };
        };
        const others = archives
          .filter((id) => !failing.includes(id) && places[id]?.lastGood !== undefined)
          .map(dated);
        const known = copy?.state === "good" && (copy.id !== "spare" || follow.answered);
        if (known && streamUpToDate(stream, follow))
          others.push({ place: toSpare ? "spare" : "stream", upToDate: true });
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
