import { fullDiskSubject } from "./testing/i18n/account-mail-words.js";
import * as notices from "./text-email.js";
import { runBoxEmailDuty } from "./testing/box-email-duty.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { eq, sql } from "drizzle-orm";
import { CORE_MIGRATIONS, incidents, outgoingMail } from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { AppError } from "@waitron/shared";
import { boxAlertMail } from "./box-alert-mail.js";
import { runMailPass } from "./mail-sender.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BOX_EMAIL_CHECK_MS,
  boxEmailMessage,
  createBoxEmailDuty,
  boxAlertMailJob,
  transientBoxAlertMail,
  type BoxEmailCode,
  type BoxEmailContext,
  type EmailedIncident,
} from "./box-alert-email.js";
import type { LastOfferedUpgrade } from "./box-host-client.js";
import type { BackupOutcomeHolder } from "./alert-sources.js";
import type { EmailDelivery } from "./email-delivery.js";
import type { FreeSpaceReading } from "./free-space-watch.js";
import type { Logger } from "./logger.js";
import type { ManagerEmailRecipient } from "./manager-email-recipients.js";
import type { OwnedStaffNotice, StaffNoticesRead } from "./staff-notices.js";
import type { TextEmailSender } from "./text-email.js";

type Line = [string, string, Record<string, unknown> | undefined];

const VENUE = "Corner Bistro";
const SMTP = { url: "smtp://127.0.0.1:1", from: "box@example.test" };
const ANNA: ManagerEmailRecipient = {
  personId: "p-ana",
  email: "ana@example.test",
  language: "es",
};
const BEN: ManagerEmailRecipient = { personId: "p-ben", email: "ben@example.test", language: "en" };

function at(minute: number): Date {
  return new Date(Date.UTC(2026, 9, 23, 12, minute));
}

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
beforeEach(async () => {
  await seedVenue(suite.db, { name: VENUE });
  for (const recipient of [ANNA, BEN]) {
    await seedPersons(suite.db, {
      id: recipient.personId,
      displayName: recipient.personId,
      role: "admin",
      email: recipient.email,
      locale: recipient.language === "es" ? "es-ES" : "en-GB",
    });
  }
});

function duty({ startedAt = at(0) } = {}) {
  let now = startedAt;
  const controller = new AbortController();
  const previousEpisodeMailIds = new Set(
    suite.db
      .all<{ id: string }>(sql`select id from outgoing_mail where ${transientBoxAlertMail()}`)
      .map((row) => row.id),
  );
  const owner = boxAlertMail({
    previousEpisodeMailIds,
    venueLanguage: "en",
    managementOrigin: "https://waitron.local",
    log: (...args) => log(...args),
  });
  const known = new Set<string>();
  const sources = [
    "dashboard",
    "fiscal_filing",
    "payment_check",
    "kitchen_timer",
    "demo_seed",
    "readiness_test",
    "operator_script",
    "backup",
  ] as const;
  async function store(incident: EmailedIncident, handled: boolean) {
    if (!known.has(incident.id)) {
      await suite.db
        .insert(incidents)
        .values({
          ...incident,
          source: sources[known.size % sources.length]!,
          severity: "warning",
          detectedAt: now.toISOString(),
          acknowledgedAt: handled ? now.toISOString() : null,
        })
        .onConflictDoUpdate({
          target: incidents.id,
          set: { acknowledgedAt: handled ? now.toISOString() : null },
        });
      known.add(incident.id);
    } else {
      await suite.db
        .update(incidents)
        .set({ acknowledgedAt: handled ? now.toISOString() : null })
        .where(eq(incidents.id, incident.id));
    }
  }
  async function syncIncidents() {
    for (const id of known) {
      if (!state.incidents.some((incident) => incident.id === id))
        await suite.db
          .update(incidents)
          .set({ acknowledgedAt: now.toISOString() })
          .where(eq(incidents.id, id));
    }
    for (const incident of state.incidents) await store(incident, false);
  }
  const lines: Line[] = [];
  const log: Logger = (level, event, fields) => lines.push([level, event, fields]);
  const events = (event: string) => lines.filter((line) => line[1] === event);
  const armed: { ms: number; fn: () => void; cancelled: boolean }[] = [];
  const state = {
    diskSince: null as Date | null,
    lowSince: null as Date | null,
    recipients: [ANNA, BEN] as readonly ManagerEmailRecipient[],
    delivery: { mode: "smtp", smtp: SMTP } as EmailDelivery,
    cloudRelayEnabled: false as boolean | Error,
    paidCloudRelayEnabled: false,
    notices: { notices: [], unavailable: [] } as StaffNoticesRead,
    incidents: [] as readonly EmailedIncident[],
    backupStopped: undefined as BackupOutcomeHolder["runStopped"],
    lastOfferedUpgrade: null as LastOfferedUpgrade | null,
    primary: true,
    quiet: false,
  };
  const context = vi.fn(async (): Promise<BoxEmailContext> => ({
    venue: VENUE,
    recipients: state.recipients,
    delivery: state.delivery,
  }));
  const filingWarning = vi.fn(async () => false);
  const moduleNotices = vi.fn(async (): Promise<StaffNoticesRead> => state.notices);
  const emailedIncidents = vi.fn(async (): Promise<readonly EmailedIncident[]> => state.incidents);
  const send = vi.fn<
    (
      message: Parameters<TextEmailSender>[0],
    ) => Promise<"sent" | "rejected" | "unknown" | "uncertain">
  >(async () => "sent");
  const handle = runBoxEmailDuty({
    lastOfferedUpgrade: async () => state.lastOfferedUpgrade,
    db: suite.db,
    now: () => now,
    disk: { since: () => state.diskSince },
    space: {
      current: (): FreeSpaceReading =>
        state.lowSince === null
          ? { freeBytes: null, readAt: null, lowSince: null }
          : { freeBytes: 1, readAt: state.lowSince, lowSince: state.lowSince },
    },
    filingWarning,
    moduleNotices,
    emailedIncidents,
    backupStopped: () => state.backupStopped,
    context,
    cloudRelayEnabled: async () => {
      if (state.cloudRelayEnabled instanceof Error) throw state.cloudRelayEnabled;
      return state.cloudRelayEnabled;
    },
    paidCloudRelayEnabled: async () => state.paidCloudRelayEnabled,
    send: (message) =>
      send(message).then((outcome) => (outcome === "uncertain" ? "unknown" : outcome)),
    isPrimary: () => state.primary,
    quiet: () => state.quiet,
    intervalMs: BOX_EMAIL_CHECK_MS,
    log,
    timer: (ms, fn) => {
      const entry = { ms, fn, cancelled: false };
      armed.push(entry);
      return { cancel: () => (entry.cancelled = true) };
    },
  });
  const drain = async () => {
    await syncIncidents();
    while (
      (
        await runMailPass({
          db: suite.db,
          owners: [owner],
          now: () => now,
          isPrimary: () => state.primary,
          signal: controller.signal,
          log,
          resolveDelivery: async () => state.delivery,
          send: async (smtp, message) => {
            let outcome;
            try {
              outcome = await send({
                smtp,
                recipient: String(message.to),
                subject: String(message.subject),
                text: String(message.text),
              });
            } catch {
              outcome = "unknown";
            }
            if (outcome === "sent") return { status: "sent" };
            if (outcome === "uncertain") return { status: "unknown", reason: "email.test_timeout" };
            return {
              status: "rejected",
              serverRefused: outcome === "rejected",
              reason: "email.test_connection_refused",
            };
          },
        })
      ).processed
    ) {
      /* drain to idle */
    }
  };
  const check = async ({ advanceMs = 60_000 } = {}) => {
    now = new Date(now.getTime() + advanceMs);
    await syncIncidents();
    const n = armed.length;
    armed.at(-1)!.fn();
    await vi.waitFor(() => expect(armed.length).toBe(n + 1));
  };
  const tick = async (options?: { advanceMs?: number }) => {
    await check(options);
    if (state.diskSince === null) await drain();
  };
  const remember = async (incident: EmailedIncident) => {
    await store(incident, true);
    handle.remember(incident);
  };
  const sent = () =>
    send.mock.calls.map(([message]) => ({
      recipient: message.recipient,
      subject: String(message.subject),
      text: String(message.text),
    }));
  return {
    handle,
    armed,
    state,
    context,
    filingWarning,
    moduleNotices,
    emailedIncidents,
    send,
    sent,
    tick,
    check,
    drain,
    remember,
    controller,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
    rows: () => suite.db.select().from(outgoingMail),
    lines,
    events,
  };
}

function notice(code: string): OwnedStaffNotice {
  return { owner: "fiscal-verifactu", key: code, code, severity: "error", params: {} };
}

it("queues low space through Cloud and keeps an unusable clock on the box path", async () => {
  const d = duty();
  d.state.cloudRelayEnabled = true;
  d.state.delivery = { mode: "unconfigured" };
  d.state.lowSince = at(0);
  d.state.notices = { notices: [notice("clock.unusable")], unavailable: [] };
  await d.check();
  expect((await d.rows()).map(({ params }) => params.code)).toEqual([
    "storage.space_low",
    "storage.space_low",
  ]);
  expect(d.events("box_email.not_configured").map(([, , fields]) => fields?.code)).toEqual([
    "clock.unusable",
  ]);
});

it("queues an ordinary start alert after paid consent and leaves an unusable clock on its own route", async () => {
  const d = duty();
  d.state.delivery = { mode: "unconfigured" };
  d.state.cloudRelayEnabled = true;
  d.state.incidents = [{ id: "unconfirmed-start", code: "start.selling_unconfirmed", params: {} }];
  d.state.notices = { notices: [notice("clock.unusable")], unavailable: [] };
  await d.check();
  expect(await d.rows()).toEqual([]);
  d.state.paidCloudRelayEnabled = true;
  await d.check();
  expect((await d.rows()).map(({ params }) => params.code)).toEqual([
    "start.selling_unconfirmed",
    "start.selling_unconfirmed",
  ]);
});

it("leaves full-disk mail on its direct path even with Cloud enabled", async () => {
  const d = duty();
  d.state.cloudRelayEnabled = true;
  d.state.delivery = { mode: "unconfigured" };
  d.state.diskSince = at(0);
  await d.check();
  expect(await d.rows()).toEqual([]);
  expect(d.events("box_email.not_configured").map(([, , fields]) => fields?.code)).toEqual([
    "storage.disk_full",
  ]);
});

it("still checks the alerts when the saved Cloud choice cannot be read", async () => {
  const d = duty();
  d.state.cloudRelayEnabled = new AppError("cloud.state_invalid", {});
  d.state.delivery = { mode: "unconfigured" };
  d.state.lowSince = at(0);
  d.state.notices = { notices: [notice("clock.unusable")], unavailable: [] };
  await d.check();
  await d.check();
  expect(await d.rows()).toEqual([]);
  expect(d.events("box_email.not_configured").map(([, , fields]) => fields?.code)).toEqual([
    "storage.space_low",
    "clock.unusable",
  ]);
  expect(d.events("box_email.check_failed")).toEqual([]);
});

it("reports a failure from reading saved mail settings", async () => {
  const d = duty();
  d.state.cloudRelayEnabled = new Error("Saved mail lookup failed");
  d.state.delivery = { mode: "unconfigured" };
  d.state.lowSince = at(0);
  await d.check();
  expect(d.events("box_email.check_failed")).toEqual([
    ["warn", "box_email.check_failed", { errorCode: "unknown" }],
  ]);
});

const OLD_BACKUPS: EmailedIncident = {
  id: "i-old-backups",
  code: "backup.archives_deleted",
  params: { count: 2, date: "2026-10-27", lastDate: "2026-10-27", severalDays: false },
};

const MORE_OLD_BACKUPS: EmailedIncident = {
  id: "i-more-old-backups",
  code: "backup.archives_deleted",
  params: { count: 3, date: "2026-10-20", lastDate: "2026-10-26", severalDays: true },
};

function step(id: string, stepMs: number): EmailedIncident {
  return {
    id,
    code: "clock.corrected",
    params: {
      confirmationId: `c-${id}`,
      source: "admin",
      person: "Anna",
      deviceId: null,
      device: null,
      before: "2025-03-14T08:12:00.000Z",
      beforeOffsetMinutes: 60,
      after: "2026-10-18T21:40:00.000Z",
      afterOffsetMinutes: 120,
      stepMs,
      direction: "forward",
      verified: true,
      unverified: false,
      byAdmin: true,
      byStaff: false,
    },
  };
}

const FIRST_STEP = step("i-step-1", 86_400_000);
const SECOND_STEP = step("i-step-2", 3_600_000);

function clockEmail(incident: EmailedIncident, recipient: ManagerEmailRecipient) {
  return {
    recipient: recipient.email,
    ...boxEmailMessage(incident.code, recipient.language, VENUE, incident.params),
  };
}

const turn = () => new Promise((resolve) => setImmediate(resolve));

function held<T>() {
  let release!: (value: T) => void;
  const promise = new Promise<T>((resolve) => (release = resolve));
  return { promise, release };
}

function expected(code: BoxEmailCode, recipient: ManagerEmailRecipient) {
  return {
    recipient: recipient.email,
    ...boxEmailMessage(code, recipient.language, VENUE),
  };
}

describe("runBoxEmailDuty for the box setting its clock", () => {
  it("emails an open clock.corrected alert to each manager once", async () => {
    const d = duty();
    d.state.incidents = [FIRST_STEP];
    await d.tick();
    await d.tick();
    expect(d.sent()).toEqual([clockEmail(FIRST_STEP, ANNA), clockEmail(FIRST_STEP, BEN)]);
  });

  it("emails both of two steps inside one check interval, each once, though the first is handled", async () => {
    const d = duty();
    await d.remember(FIRST_STEP);
    // The second step marks the first handled, so the read answers only the second.
    await d.remember(SECOND_STEP);
    d.state.incidents = [SECOND_STEP];
    await d.tick();
    await d.tick();
    expect(d.sent()).toEqual([
      clockEmail(FIRST_STEP, ANNA),
      clockEmail(FIRST_STEP, BEN),
      clockEmail(SECOND_STEP, ANNA),
      clockEmail(SECOND_STEP, BEN),
    ]);
  });

  it("sends a remembered step whose send failed on the next check, though it is handled, then never again", async () => {
    const d = duty();
    d.state.recipients = [BEN];
    d.send.mockImplementationOnce(async () => "rejected");
    await d.remember(FIRST_STEP);
    d.state.incidents = [FIRST_STEP];
    await d.tick();
    d.state.incidents = [];
    await d.tick();
    await d.tick();
    await d.tick();
    expect(d.sent()).toEqual([clockEmail(FIRST_STEP, BEN), clockEmail(FIRST_STEP, BEN)]);
    expect(d.context).toHaveBeenCalledTimes(1);
  });

  it("tries a handled step's failed send again on the next check", async () => {
    const d = duty();
    d.state.recipients = [BEN];
    d.send.mockImplementationOnce(async () => "unknown");
    await d.remember(FIRST_STEP);
    await d.tick();
    await d.tick();
    await d.tick();
    expect(d.sent()).toEqual([clockEmail(FIRST_STEP, BEN), clockEmail(FIRST_STEP, BEN)]);
  });

  it("ends a handled step's email for a manager whose address was refused outright", async () => {
    const d = duty();
    d.state.recipients = [ANNA, BEN];
    d.send.mockImplementation(async ({ recipient }) =>
      recipient === BEN.email ? "rejected" : "sent",
    );
    await d.remember(FIRST_STEP);
    await d.remember(SECOND_STEP);
    for (let i = 0; i < 4; i++) await d.tick();
    expect(d.sent()).toEqual([
      clockEmail(FIRST_STEP, ANNA),
      clockEmail(FIRST_STEP, BEN),
      clockEmail(SECOND_STEP, ANNA),
      clockEmail(SECOND_STEP, BEN),
    ]);
    expect(d.context).toHaveBeenCalledTimes(1);
  });

  it("keeps trying a refused address while the step's alert stays open", async () => {
    const d = duty();
    d.state.recipients = [BEN];
    d.send.mockImplementationOnce(async () => "rejected");
    d.state.incidents = [FIRST_STEP];
    await d.tick();
    await d.tick();
    expect(d.sent()).toEqual([clockEmail(FIRST_STEP, BEN), clockEmail(FIRST_STEP, BEN)]);
  });

  it("ends a step's email once it has reached everyone and the alert is handled", async () => {
    const d = duty();
    d.state.incidents = [FIRST_STEP];
    await d.tick();
    d.state.incidents = [];
    for (let i = 0; i < 3; i++) await d.tick();
    expect(d.sent()).toEqual([clockEmail(FIRST_STEP, ANNA), clockEmail(FIRST_STEP, BEN)]);
    expect(d.context).toHaveBeenCalledTimes(1);
  });

  it("drops a remembered step after its no-recipients line when there is no one to email", async () => {
    const d = duty();
    d.state.recipients = [];
    await d.remember(FIRST_STEP);
    await d.tick();
    d.state.recipients = [BEN];
    await d.tick();
    await d.tick();
    expect(d.events("box_email.no_recipients")).toEqual([
      ["warn", "box_email.no_recipients", { code: "clock.corrected" }],
    ]);
    expect(d.send).not.toHaveBeenCalled();
    expect(d.context).toHaveBeenCalledTimes(1);
  });

  it("drops a remembered step after its not-configured line when email is not set up", async () => {
    const d = duty();
    d.state.delivery = { mode: "unconfigured" } as EmailDelivery;
    await d.remember(FIRST_STEP);
    await d.tick();
    d.state.delivery = { mode: "smtp", smtp: SMTP } as EmailDelivery;
    await d.tick();
    expect(d.events("box_email.not_configured")).toHaveLength(1);
    expect(d.send).not.toHaveBeenCalled();
  });

  it("emails a step the read found open and a later step then handled, once each", async () => {
    const d = duty();
    d.state.recipients = [BEN];
    d.send.mockImplementationOnce(async () => "unknown");
    d.state.incidents = [FIRST_STEP];
    await d.tick();
    d.state.incidents = [SECOND_STEP];
    await d.tick();
    await d.tick();
    expect(d.sent()).toEqual([
      clockEmail(FIRST_STEP, BEN),
      clockEmail(FIRST_STEP, BEN),
      clockEmail(SECOND_STEP, BEN),
    ]);
  });

  it("still sends nothing for a remembered alert other than a step handled before it was sent", async () => {
    const d = duty();
    await d.remember(MORE_OLD_BACKUPS);
    await d.tick();
    await d.tick();
    expect(d.send).not.toHaveBeenCalled();
  });
});

describe("box alert runner job", () => {
  it("halts before a stepdown waits for an in-flight alert read", async () => {
    const d = duty();
    const read = held<readonly EmailedIncident[]>();
    d.emailedIncidents.mockImplementationOnce(() => read.promise);
    const decision = createBoxEmailDuty({
      db: suite.db,
      now: () => at(0),
      disk: { since: () => null },
      space: { current: () => ({ freeBytes: null, readAt: null, lowSince: null }) },
      moduleNotices: d.moduleNotices,
      emailedIncidents: d.emailedIncidents,
      backupStopped: () => undefined,
      context: d.context,
      send: async (message) => {
        const outcome = await d.send(message);
        return outcome === "uncertain" ? "unknown" : outcome;
      },
      isPrimary: () => true,
      log: () => {},
    });
    const job = boxAlertMailJob(decision, 60_000);
    const controller = new AbortController();
    const pending = job.pass({ now: at(1), signal: controller.signal });
    await vi.waitFor(() => expect(d.emailedIncidents).toHaveBeenCalled());
    controller.abort();
    read.release([OLD_BACKUPS]);
    await pending;
    expect(d.context).not.toHaveBeenCalled();
    expect(await d.rows()).toEqual([]);
    await d.handle.stop();
  });
});

describe("runBoxEmailDuty", () => {
  it("emails each manager once when the low-space warning comes on, in their own language", async () => {
    const d = duty();
    d.state.lowSince = at(1);
    await d.tick();
    expect(d.sent()).toEqual([
      expected("storage.space_low", ANNA),
      expected("storage.space_low", BEN),
    ]);
    expect(d.send.mock.calls[0]![0].smtp).toEqual(SMTP);
    expect(d.events("box_email.sent")).toEqual([
      ["info", "box_email.sent", { code: "storage.space_low" }],
      ["info", "box_email.sent", { code: "storage.space_low" }],
    ]);
    await d.tick();
    expect(d.send).toHaveBeenCalledTimes(2);
  });

  it("sends the full disk warning directly in Galician", async () => {
    const d = duty();
    const manager = { ...ANNA, localLanguage: "gl-ES" as const };
    d.state.recipients = [manager];
    d.state.diskSince = at(1);
    await d.tick();
    expect(d.sent()[0]?.subject).toContain(fullDiskSubject);
  });

  it("a box found full and low at once emails only the full disk", async () => {
    const d = duty();
    d.state.lowSince = at(1);
    d.state.diskSince = at(1);
    await d.tick();
    await d.tick();
    expect(d.sent()).toEqual([
      expected("storage.disk_full", ANNA),
      expected("storage.disk_full", BEN),
    ]);
  });

  it("a disk going from low to full emails both, once each", async () => {
    const d = duty();
    d.state.lowSince = at(1);
    await d.tick();
    d.state.diskSince = at(2);
    await d.tick();
    await d.tick();
    expect(d.sent()).toEqual([
      expected("storage.space_low", ANNA),
      expected("storage.space_low", BEN),
      expected("storage.disk_full", ANNA),
      expected("storage.disk_full", BEN),
    ]);
  });

  it("a stop that lifts and returns while space stays low sends nothing more", async () => {
    const d = duty();
    d.state.lowSince = at(1);
    d.state.diskSince = at(1);
    await d.tick();
    d.state.diskSince = null;
    await d.tick();
    d.state.diskSince = at(3);
    await d.tick();
    expect(d.sent()).toEqual([
      expected("storage.disk_full", ANNA),
      expected("storage.disk_full", BEN),
    ]);
  });

  it("cancels waiting low-space mail for managers reached by the full-disk email", async () => {
    const d = duty();
    d.state.lowSince = at(1);
    d.send.mockResolvedValue("unknown");
    await d.tick();
    d.state.diskSince = at(2);
    d.send.mockResolvedValue("sent");
    await d.tick();
    d.send.mockClear();
    d.state.diskSince = null;
    await d.tick();
    expect(d.send).not.toHaveBeenCalled();
    expect((await d.rows()).map((row) => row.status)).toEqual(["cancelled", "cancelled"]);
  });

  it("a full disk whose email never went sends the low-space email once the stop lifts", async () => {
    const d = duty();
    d.state.recipients = [ANNA];
    d.send.mockImplementation(async () => "unknown");
    d.state.lowSince = at(1);
    d.state.diskSince = at(1);
    await d.tick();
    await d.tick();
    d.send.mockImplementation(async () => "sent");
    d.state.diskSince = null;
    await d.tick();
    expect(d.sent()).toEqual([
      expected("storage.disk_full", ANNA),
      expected("storage.disk_full", ANNA),
      expected("storage.space_low", ANNA),
    ]);
    await d.tick();
    expect(d.send).toHaveBeenCalledTimes(3);
  });

  it("a full disk found without email settings sends the low-space email once the stop lifts and settings appear", async () => {
    const d = duty();
    d.state.delivery = { mode: "unconfigured" };
    d.state.lowSince = at(1);
    d.state.diskSince = at(1);
    await d.tick();
    d.state.diskSince = null;
    d.state.delivery = { mode: "smtp", smtp: SMTP };
    await d.tick();
    expect(d.sent()).toEqual([
      expected("storage.space_low", ANNA),
      expected("storage.space_low", BEN),
    ]);
  });

  it("a manager added after the stop lifts, while space stays low, gets the low-space email and the others nothing more", async () => {
    const d = duty();
    d.state.recipients = [ANNA];
    d.state.lowSince = at(1);
    d.state.diskSince = at(1);
    await d.tick();
    d.state.diskSince = null;
    await d.tick();
    d.state.recipients = [ANNA, BEN];
    await d.tick();
    await d.tick();
    expect(d.sent()).toEqual([
      expected("storage.disk_full", ANNA),
      expected("storage.space_low", BEN),
    ]);
  });

  it("once both are off the episode ends, and the next fall emails again", async () => {
    const d = duty();
    d.state.lowSince = at(1);
    await d.tick();
    d.state.lowSince = null;
    await d.tick();
    d.state.lowSince = at(3);
    await d.tick();
    expect(d.sent()).toEqual([
      expected("storage.space_low", ANNA),
      expected("storage.space_low", BEN),
      expected("storage.space_low", ANNA),
      expected("storage.space_low", BEN),
    ]);
  });

  it("a send that could not be made is tried the next minute; one already accepted is not", async () => {
    const d = duty();
    d.send.mockImplementation(async ({ recipient }) =>
      recipient === ANNA.email && d.send.mock.calls.length === 1 ? "unknown" : "sent",
    );
    d.state.lowSince = at(1);
    await d.tick();
    expect(d.sent().map((m) => m.recipient)).toEqual([ANNA.email, BEN.email]);
    await d.tick();
    expect(d.sent().map((m) => m.recipient)).toEqual([ANNA.email, BEN.email, ANNA.email]);
    await d.tick();
    expect(d.send).toHaveBeenCalledTimes(3);
  });

  it("a send the mail server refused is tried again the next minute, and goes", async () => {
    const d = duty();
    d.send.mockImplementation(async ({ recipient }) =>
      recipient === BEN.email && d.send.mock.calls.length <= 2 ? "rejected" : "sent",
    );
    d.state.lowSince = at(1);
    await d.tick();
    expect(d.sent().map((m) => m.recipient)).toEqual([ANNA.email, BEN.email]);
    expect(d.events("box_email.sent")).toHaveLength(1);
    await d.tick();
    expect(d.sent().map((m) => m.recipient)).toEqual([ANNA.email, BEN.email, BEN.email]);
    expect(d.events("box_email.sent")).toHaveLength(2);
    await d.tick();
    expect(d.send).toHaveBeenCalledTimes(3);
  });

  it("a sender that throws counts as not sent", async () => {
    const d = duty();
    d.send.mockImplementationOnce(async () => {
      throw new Error("socket closed");
    });
    d.state.lowSince = at(1);
    await d.tick();
    expect(d.sent().map((m) => m.recipient)).toEqual([ANNA.email, BEN.email]);
    await d.tick();
    expect(d.sent().map((m) => m.recipient)).toEqual([ANNA.email, BEN.email, ANNA.email]);
  });

  it("without email settings it sends nothing, says so once, and sends once settings appear", async () => {
    const d = duty();
    d.state.delivery = { mode: "unconfigured" };
    d.state.lowSince = at(1);
    await d.tick();
    await d.tick();
    expect(d.send).not.toHaveBeenCalled();
    expect(d.events("box_email.not_configured")).toEqual([
      ["warn", "box_email.not_configured", { code: "storage.space_low" }],
    ]);
    d.state.delivery = { mode: "smtp", smtp: SMTP };
    await d.tick();
    expect(d.sent()).toEqual([
      expected("storage.space_low", ANNA),
      expected("storage.space_low", BEN),
    ]);
  });

  it("a manager added during an episode gets it at the next check", async () => {
    const d = duty();
    d.state.recipients = [ANNA];
    d.state.lowSince = at(1);
    await d.tick();
    d.state.recipients = [ANNA, BEN];
    await d.tick();
    expect(d.sent()).toEqual([
      expected("storage.space_low", ANNA),
      expected("storage.space_low", BEN),
    ]);
  });

  it("with nobody to email it says so once", async () => {
    const d = duty();
    d.state.recipients = [];
    d.state.lowSince = at(1);
    await d.tick();
    await d.tick();
    expect(d.send).not.toHaveBeenCalled();
    expect(d.events("box_email.no_recipients")).toEqual([
      ["warn", "box_email.no_recipients", { code: "storage.space_low" }],
    ]);
  });

  it("checks a minute after start, then a minute after each check finishes", async () => {
    const d = duty();
    expect(d.armed).toEqual([{ ms: 60_000, fn: expect.any(Function), cancelled: false }]);
    await d.tick();
    expect(d.armed).toHaveLength(2);
    expect(d.armed[1]!.ms).toBe(60_000);
  });

  it("a check whose reads throw is logged, and the next is armed", async () => {
    const d = duty();
    d.context.mockRejectedValueOnce(new Error("boom"));
    d.state.lowSince = at(1);
    await d.tick();
    expect(d.events("box_email.check_failed")).toEqual([
      ["warn", "box_email.check_failed", { errorCode: "unknown" }],
    ]);
    expect(d.armed.at(-1)!.ms).toBe(60_000);
  });

  it("reads nothing when there is nothing to email", async () => {
    const d = duty();
    await d.tick();
    await d.tick();
    expect(d.context).not.toHaveBeenCalled();
    expect(d.send).not.toHaveBeenCalled();
  });

  it("emails a module's clock notice once, and again in a new episode", async () => {
    const d = duty();
    d.state.notices = { notices: [notice("clock.unusable")], unavailable: [] };
    await d.tick();
    expect(d.sent()).toEqual([expected("clock.unusable", ANNA), expected("clock.unusable", BEN)]);
    await d.tick();
    expect(d.send).toHaveBeenCalledTimes(2);
    d.state.notices = { notices: [], unavailable: [] };
    await d.tick();
    d.state.notices = { notices: [notice("clock.unusable")], unavailable: [] };
    await d.tick();
    expect(d.sent()).toEqual([
      expected("clock.unusable", ANNA),
      expected("clock.unusable", BEN),
      expected("clock.unusable", ANNA),
      expected("clock.unusable", BEN),
    ]);
  });

  it("keeps a module's episode while its check fails", async () => {
    const d = duty();
    d.state.notices = { notices: [notice("clock.unusable")], unavailable: [] };
    await d.tick();
    expect(d.send).toHaveBeenCalledTimes(2);
    d.state.notices = { notices: [], unavailable: ["fiscal-verifactu"] };
    await d.tick();
    d.state.notices = { notices: [notice("clock.unusable")], unavailable: [] };
    await d.tick();
    expect(d.send).toHaveBeenCalledTimes(2);
  });

  it("tries a failed clock email again while its module's check fails", async () => {
    const d = duty();
    d.state.recipients = [ANNA];
    d.send.mockImplementationOnce(async () => "rejected");
    d.state.notices = { notices: [notice("clock.unusable")], unavailable: [] };
    await d.tick();
    d.state.notices = { notices: [], unavailable: ["fiscal-verifactu"] };
    await d.tick();
    expect(d.sent()).toEqual([expected("clock.unusable", ANNA), expected("clock.unusable", ANNA)]);
    await d.tick();
    expect(d.send).toHaveBeenCalledTimes(2);
  });

  it("emails no module notice without email words", async () => {
    const d = duty();
    d.state.notices = {
      notices: [notice("fiscal.records_unsent"), notice("printer.jobs_waiting")],
      unavailable: [],
    };
    await d.tick();
    await d.tick();
    expect(d.context).not.toHaveBeenCalled();
    expect(d.send).not.toHaveBeenCalled();
  });

  it("emails each manager once per open emailed alert, in their own language", async () => {
    const d = duty();
    d.state.incidents = [OLD_BACKUPS, MORE_OLD_BACKUPS];
    await d.tick();
    await d.tick();
    expect(d.sent()).toEqual([
      clockEmail(OLD_BACKUPS, ANNA),
      clockEmail(OLD_BACKUPS, BEN),
      clockEmail(MORE_OLD_BACKUPS, ANNA),
      clockEmail(MORE_OLD_BACKUPS, BEN),
    ]);
    expect(d.sent()[1]!.text).toContain("2 oldest backups");
    expect(d.sent()[3]!.text).toContain("3 oldest backups");
    expect(d.events("box_email.sent")).toContainEqual([
      "info",
      "box_email.sent",
      { code: "backup.archives_deleted" },
    ]);
  });

  it("emails each alert of one code on its own, once", async () => {
    const d = duty();
    d.state.recipients = [BEN];
    const second = {
      ...MORE_OLD_BACKUPS,
      id: "i-more-old-backups-2",
      params: { ...MORE_OLD_BACKUPS.params, count: 4 },
    };
    d.state.incidents = [MORE_OLD_BACKUPS];
    await d.tick();
    d.state.incidents = [MORE_OLD_BACKUPS, second];
    await d.tick();
    await d.tick();
    expect(d.sent()).toEqual([clockEmail(MORE_OLD_BACKUPS, BEN), clockEmail(second, BEN)]);
  });

  it("emails nothing for an alert handled before it was read, nor retries one handled after a failed send", async () => {
    const d = duty();
    d.state.recipients = [BEN];
    d.send.mockImplementationOnce(async () => "rejected");
    d.state.incidents = [OLD_BACKUPS];
    await d.tick();
    d.state.incidents = [];
    await d.tick();
    await d.tick();
    expect(d.sent()).toEqual([clockEmail(OLD_BACKUPS, BEN)]);
    expect(d.context).toHaveBeenCalledTimes(1);
  });

  it("tries a failed alert email again while the alert stays open", async () => {
    const d = duty();
    d.state.recipients = [BEN];
    d.send.mockImplementationOnce(async () => "unknown");
    d.state.incidents = [MORE_OLD_BACKUPS];
    await d.tick();
    await d.tick();
    await d.tick();
    expect(d.sent()).toEqual([
      clockEmail(MORE_OLD_BACKUPS, BEN),
      clockEmail(MORE_OLD_BACKUPS, BEN),
    ]);
  });

  it("keeps an alert's episode while the alert read fails, and sends nothing more", async () => {
    const d = duty();
    d.state.recipients = [BEN];
    d.state.incidents = [OLD_BACKUPS];
    await d.tick();
    d.emailedIncidents.mockRejectedValueOnce(new Error("busy"));
    await d.tick();
    await d.tick();
    expect(d.sent()).toEqual([clockEmail(OLD_BACKUPS, BEN)]);
    expect(d.events("box_email.check_failed")).toHaveLength(1);
  });

  it("stop during the alert read sends nothing", async () => {
    const d = duty();
    const read = held<readonly EmailedIncident[]>();
    d.emailedIncidents.mockImplementationOnce(() => read.promise);
    d.armed[0]!.fn();
    await vi.waitFor(() => expect(d.emailedIncidents).toHaveBeenCalled());
    const stopping = d.handle.stop();
    read.release([OLD_BACKUPS]);
    await stopping;
    await turn();
    expect(d.context).not.toHaveBeenCalled();
    expect(await d.rows()).toEqual([]);
    await d.drain();
    expect(d.send).not.toHaveBeenCalled();
  });

  it("a node that is not the primary reads and sends nothing", async () => {
    const d = duty();
    d.state.primary = false;
    d.state.lowSince = at(1);
    await d.tick();
    await d.tick();
    expect(d.armed).toHaveLength(3);
    expect(d.context).not.toHaveBeenCalled();
    expect(d.moduleNotices).not.toHaveBeenCalled();
    expect(d.emailedIncidents).not.toHaveBeenCalled();
    expect(d.send).not.toHaveBeenCalled();
  });

  it("stop waits for a read in flight, and nothing is read or sent after it", async () => {
    const d = duty();
    const read = held<BoxEmailContext>();
    d.context.mockImplementationOnce(() => read.promise);
    d.state.lowSince = at(1);
    d.armed[0]!.fn();
    await vi.waitFor(() => expect(d.context).toHaveBeenCalled());
    const stopping = d.handle.stop();
    let settled = false;
    void stopping.then(() => (settled = true));
    await turn();
    await turn();
    expect(settled).toBe(false);
    read.release({ venue: VENUE, recipients: [ANNA, BEN], delivery: { mode: "smtp", smtp: SMTP } });
    await stopping;
    await turn();
    await turn();
    expect(await d.rows()).toEqual([]);
    await d.drain();
    expect(d.send).not.toHaveBeenCalled();
    expect(d.armed[0]!.cancelled).toBe(true);
    expect(d.armed).toHaveLength(1);
  });

  it("stopping the sender during a queued send sends to no one after it", async () => {
    const d = duty();
    const first = held<"sent">();
    d.send.mockImplementationOnce(() => first.promise);
    d.state.lowSince = at(1);
    await d.check();
    const draining = d.drain();
    await vi.waitFor(() => expect(d.send).toHaveBeenCalled());
    d.controller.abort();
    first.release("sent");
    await draining;
    expect(d.send).toHaveBeenCalledTimes(1);
    expect((await d.rows()).map((row) => row.status)).toEqual(["sent", "pending"]);
  });

  it("stop during a full-disk send sends to no one after it", async () => {
    const d = duty();
    const first = held<"sent">();
    d.send.mockImplementationOnce(() => first.promise);
    d.state.diskSince = at(1);
    d.armed[0]!.fn();
    await vi.waitFor(() => expect(d.send).toHaveBeenCalled());
    const stopping = d.handle.stop();
    first.release("sent");
    await stopping;
    await turn();
    await turn();
    expect(d.send).toHaveBeenCalledTimes(1);
    expect(d.armed).toHaveLength(1);
  });

  it("logs each kind of failed send once per recipient, however the failures alternate", async () => {
    const d = duty();
    const annaOutcomes = [
      "rejected",
      "rejected",
      "rejected",
      "unknown",
      "rejected",
      "unknown",
      "rejected",
    ] as const;
    let annaCalls = 0;
    d.send.mockImplementation(async ({ recipient }) =>
      recipient === ANNA.email ? (annaOutcomes[annaCalls++] ?? "sent") : "sent",
    );
    d.state.lowSince = at(1);
    for (let i = 0; i < annaOutcomes.length; i++) await d.tick({ advanceMs: 3_600_000 });
    const failure = (outcome: string) => [
      "warn",
      "box_email.send_failed",
      { code: "storage.space_low", outcome },
    ];
    expect(d.events("box_email.send_failed")).toEqual([failure("rejected"), failure("unknown")]);
    await d.tick({ advanceMs: 3_600_000 });
    expect(d.sent().filter((m) => m.recipient === ANNA.email)).toHaveLength(8);
    expect(d.events("box_email.sent")).toHaveLength(2);
    expect(d.events("box_email.send_failed")).toHaveLength(2);
  });
});

const DELETED: EmailedIncident = {
  id: "i-deleted",
  code: "backup.archives_deleted",
  params: { count: 3, date: "2026-10-28", lastDate: "2026-10-28", severalDays: false },
};

const REFUSED = {
  code: "backup.staging_space_low",
  at: "2026-10-28T03:00:00.000Z",
  since: "2026-10-28T03:00:00.000Z",
  sizes: { neededBytes: 6_300_000_000, availableBytes: 1_900_000_000 },
};

function refusedEmail(recipient: ManagerEmailRecipient, sizes = REFUSED.sizes) {
  return {
    recipient: recipient.email,
    ...boxEmailMessage("backup.run_stopped", recipient.language, VENUE, sizes),
  };
}

describe("runBoxEmailDuty for backups", () => {
  it("emails each manager once while old backups deleted stays open, in their own language", async () => {
    const d = duty();
    d.state.incidents = [DELETED];
    await d.tick();
    await d.tick();
    expect(d.sent()).toEqual([clockEmail(DELETED, ANNA), clockEmail(DELETED, BEN)]);
    expect(d.sent()[1]!.text).toBe(
      "Low disk space: the box deleted its 3 oldest backups (28 Oct 2026).",
    );
  });

  it("tries a failed deletion email again while the alert stays open, and not once it is handled", async () => {
    const d = duty();
    d.state.recipients = [BEN];
    d.send.mockImplementationOnce(async () => "unknown");
    d.send.mockImplementationOnce(async () => "unknown");
    d.state.incidents = [DELETED];
    await d.tick();
    await d.tick();
    d.state.incidents = [];
    await d.tick();
    expect(d.sent()).toEqual([clockEmail(DELETED, BEN), clockEmail(DELETED, BEN)]);
  });

  it("emails each manager once per refusal for lack of room, with its sizes", async () => {
    const d = duty();
    d.state.backupStopped = REFUSED;
    await d.tick();
    await d.tick();
    expect(d.sent()).toEqual([refusedEmail(ANNA), refusedEmail(BEN)]);
    expect(d.sent()[1]!.text).toBe(
      "Backup not made: it needs 6.3 GB free and the disk has 1.9 GB.",
    );
    expect(d.events("box_email.sent")).toContainEqual([
      "info",
      "box_email.sent",
      { code: "backup.run_stopped" },
    ]);
  });

  it("keeps the sizes of the first sighting while the refusal lasts", async () => {
    const d = duty();
    d.state.recipients = [BEN];
    d.send.mockImplementationOnce(async () => "unknown");
    d.state.backupStopped = REFUSED;
    await d.tick();
    d.state.backupStopped = {
      ...REFUSED,
      at: "2026-10-28T04:00:00.000Z",
      sizes: { neededBytes: 7_000_000_000, availableBytes: 1_000_000_000 },
    };
    await d.tick();
    expect(d.sent()).toEqual([refusedEmail(BEN), refusedEmail(BEN)]);
  });

  it("tries a failed refusal email at each check while the refusal lasts, and not once it clears", async () => {
    const d = duty();
    d.state.recipients = [BEN];
    d.send.mockImplementationOnce(async () => "unknown");
    d.send.mockImplementationOnce(async () => "rejected");
    d.state.backupStopped = REFUSED;
    await d.tick();
    await d.tick();
    d.state.backupStopped = undefined;
    await d.tick();
    await d.tick();
    expect(d.sent()).toEqual([refusedEmail(BEN), refusedEmail(BEN)]);
  });

  it("emails a refusal again after the backups ran and were refused once more", async () => {
    const d = duty();
    d.state.recipients = [BEN];
    d.state.backupStopped = REFUSED;
    await d.tick();
    d.state.backupStopped = undefined;
    await d.tick();
    d.state.backupStopped = { ...REFUSED, since: "2026-10-28T04:00:00.000Z" };
    await d.tick();
    expect(d.sent()).toEqual([refusedEmail(BEN), refusedEmail(BEN)]);
  });

  it("emails a refusal again when a backup succeeded and was refused again between two checks", async () => {
    const d = duty();
    d.state.recipients = [BEN];
    d.state.backupStopped = REFUSED;
    await d.tick();
    const later = {
      code: "backup.staging_space_low",
      at: "2026-10-28T03:00:40.000Z",
      since: "2026-10-28T03:00:40.000Z",
      sizes: { neededBytes: 2_000_000_000, availableBytes: 200_000_000 },
    };
    d.state.backupStopped = later;
    await d.tick();
    expect(d.sent()).toEqual([refusedEmail(BEN), refusedEmail(BEN, later.sizes)]);
    expect(d.sent()[1]!.text).toBe("Backup not made: it needs 2 GB free and the disk has 200 MB.");
  });

  it("emails a string of refusals with no success between them once", async () => {
    const d = duty();
    d.state.recipients = [BEN];
    d.state.backupStopped = REFUSED;
    await d.tick();
    d.state.backupStopped = {
      ...REFUSED,
      at: "2026-10-28T04:00:00.000Z",
      sizes: { neededBytes: 2_000_000_000, availableBytes: 200_000_000 },
    };
    await d.tick();
    await d.tick();
    expect(d.sent()).toEqual([refusedEmail(BEN)]);
  });

  it("retries queuing a new backup episode after its write is refused", async () => {
    const d = duty();
    d.state.recipients = [BEN];
    d.state.backupStopped = REFUSED;
    await d.tick();
    d.state.backupStopped = { ...REFUSED, since: "2026-10-28T05:00:00.000Z" };
    const lock = vi
      .spyOn(suite.db, "withWriteLock")
      .mockRejectedValueOnce(new Error("write refused"));
    await d.check();
    lock.mockRestore();
    expect(d.events("box_email.check_failed")).toHaveLength(1);
    await d.tick();
    expect(d.sent()).toEqual([refusedEmail(BEN), refusedEmail(BEN)]);
  });

  it("does not email a backup run that stopped on anything else", async () => {
    const d = duty();
    d.state.backupStopped = {
      code: "backup.recovery_key_missing",
      at: REFUSED.at,
      since: REFUSED.at,
    };
    await d.tick();
    await d.tick();
    expect(d.send).not.toHaveBeenCalled();
    expect(d.context).not.toHaveBeenCalled();
  });
});

const ROLLBACK = {
  attemptId: "first-offer",
  status: "rolled-back",
  fromVersion: "1.2.0",
  toVersion: "1.3.0",
  finishedAt: at(0).toISOString(),
} satisfies LastOfferedUpgrade;

describe("offered rollback email queue", () => {
  it("queues each manager once per attempt and keeps earlier mail when the host result changes", async () => {
    const a = duty();
    a.state.lastOfferedUpgrade = ROLLBACK;
    await a.check();
    const first = await a.rows();
    expect(
      first.map(({ personId, params, notAfter, status }) => [
        personId,
        params.code,
        notAfter,
        status,
      ]),
    ).toEqual([
      [ANNA.personId, "upgrade.rolled_back", "2026-10-24T12:00:00.000Z", "pending"],
      [BEN.personId, "upgrade.rolled_back", "2026-10-24T12:00:00.000Z", "pending"],
    ]);

    a.state.lastOfferedUpgrade = null;
    await a.check();
    expect(await a.rows()).toEqual(first);
    await a.handle.stop();

    const b = duty({ startedAt: at(2) });
    b.state.lastOfferedUpgrade = ROLLBACK;
    await b.check();
    expect(await b.rows()).toEqual(first);
    b.state.lastOfferedUpgrade = {
      ...ROLLBACK,
      attemptId: "second-offer",
      finishedAt: at(3).toISOString(),
    };
    await b.check();
    await b.check();
    const rows = await b.rows();
    expect(rows.filter((row) => row.notAfter === "2026-10-24T12:00:00.000Z")).toEqual(first);
    expect(
      rows
        .filter((row) => row.notAfter === "2026-10-24T12:03:00.000Z")
        .map(({ personId, status }) => [personId, status]),
    ).toEqual([
      [ANNA.personId, "pending"],
      [BEN.personId, "pending"],
    ]);
    expect(rows).toHaveLength(4);
  });

  it.each([
    [
      "a successful upgrade",
      { ...ROLLBACK, status: "upgraded" } satisfies LastOfferedUpgrade,
      at(0),
    ],
    ["a rollback at its deadline", ROLLBACK, at(24 * 60 - 1)],
  ])("does not queue mail for %s", async (_label, result, startedAt) => {
    const d = duty({ startedAt });
    d.state.lastOfferedUpgrade = result;
    await d.check();
    await d.check();
    expect(await d.rows()).toEqual([]);
    expect(d.context).not.toHaveBeenCalled();
  });

  it("still queues a disk warning if a rollback reaches its deadline before the write", async () => {
    const d = duty({ startedAt: at(24 * 60 - 2) });
    d.state.lastOfferedUpgrade = ROLLBACK;
    d.state.lowSince = at(1);
    d.context.mockImplementationOnce(async () => {
      d.advance(60_000);
      return { venue: VENUE, recipients: [ANNA, BEN], delivery: d.state.delivery };
    });
    await d.check();
    expect((await d.rows()).map((row) => row.params.code)).toEqual([
      "storage.space_low",
      "storage.space_low",
    ]);
  });
});

describe("box email queue episodes", () => {
  it("queues one row per manager per episode, kept a day, and none again at the next check", async () => {
    const d = duty();
    d.state.lowSince = at(1);
    await d.check();
    const rows = await d.rows();
    expect(
      rows.map((row) => [
        row.personId,
        row.params.code,
        Date.parse(row.notAfter) - Date.parse(row.queuedAt),
      ]),
    ).toEqual([
      [ANNA.personId, "storage.space_low", 86400000],
      [BEN.personId, "storage.space_low", 86400000],
    ]);
    const lock = vi.spyOn(suite.db, "withWriteLock");
    await d.check();
    expect(lock).not.toHaveBeenCalled();
    lock.mockRestore();
    expect(await d.rows()).toEqual(rows);
  });
  it("cancels an ended episode's unsent rows", async () => {
    const d = duty();
    d.state.lowSince = at(1);
    d.send.mockResolvedValue("rejected");
    await d.tick();
    d.state.lowSince = null;
    await d.tick();
    expect((await d.rows()).map((row) => row.status)).toEqual(["cancelled", "cancelled"]);
    expect(d.send).toHaveBeenCalledTimes(2);
  });
  it("retries cancelling an ended episode after its write is refused", async () => {
    const d = duty();
    d.state.lowSince = at(1);
    await d.check();
    d.state.lowSince = null;
    const lock = vi
      .spyOn(suite.db, "withWriteLock")
      .mockRejectedValueOnce(new Error("write refused"));
    await d.check();
    lock.mockRestore();
    expect(d.events("box_email.check_failed")).toHaveLength(1);
    await d.tick();
    expect((await d.rows()).map((row) => row.status)).toEqual(["cancelled", "cancelled"]);
    expect(d.send).not.toHaveBeenCalled();
  });

  it("an alert's email queued before a restart is sent after it, once", async () => {
    const a = duty();
    a.state.incidents = [OLD_BACKUPS];
    await a.check();
    await a.handle.stop();
    const before = await a.rows();
    const b = duty({ startedAt: at(2) });
    b.state.incidents = [OLD_BACKUPS];
    await b.drain();
    await b.tick();
    await b.tick();
    expect((await b.rows()).map((row) => row.id)).toEqual(before.map((row) => row.id));
    expect(b.sent()).toEqual([clockEmail(OLD_BACKUPS, ANNA), clockEmail(OLD_BACKUPS, BEN)]);
  });
  it("a restart cancels a disk episode's leftover unsent rows and queues them again", async () => {
    const a = duty();
    a.state.lowSince = at(1);
    await a.check();
    await a.handle.stop();
    const b = duty({ startedAt: at(2) });
    b.state.lowSince = at(1);
    await b.drain();
    await b.tick();
    expect((await b.rows()).map((row) => row.status)).toEqual([
      "cancelled",
      "cancelled",
      "sent",
      "sent",
    ]);
    expect(b.sent()).toEqual([
      expected("storage.space_low", ANNA),
      expected("storage.space_low", BEN),
    ]);
  });
  it("does not send a previous process's low-space mail after space recovered during restart", async () => {
    const a = duty();
    a.state.lowSince = at(1);
    await a.check();
    await a.handle.stop();
    const b = duty({ startedAt: at(2) });
    await b.drain();
    await b.check();
    expect((await b.rows()).map((row) => row.status)).toEqual(["cancelled", "cancelled"]);
    expect(b.send).not.toHaveBeenCalled();
  });

  it("queues nothing while the disk is full and writes nothing", async () => {
    const d = duty();
    d.state.diskSince = at(1);
    d.state.incidents = [OLD_BACKUPS];
    // Store the alert before observing the duty's write turns.
    await suite.db.insert(incidents).values({
      ...OLD_BACKUPS,
      source: "dashboard",
      severity: "warning",
      detectedAt: at(0).toISOString(),
    });
    const lock = vi.spyOn(suite.db, "withWriteLock");
    d.armed[0]!.fn();
    await vi.waitFor(() => expect(d.armed).toHaveLength(2));
    expect(lock).not.toHaveBeenCalled();
    lock.mockRestore();
    expect(await d.rows()).toEqual([]);
    expect(d.sent()).toEqual([
      expected("storage.disk_full", ANNA),
      expected("storage.disk_full", BEN),
    ]);
    expect(d.moduleNotices).not.toHaveBeenCalled();
    expect(d.emailedIncidents).not.toHaveBeenCalled();
  });
  it("does not send a box email again that may have been delivered", async () => {
    const d = duty();
    d.state.lowSince = at(1);
    d.state.recipients = [ANNA];
    d.send.mockResolvedValue("uncertain");
    await d.tick();
    await d.tick();
    expect((await d.rows())[0]!.status).toBe("unknown");
    expect(d.send).toHaveBeenCalledTimes(1);
  });
  it("retries an email that never reached the mail server on the waits 1, 1, 5 and 15 minutes", async () => {
    const d = duty();
    d.state.lowSince = at(1);
    d.state.recipients = [ANNA];
    d.send.mockResolvedValue("unknown");
    await d.tick();
    for (let minute = 1; minute <= 22; minute++) {
      await d.tick();
      expect(d.send).toHaveBeenCalledTimes(minute < 2 ? 2 : minute < 7 ? 3 : minute < 22 ? 4 : 5);
    }
  });
  it("sends a new low-space episode after the box clock steps behind this process's start", async () => {
    const d = duty();
    d.advance(-86400000);
    d.state.lowSince = at(1);
    await d.tick();
    expect(d.sent()).toEqual([
      expected("storage.space_low", ANNA),
      expected("storage.space_low", BEN),
    ]);
  });

  it("keeps a queued email from being sent after its day", async () => {
    const d = duty();
    d.state.lowSince = at(1);
    await d.check();
    d.advance(86400001);
    await d.drain();
    expect((await d.rows()).map((row) => row.status)).toEqual(["expired", "expired"]);
    expect(d.send).not.toHaveBeenCalled();
  });
});

it("sends a full-disk alert directly in the manager's regional language", async () => {
  const d = duty();
  d.state.recipients = [{ ...ANNA, regionalLocale: "ca-ES-valencia" }];
  d.state.diskSince = at(0);
  await d.check();
  expect(d.send.mock.calls[0]![0].html).toContain('<html lang="ca-ES-valencia">');
  expect(d.sent()).toEqual([
    { recipient: ANNA.email, ...boxEmailMessage("storage.disk_full", "ca-ES-valencia", VENUE) },
  ]);
});

it("stops a direct warning while its message is being prepared", async () => {
  const d = duty();
  const ready = held<Awaited<ReturnType<typeof notices.noticeEmail>>>();
  const compose = vi.spyOn(notices, "noticeEmail").mockReturnValueOnce(ready.promise);
  try {
    d.state.diskSince = at(1);
    d.armed[0]!.fn();
    await vi.waitFor(() => expect(compose).toHaveBeenCalled());
    const stopped = d.handle.stop();
    ready.release({ subject: "Warning", text: "Full", html: "Full" });
    await stopped;
    expect(d.send).not.toHaveBeenCalled();
  } finally {
    compose.mockRestore();
  }
});

it("queues one filing warning per manager until a successful check clears it", async () => {
  const d = duty();
  d.filingWarning.mockResolvedValueOnce(true);
  await d.tick();
  await d.tick();
  d.filingWarning.mockResolvedValue(true);
  await d.tick();
  expect(d.sent()).toEqual([]);
  await d.tick();
  expect(d.sent()).toHaveLength(2);
  d.filingWarning.mockRejectedValueOnce(new Error("unavailable"));
  await d.tick();
  await d.tick();
  expect(d.sent()).toHaveLength(2);
  d.filingWarning.mockResolvedValueOnce(false);
  await d.tick();
  expect(d.sent()).toHaveLength(2);
  await d.tick();
  expect(d.sent()).toHaveLength(2);
  await d.tick();
  expect(d.sent()).toHaveLength(4);
});

it("holds only what a start would tell again, and tells it later if it still stands", async () => {
  const d = duty();
  const codes = async () => (await d.rows()).map(({ params }) => params.code);
  d.state.recipients = [BEN];
  d.state.quiet = true;
  d.state.lowSince = at(0);
  d.filingWarning.mockResolvedValue(true);
  await d.check();
  await d.check();
  expect(await codes()).toEqual([]);
  // What stops sales, and an alert that is emailed only once, go at once.
  d.state.notices = { notices: [notice("clock.unusable")], unavailable: [] };
  d.state.incidents = [{ id: "replaced", code: "start.replaced", params: {} }];
  await d.check();
  expect((await codes()).sort()).toEqual(["clock.unusable", "start.replaced"]);
  d.state.diskSince = at(3);
  await d.check();
  expect(d.sent()).toEqual([expected("storage.disk_full", BEN)]);
  d.state.diskSince = null;
  d.state.lowSince = null;
  await d.check();
  d.state.quiet = false;
  await d.check();
  await d.check();
  expect((await codes()).slice(2)).toEqual(["fiscal.filing_warning"]);
  d.state.lowSince = at(6);
  await d.check();
  expect((await codes()).slice(3)).toEqual(["storage.space_low"]);
});

it("cancels a pending filing warning on recovery and skips Cloud-only delivery", async () => {
  const d = duty();
  d.filingWarning.mockResolvedValueOnce(true).mockResolvedValueOnce(true);
  await d.check();
  await d.check();
  expect(await d.rows()).toHaveLength(2);
  await d.tick();
  expect(d.sent()).toEqual([]);
  d.state.delivery = { mode: "unconfigured" };
  d.state.cloudRelayEnabled = true;
  d.state.paidCloudRelayEnabled = true;
  d.filingWarning.mockResolvedValueOnce(true).mockResolvedValueOnce(true);
  await d.check();
  await d.check();
  expect(await d.rows()).toHaveLength(2);
});

it("needs a minute of warning even after an early wake or a skipped check", async () => {
  const d = duty();
  d.filingWarning.mockResolvedValue(true);
  await d.tick();
  await d.tick({ advanceMs: 1000 });
  expect(d.sent()).toEqual([]);
  d.state.primary = false;
  await d.tick();
  d.state.primary = true;
  await d.tick();
  expect(d.sent()).toEqual([]);
  await d.tick();
  expect(d.sent()).toHaveLength(2);
});
