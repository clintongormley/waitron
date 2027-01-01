import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelMail,
  CORE_MIGRATIONS,
  enqueueMail,
  type MailRequest,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { ATTENDANCE_RETRY_MS } from "./attendance-email.js";
import { emailsWaitingAlertSource } from "./emails-waiting-alert.js";
import type { JobView } from "./job-runner.js";
import { runMailPass, type MailKindOwner, type MailSenderDeps } from "./mail-sender.js";
import type { SmtpSendOutcome } from "./smtp-send.js";

const HOUR = 3_600_000;
const START = Date.parse("2026-11-09T12:00:00.000Z");
const at = (minutes: number) => new Date(START + minutes * 60_000);
const LOGIN_REFUSED = {
  status: "rejected",
  reason: "email.test_login_refused",
  serverRefused: true,
} as const;
const CAUGHT_UP = { state: "waiting", lastTurnAt: at(0).toISOString(), nextDueAt: null } as JobView;

describe("emailsWaitingAlertSource", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  const personId = randomUUID();
  let now: Date;
  let clock: () => Date;
  let views: Record<string, JobView>;
  let source: ReturnType<typeof emailsWaitingAlertSource>;
  /** The delivery rules that have a way to send. */
  let routes: string[];
  let answer: (to: unknown) => SmtpSendOutcome | Promise<SmtpSendOutcome>;
  let attendance: MailKindOwner;

  beforeEach(async () => {
    now = at(0);
    views = { "mail.send": CAUGHT_UP };
    clock = () => now;
    source = emailsWaitingAlertSource(
      () => views,
      () => clock(),
    );
    routes = ["notice", "invoice"];
    answer = () => ({ status: "sent" });
    attendance = {
      kind: "attendance_question",
      deliveryRule: "notice",
      retryDelaysMs: Array<number>(672).fill(ATTENDANCE_RETRY_MS),
      longestWaitMs: ATTENDANCE_RETRY_MS,
      claim: async (_tx, mail) => ({ recipient: `${mail.dedupeKey}@example.test`, prepared: {} }),
      compose: async () => ({ subject: "Notice", text: "Message" }),
      settle: async () => {},
    };
    await seedPersons(suite.db, { id: personId, displayName: "Mail recipient" });
  });

  const queue = (key: string, patch: Partial<MailRequest> = {}) =>
    withTransaction(suite.db, (tx) =>
      enqueueMail(tx, {
        kind: "attendance_question",
        personId,
        dedupeKey: key,
        now,
        notAfter: new Date(now.getTime() + 7 * 24 * HOUR),
        ...patch,
      }),
    );
  /** The real sender works through everything due at this minute. */
  const sendAt = async (minutes: number) => {
    now = at(minutes);
    const deps: MailSenderDeps = {
      db: suite.db,
      owners: [
        attendance,
        { ...attendance, kind: "invoice", deliveryRule: "invoice" },
        { ...attendance, kind: "box_alert" },
        { ...attendance, kind: "booking_reminder" },
      ],
      now: () => now,
      isPrimary: () => true,
      signal: new AbortController().signal,
      resolveDelivery: async (_tx, rule) =>
        routes.includes(rule)
          ? { mode: "smtp", smtp: { url: "smtp://mail.test", from: "from@example.test" } }
          : { mode: "unconfigured" },
      send: async (_smtp, message) => answer(message.to),
      log: () => {},
    };
    while ((await runMailPass(deps)).processed);
  };
  const readAt = (minutes: number) => {
    now = at(minutes);
    return withTransaction(suite.db, (tx) => source.read({ tx, now }));
  };
  const since = (minutes: number) => [{ since: at(minutes).toISOString() }];

  it("starts after an hour and goes when the email leaves", async () => {
    routes = [];
    await queue("one");
    await sendAt(0);
    expect(await readAt(59)).toEqual([]);
    expect(await readAt(61)).toEqual([
      {
        key: "email.not_sending",
        code: "email.not_sending",
        params: {},
        severity: "warning",
        since: "2026-11-09T12:00:00.000Z",
        screen: "email",
      },
    ]);
    routes = ["notice"];
    await sendAt(61);
    expect(await readAt(61)).toEqual([]);
  });

  it.each(["removed", "past its last time"])("does not count an email %s", async (how) => {
    await queue("one", { notAfter: at(120) });
    expect(await readAt(61)).toHaveLength(1);
    if (how === "removed") await withTransaction(suite.db, (tx) => cancelMail(tx, "one", now));
    expect(await readAt(how === "removed" ? 61 : 121)).toEqual([]);
  });

  it("does not count an email the sender has given up on", async () => {
    answer = () => LOGIN_REFUSED;
    attendance = { ...attendance, retryDelaysMs: [] };
    await queue("one");
    await sendAt(0);
    expect(await readAt(61)).toEqual([]);
  });

  it("counts a retried box alert email from when it was queued", async () => {
    answer = () => LOGIN_REFUSED;
    await queue("one", { kind: "box_alert" });
    for (const minutes of [0, 15, 30, 45, 60]) await sendAt(minutes);
    expect(await readAt(59)).toEqual([]);
    expect(await readAt(61)).toMatchObject(since(0));
  });

  it("counts an email put off on purpose only from its planned time", async () => {
    await queue("later", { kind: "invoice", nextAttemptAt: at(300) });
    expect(await readAt(359)).toEqual([]);
    expect(await readAt(361)).toMatchObject(since(300));
  });

  it("still counts from the planned time once the email has been refused", async () => {
    await queue("later", { nextAttemptAt: at(300), notAfter: at(300 + 7 * 24 * 60) });
    const beingSent: unknown[] = [];
    answer = async () => {
      beingSent.push(await withTransaction(suite.db, (tx) => source.read({ tx, now })));
      return LOGIN_REFUSED;
    };
    await sendAt(300);
    expect(await readAt(301)).toEqual([]);
    for (const minutes of [315, 330, 345, 360]) await sendAt(minutes);
    expect(await readAt(360)).toEqual([]);
    expect(await readAt(361)).toMatchObject(since(300));
    await sendAt(375);
    expect(beingSent).toMatchObject([[], [], [], [], [], since(300)]);
  });

  it("counts a retried booking reminder from its retry, not from the booking", async () => {
    answer = () => LOGIN_REFUSED;
    await queue("reminder", { kind: "booking_reminder", nextAttemptAt: at(300) });
    await sendAt(300);
    expect(suite.db.query.outgoingMail.findFirst().sync()).toMatchObject({ attempts: 1 });
    expect(await readAt(301)).toEqual([]);
    routes = [];
    expect(await readAt(315 + 61)).toMatchObject(since(315));
  });

  it("keeps counting when an email with no way to go is then refused", async () => {
    await queue("one");
    answer = () => LOGIN_REFUSED;
    await sendAt(180);
    expect(await readAt(180)).toMatchObject(since(0));
  });

  it.each([
    ["mail.address_refused", {}],
    ["mail.compose_failed", { compose: () => Promise.reject(new Error("compose")) }],
    ["mail.claim_failed", { claim: () => Promise.reject(new Error("claim")) }],
  ] satisfies [string, Partial<MailKindOwner>][])(
    "says nothing while one email is retried after %s, unless it then has no way to go",
    async (failureCode, fault) => {
      answer = () => ({ ...LOGIN_REFUSED, reason: "email.test_refused", addressRefused: true });
      attendance = { ...attendance, ...fault };
      await queue("bad");
      for (const minutes of [0, 15, 30, 45, 60]) await sendAt(minutes);
      expect(suite.db.query.outgoingMail.findFirst().sync()).toMatchObject({
        status: "rejected",
        failureCode,
        finishedAt: null,
      });
      expect(await readAt(74)).toEqual([]);
      routes = [];
      expect(await readAt(136)).toHaveLength(1);
    },
  );

  it("counts an email with no way to go while other emails are sent", async () => {
    routes = ["notice"];
    await queue("blocked", { kind: "invoice" });
    await queue("good", { nextAttemptAt: at(61) });
    await sendAt(61);
    await withTransaction(suite.db, async (tx) => {
      const select = vi.spyOn(tx, "select");
      expect(await source.read({ tx, now })).toMatchObject(since(0));
      expect(select).toHaveBeenCalledTimes(1);
    });
  });

  it("excuses a retried email once another has gone, until its own retry is an hour late", async () => {
    answer = (to) => (to === "bad@example.test" ? LOGIN_REFUSED : { status: "sent" });
    await queue("bad", { kind: "invoice" });
    for (const minutes of [0, 15, 30, 45, 60]) await sendAt(minutes);
    expect(await readAt(61)).toHaveLength(1);
    await queue("good");
    await sendAt(62);
    expect(await readAt(62)).toEqual([]);
    routes = ["notice"];
    await sendAt(75);
    expect(await readAt(134)).toEqual([]);
    expect(await readAt(136)).toMatchObject(since(0));
  });

  it("does not excuse a retried email because another was given up on, and dates the oldest", async () => {
    answer = () => LOGIN_REFUSED;
    await queue("newer", { nextAttemptAt: at(15) });
    await queue("older");
    for (const minutes of [0, 15, 30, 45, 60, 75]) await sendAt(minutes);
    attendance = { ...attendance, retryDelaysMs: [] };
    await queue("given up", { kind: "invoice" });
    await sendAt(76);
    expect(suite.db.query.outgoingMail.findMany().sync()).toContainEqual(
      expect.objectContaining({ dedupeKey: "given up", finishedAt: at(76).toISOString() }),
    );
    expect(await readAt(77)).toMatchObject(since(0));
  });

  it("excuses a late email while it is being sent after another has gone", async () => {
    await queue("first");
    await queue("second");
    let whileSending: unknown;
    answer = async (to) => {
      if (to === "second@example.test")
        whileSending = await withTransaction(suite.db, (tx) => source.read({ tx, now }));
      return { status: "sent" };
    };
    await sendAt(120);
    expect(whileSending).toEqual([]);
  });

  it("waits until the sender has worked through its queue once since the start", async () => {
    await queue("one");
    const view = (patch: Partial<JobView>) => {
      views = { "mail.send": { ...CAUGHT_UP, ...patch } };
      return readAt(120);
    };
    expect(await view({ lastTurnAt: null })).toEqual([]);
    expect(await view({ state: "running" })).toEqual([]);
    expect(await view({ nextDueAt: at(120).toISOString() })).toEqual([]);
    // The sender may finish an email after the reader has taken its time.
    clock = () => at(121);
    expect(await view({ nextDueAt: at(121).toISOString() })).toEqual([]);
    clock = () => now;
    expect(await view({ nextDueAt: at(121).toISOString() })).toHaveLength(1);
    expect(await view({ state: "running" })).toHaveLength(1);
    expect(await view({ nextDueAt: at(119).toISOString() })).toHaveLength(1);
  });

  it.each(["missing", "not_applicable", "stopped"] as const)(
    "says nothing when the sending job is %s",
    async (state) => {
      await queue("one");
      expect(await readAt(61)).toHaveLength(1);
      views = state === "missing" ? {} : { "mail.send": { ...CAUGHT_UP, state } };
      expect(await readAt(61)).toEqual([]);
    },
  );

  it("shows while the sending job keeps failing", async () => {
    await queue("one");
    const throwing = { throwsSinceClean: 9, throwingSince: at(0).toISOString() };
    views = { "mail.send": { ...CAUGHT_UP, ...throwing } };
    expect(await readAt(61)).toHaveLength(1);
  });
});
