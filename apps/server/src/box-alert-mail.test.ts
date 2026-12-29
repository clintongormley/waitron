import { galicianBackups } from "./testing/i18n/report-mail-expected-words.js";
import { FILING_WARNING_WORDS } from "./i18n/box-emails.js";
import { setMailLogo } from "./testing/mail-logo.js";
import * as brand from "./mail-brand.js";
import { expected as mailText } from "./testing/i18n/account-mail-words.js";
import { REPLACED_PAGE_WORDS } from "./i18n/waiting-page.js";
import { paidMailReaders } from "./paid-mail-retry.js";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it, vi } from "vitest";
import {
  CORE_MIGRATIONS,
  enqueueMail,
  incidents,
  outgoingMail,
  persons,
  readMail,
  withTransaction,
  withFoldedPersonChanges,
} from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { boxAlertMail, type BoxAlertWords } from "./box-alert-mail.js";
import { boxEmailMessage, type BoxAlertCode } from "./box-alert-email.js";
import { runMailPass, type MailSenderDeps } from "./mail-sender.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const now = new Date("2026-11-09T12:00:00.000Z");
let personId: string;
let deps: MailSenderDeps;
const log = vi.fn();
beforeEach(async () => {
  log.mockClear();
  await seedVenue(suite.db, { name: "Corner Bistro" });
  const [person] = await seedPersons(suite.db, {
    displayName: "Private manager",
    role: "manager",
    email: "  manager@example.test ",
    locale: "es-ES",
  });
  personId = person!.id;
  await seedPersons(suite.db, {
    displayName: "Other manager",
    role: "admin",
    email: "other@example.test",
    locale: "en-GB",
  });
  deps = {
    db: suite.db,
    owners: [
      boxAlertMail({
        previousEpisodeMailIds: new Set(),
        venueLanguage: "en",
        managementOrigin: "https://waitron.local",
        log,
      }),
    ],
    now: () => now,
    isPrimary: () => true,
    signal: new AbortController().signal,
    log: () => {},
    resolveDelivery: async () => ({
      mode: "smtp",
      smtp: { url: "smtp://mail.test", from: "from@example.test" },
    }),
    send: vi.fn(async () => ({ status: "sent" as const })),
  };
});
async function queue(
  code: BoxAlertCode,
  options: { handled?: boolean; incident?: boolean; params?: Record<string, unknown> } = {},
) {
  let subjectId: string | null = null;
  if (options.incident !== false) {
    const [incident] = await suite.db
      .insert(incidents)
      .values({
        source: "dashboard",
        code,
        params: options.params ?? {},
        severity: "warning",
        detectedAt: now.toISOString(),
        acknowledgedAt: options.handled ? now.toISOString() : null,
      })
      .returning();
    subjectId = incident!.id;
  }
  await withTransaction(suite.db, (tx) =>
    enqueueMail(tx, {
      kind: "box_alert",
      dedupeKey: "notice",
      personId,
      subjectId,
      params: { code, wording: subjectId ? null : JSON.stringify(options.params ?? {}) },
      now,
      notAfter: new Date(now.getTime() + 86400000),
    }),
  );
  return subjectId;
}
const row = () => readMail(suite.db, "notice");

const clock = {
  before: "2026-10-25T00:59:00.000Z",
  after: "2026-10-25T01:50:00.000Z",
  beforeOffsetMinutes: 120,
  afterOffsetMinutes: 60,
  source: "staff",
};
it("shows the masked account on its own line in the bank warning", async () => {
  await setMailLogo(suite.db);
  await suite.db
    .update(persons)
    .set(withFoldedPersonChanges({ locale: "en-GB" }))
    .where(eq(persons.id, personId));
  await queue("venue.bank_account_changed", {
    incident: false,
    params: {
      changedAt: "2026-11-09T11:30:00.000Z",
      changedAtOffset: 60,
      previousAccount: null,
      newAccount: "ES••••1234",
    },
  });
  await runMailPass(deps);
  expect(deps.send).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({
      text: expect.stringContaining("Before: none\nNow: ES••••1234"),
      html: expect.stringMatching(
        /cid:logo@waitron.*<h3[^>]*>The bank account was changed<\/h3>.*<tr>.*>Before<.*<td[^>]*>none<.*<\/tr><tr>.*>Now<.*<td[^>]*>ES••••1234<.*If you do not recognise/s,
      ),
      attachments: [expect.objectContaining({ cid: "logo@waitron" })],
    }),
  );
});

const downloaded = {
  editorName: "Bea",
  downloadedAt: "2026-11-09T11:30:00.000Z",
  downloadedAtOffset: 60,
};
const accountRemoved = {
  changedAt: "2026-11-09T11:30:00.000Z",
  changedAtOffset: 60,
  previousAccount: null,
  newAccount: null,
};
const paidCases = [
  {
    code: "start.unplanned_stop",
    params: { lastRunningAt: "2026-11-09T11:55:00Z", lastRunningOffsetMinutes: 60 },
    facts: { lastRunningAt: "2026-11-09T11:55:00Z", lastRunningOffsetMinutes: 60 },
  },
  {
    code: "start.shutdown_paused",
    params: { errorCode: "backup.unavailable" },
    facts: { errorCode: "backup.unavailable" },
  },
  { code: "start.shutdown_upload_stalled", params: {}, facts: {} },
  { code: "start.selling_unconfirmed", params: {}, facts: {} },
  {
    code: "venue.bank_account_changed",
    params: {
      changedAt: "2026-11-09T11:30:00.000Z",
      changedAtOffset: 60,
      previousAccount: null,
      newAccount: "ES••••1234",
    },
    facts: {
      changedAt: "2026-11-09T11:30:00.000Z",
      changedAtOffset: 60,
      previousAccount: null,
      newAccount: "ES••••1234",
      editorName: null,
    },
  },
  {
    code: "venue.bank_account_changed",
    params: { ...accountRemoved, editorName: "\u202e\n" },
    facts: { ...accountRemoved, editorName: null },
  },
] as const;
const overdue = {
  failing: [
    { place: "off_box", lastGood: "2026-12-21", refused: true },
    { place: "folder", failingSince: "2026-12-22" },
  ],
  others: [
    { place: "cloud", lastGood: "2026-12-23" },
    { place: "stream", upToDate: true },
  ],
};
const resumed = {
  working: [{ place: "off_box", day: "2026-12-25" }],
  failing: [{ place: "folder" }],
};
const backupsUrl = "https://waitron.local/backup";
const cloudCases = [
  { code: "backup.downloaded", params: downloaded, facts: downloaded },
  {
    code: "backup.downloaded",
    params: { ...downloaded, editorName: "\u202eBea\r\n\tdel \u2028 R\u00edo\u2069\u0085" },
    facts: { ...downloaded, editorName: "Bea del R\u00edo" },
  },
  {
    code: "backup.downloaded",
    params: { ...downloaded, editorName: "\u202e\n\u200d" },
    facts: { ...downloaded, editorName: "?" },
  },
  { code: "storage.space_low", params: {}, facts: {} },
  {
    code: "backup.archives_deleted",
    params: { count: 2, date: "2026-11-01", lastDate: "2026-11-07", severalDays: true },
    facts: { count: 2, date: "2026-11-01", lastDate: "2026-11-07" },
  },
  {
    code: "backup.run_stopped",
    params: { neededBytes: 1024, availableBytes: 512 },
    facts: { neededBytes: 1024, availableBytes: 512 },
  },
  { code: "backup.overdue", params: overdue, facts: { ...overdue, backupsUrl } },
  { code: "backup.resumed", params: resumed, facts: { ...resumed, backupsUrl } },
  {
    code: "upgrade.rolled_back",
    params: { fromVersion: "1.2.0-rc.1", toVersion: "1.1.0" },
    facts: { fromVersion: "1.2.0-rc.1", toVersion: "1.1.0" },
  },
  {
    code: "clock.corrected",
    params: {
      ...clock,
      stepMs: -90_000.8,
      person: ` Anna `,
      device: "T".repeat(81),
      unverified: false,
    },
    facts: { ...clock, stepMs: -90_001, person: "Anna", device: "T".repeat(80), unverified: false },
  },
  {
    code: "clock.corrected",
    params: { ...clock, stepMs: 90_000.4, person: "Anna", device: "Till", unverified: true },
    facts: { ...clock, stepMs: 90_000, unverified: true },
  },
  {
    code: "clock.corrected",
    params: { ...clock, stepMs: 1, person: "Anna\nMar", device: "\u200f\t", unverified: false },
    facts: { ...clock, stepMs: 1, person: "Anna Mar", unverified: false },
  },
] as const;

it("keeps the manager's Galician on a Cloud backup alert", async () => {
  await suite.db
    .update(persons)
    .set(withFoldedPersonChanges({ locale: "gl-ES" }))
    .where(eq(persons.id, personId));
  await queue("backup.overdue", { incident: false, params: overdue });
  const [mail] = await suite.db.select().from(outgoingMail);
  const owner = boxAlertMail({
    previousEpisodeMailIds: new Set(),
    venueLanguage: "en",
    managementOrigin: "https://waitron.local",
    log,
  });
  const claim = await owner.claim(suite.db, mail!, now);
  if (!claim || !("prepared" in claim)) throw new Error("Missing backup alert");
  expect((await owner.compose(claim.prepared, mail!)).staffNotice?.locale).toBe("gl-ES");
});

it.each([...cloudCases, ...paidCases])(
  "sends only the Cloud facts for $code",
  async ({ code, params, facts }) => {
    const paid = paidCases.some((entry) => entry.code === code);
    const incident =
      code === "clock.corrected" || code === "backup.archives_deleted" || code.startsWith("start.");
    if (code === "backup.downloaded") await setBuiltInRoleForTest(suite.db, personId, "admin");
    await queue(code, { incident, params });
    const grant = {
      id: "grant",
      revision: 1,
      enabled: true,
      paid,
      expiresAt: "2026-11-11T00:00:00Z",
    };
    const sendCloudEmail = vi.fn(async () => ({ status: "sent" as const }));
    await runMailPass({
      ...deps,
      resolveDelivery: async () => ({ mode: "unconfigured" }),
      resolveAccountRelay: async () => grant,
      noticeRelayAllowed: async () => true,
      paidRelayAllowed: async () => paid,
      sendCloudEmail,
    });
    expect(sendCloudEmail).toHaveBeenCalledExactlyOnceWith(
      grant,
      expect.any(String),
      {
        class: "box_alert",
        recipient: "manager@example.test",
        displayName: "Corner Bistro",
        locale: "es-ES",
        timeZone: "Europe/Madrid",
        expiresAt: "2026-11-10T12:00:00.000Z",
        facts: { code, ...facts },
      },
      deps.signal,
    );
    expect(await row()).toMatchObject({ status: "sent", attempts: 1 });
  },
);

it("sends an open alert in the manager's own language without personal log fields", async () => {
  const params = { count: 2, date: "2026-10-27", lastDate: "2026-10-27", severalDays: false };
  await queue("backup.archives_deleted", { params });
  await runMailPass(deps);
  expect(deps.send).toHaveBeenCalledWith(expect.anything(), {
    to: "manager@example.test",
    html: expect.stringContaining("Corner Bistro</h2>"),
    ...boxEmailMessage("backup.archives_deleted", "es", "Corner Bistro", params),
  });
  expect(await row()).toMatchObject({ status: "sent" });
  expect(log.mock.calls).toEqual([["info", "box_email.sent", { code: "backup.archives_deleted" }]]);
});

it("withdraws Retry once the manager acknowledges the alert", async () => {
  const params = { count: 2, date: "2026-10-27", lastDate: "2026-10-27", severalDays: false };
  const id = await queue("backup.archives_deleted", { params });
  await runMailPass(deps);
  const source = (await row())!;
  const owner = deps.owners[0]!;
  const available = paidMailReaders([{ ...owner, readRetry: owner.claim }], deps.now).available();
  expect(await available(suite.db, source)).toBe(true);
  await suite.db.update(incidents).set({ params: {} }).where(eq(incidents.id, id!));
  expect(await available(suite.db, source)).toBe(false);

  await suite.db
    .update(incidents)
    .set({ params, acknowledgedAt: now.toISOString() })
    .where(eq(incidents.id, id!));
  expect(await available(suite.db, source)).toBe(false);
});

it.each(["handled", "gone"])("cancels an ordinary alert whose row is %s", async (state) => {
  const id = await queue("backup.archives_deleted", { handled: state === "handled" });
  if (state === "gone") await suite.db.delete(incidents).where(eq(incidents.id, id!));
  await runMailPass(deps);
  expect(await row()).toMatchObject({ status: "cancelled", attempts: 0 });
  expect(deps.send).not.toHaveBeenCalled();
});

it.each([
  { role: "staff" as const },
  { status: "suspended" as const },
  { email: "   " },
  { email: null },
])("cancels mail for an inadmissible recipient %o", async (patch) => {
  await queue("backup.archives_deleted");
  if (patch.role !== undefined) await setBuiltInRoleForTest(suite.db, personId, patch.role);
  else
    await suite.db
      .update(persons)
      .set(withFoldedPersonChanges(patch))
      .where(eq(persons.id, personId));
  await runMailPass(deps);
  expect(await row()).toMatchObject({ status: "cancelled", attempts: 0 });
  expect(deps.send).not.toHaveBeenCalled();
});

it.each([0, 1])("sends a handled clock change with %i prior attempts", async (attempts) => {
  await queue("clock.corrected", { handled: true });
  if (attempts)
    await suite.db
      .update(outgoingMail)
      .set({ status: "rejected", attempts })
      .where(eq(outgoingMail.dedupeKey, "notice"));
  await runMailPass(deps);
  expect(await row()).toMatchObject({ status: "sent", attempts: attempts + 1 });
  expect(deps.send).toHaveBeenCalledOnce();
});

it.each([
  { handled: true, serverRefused: true, status: "cancelled" },
  { handled: true, serverRefused: false, status: "rejected" },
  { handled: false, serverRefused: true, status: "rejected" },
])("settles a clock-change refusal %o", async ({ handled, serverRefused, status }) => {
  const id = await queue("clock.corrected");
  deps.send = async () => {
    if (handled)
      await withTransaction(suite.db, (tx) =>
        tx
          .update(incidents)
          .set({ acknowledgedAt: now.toISOString() })
          .where(eq(incidents.id, id!)),
      );
    return { status: "rejected", reason: "email.test_connection_refused", serverRefused };
  };
  await runMailPass(deps);
  expect(await row()).toMatchObject({ status, attempts: 1 });
});

it.each([
  ["storage.space_low", {}],
  ["backup.run_stopped", { neededBytes: 1024, availableBytes: 512 }],
  ["clock.corrected", { ...clock, stepMs: 3060000 }],
  ["clock.unusable", { clockAt: "2001-01-01T11:00:00.000Z", offsetMinutes: 60 }],
] as const)(
  "words %s from its queued params using the venue language fallback",
  async (code, params) => {
    await suite.db
      .update(persons)
      .set(withFoldedPersonChanges({ locale: null }))
      .where(eq(persons.id, personId));
    await queue(code, { incident: false, params });
    await runMailPass(deps);
    expect(deps.send).toHaveBeenCalledWith(expect.anything(), {
      to: "manager@example.test",
      html: expect.stringContaining(
        code === "clock.corrected"
          ? "25/10/2026 02:59 to 25/10/2026 02:50"
          : code === "clock.unusable"
            ? "28 October 2024"
            : "Corner Bistro",
      ),
      ...boxEmailMessage(code, "en", "Corner Bistro", params),
    });
  },
);

it("logs each failed outcome once per row, then its successful send", async () => {
  await queue("storage.space_low", { incident: false });
  deps.send = async () => ({
    status: "rejected",
    reason: "email.test_connection_refused",
    serverRefused: true,
  });
  let time = now;
  deps.now = () => time;
  await runMailPass(deps);
  time = new Date(now.getTime() + 60000);
  await runMailPass(deps);
  deps.send = async () => ({
    status: "rejected",
    reason: "email.test_connection_refused",
    serverRefused: false,
  });
  time = new Date(now.getTime() + 120000);
  await runMailPass(deps);
  deps.send = async () => ({ status: "sent" });
  time = new Date(now.getTime() + 420000);
  await runMailPass(deps);
  expect(log.mock.calls).toEqual([
    ["warn", "box_email.send_failed", { code: "storage.space_low", outcome: "rejected" }],
    ["warn", "box_email.send_failed", { code: "storage.space_low", outcome: "unknown" }],
    ["info", "box_email.sent", { code: "storage.space_low" }],
  ]);
  expect(await row()).toMatchObject({ status: "sent", attempts: 4 });
});

it("expires an old alert email without a sent or failed line", async () => {
  await queue("storage.space_low", { incident: false });
  deps.now = () => new Date(now.getTime() + 86400001);
  await runMailPass(deps);
  expect(await row()).toMatchObject({ status: "expired" });
  expect(log).not.toHaveBeenCalled();
});

it.each([
  ["backup.archives_deleted", { count: "2", date: "2026-11-01", lastDate: "2026-11-07" }],
  ["backup.run_stopped", { neededBytes: 1024, availableBytes: "512" }],
  ["upgrade.rolled_back", { fromVersion: "1.2.0", toVersion: 110 }],
] as const)(
  "sends no Cloud notice for %s when its recorded facts are malformed",
  async (code, params) => {
    await queue(code, { incident: code === "backup.archives_deleted", params });
    const sendCloudEmail = vi.fn(async () => ({ status: "sent" as const }));
    await runMailPass({
      ...deps,
      resolveDelivery: async () => ({ mode: "unconfigured" }),
      resolveAccountRelay: async () => ({
        id: "grant",
        revision: 1,
        enabled: true,
        expiresAt: "2026-11-11T00:00:00Z",
      }),
      noticeRelayAllowed: async () => true,
      sendCloudEmail,
    });
    expect(sendCloudEmail).not.toHaveBeenCalled();
    expect(await row()).toMatchObject({ status: "rejected", failureCode: "mail.compose_failed" });
  },
);

it("cancels an alert email left from an earlier alert episode", async () => {
  await queue("storage.space_low", { incident: false });
  const earlier = await row();
  await runMailPass({
    ...deps,
    owners: [
      boxAlertMail({
        previousEpisodeMailIds: new Set([earlier!.id]),
        venueLanguage: "en",
        managementOrigin: "https://waitron.local",
        log,
      }),
    ],
  });
  expect(await row()).toMatchObject({ status: "cancelled", attempts: 0 });
  expect(deps.send).not.toHaveBeenCalled();
});

it.each([
  ["ca-ES", "ca-ES-valencia", "ca-ES"],
  ["ca-ES-valencia", "es", "ca-ES-valencia"],
  ["gl-ES", "es", "gl-ES"],
  [null, "ca-ES", "ca-ES"],
  ["fr-FR", "ca-ES-valencia", "ca-ES-valencia"],
  ["es-ES", "ca-ES", "es-ES"],
] as const)(
  "sends the replacement notice for %s at a %s venue",
  async (locale, venueLanguage, expected) => {
    await suite.db
      .update(persons)
      .set(withFoldedPersonChanges({ locale }))
      .where(eq(persons.id, personId));
    await queue("start.replaced", { incident: false });
    await runMailPass({
      ...deps,
      owners: [
        boxAlertMail({
          previousEpisodeMailIds: new Set(),
          venueLanguage,
          managementOrigin: "https://waitron.local",
          log,
        }),
      ],
    });
    const words = REPLACED_PAGE_WORDS[expected];
    expect(deps.send).toHaveBeenCalledWith(expect.anything(), {
      to: "manager@example.test",
      subject:
        expected === "es-ES"
          ? boxEmailMessage("start.replaced", "es", "Corner Bistro").subject
          : mailText.replaced[expected],
      text: words.body + " " + words.recovery,
      html: expect.stringContaining(words.recovery),
    });
  },
);

it.each([
  ["https://box.example.test", "https://box.example.test/backup"],
  ["https://box.example.test:8443", "https://box.example.test:8443/backup"],
  ["https://waitron.local", "https://waitron.local/backup"],
])("at %s links the backup emails to %s", async (managementOrigin, backupsUrl) => {
  const owner = boxAlertMail({
    previousEpisodeMailIds: new Set(),
    venueLanguage: "en",
    managementOrigin,
    log,
  });
  const sent = async (code: BoxAlertCode, params: Record<string, unknown>) => {
    await queue(code, { incident: false, params });
    const [mail] = await suite.db.select().from(outgoingMail);
    const claimed = await withTransaction(suite.db, (tx) => owner.claim(tx, mail!, now));
    const message = await owner.compose((claimed as { prepared: BoxAlertWords }).prepared, mail!);
    await suite.db.delete(outgoingMail);
    return message;
  };
  const link = `\n\nAbre Copias de seguridad: ${backupsUrl}`;
  for (const [code, params] of [
    ["backup.overdue", overdue],
    ["backup.resumed", resumed],
  ] as const) {
    const { text, html, staffNotice } = await sent(code, params);
    expect(html).toContain("</div><table");
    expect(html).toContain(">" + link.trim().split(":")[0] + "</a>");
    expect(html).toContain('href="' + backupsUrl + '"');
    expect(text).toBe(boxEmailMessage(code, "es", "Corner Bistro", params).text + link);
    expect(staffNotice).toMatchObject({ class: "box_alert" });
    expect((staffNotice as { facts: unknown }).facts).toEqual({ code, ...params, backupsUrl });
  }
  const refused = await sent("backup.run_stopped", { neededBytes: 1024, availableBytes: 512 });
  expect(refused.text).not.toContain("https:");
});

it.each(["readThemeLogo", "mailLogo"] as const)(
  "warns and sends without a logo when %s fails",
  async (step) => {
    await setMailLogo(suite.db);
    const failed = vi.spyOn(brand, step).mockRejectedValueOnce(new Error("broken"));
    try {
      await queue("storage.space_low", { incident: false, params: {} });
      await runMailPass(deps);
      expect(log).toHaveBeenCalledWith("warn", "box_email.logo_unavailable");
      expect(deps.send).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ html: expect.not.stringContaining("cid:") }),
      );
    } finally {
      failed.mockRestore();
    }
  },
);

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"] as const)(
  "delivers the filing warning to the manager in %s",
  async (locale) => {
    await suite.db
      .update(persons)
      .set(withFoldedPersonChanges({ locale }))
      .where(eq(persons.id, personId));
    await queue("fiscal.filing_warning", { incident: false });
    await runMailPass(deps);
    const language = locale === "en-GB" ? "en" : locale === "es-ES" ? "es" : locale;
    const words = boxEmailMessage("fiscal.filing_warning", language, "Corner Bistro");
    const message = vi.mocked(deps.send!).mock.calls[0]![1];
    if (language === "en") expect(message.text).toContain("Check Alerts in the dashboard.");
    expect(message.html).toContain(FILING_WARNING_WORDS[language].link);
    expect(message.text).toContain("https://waitron.local/alerts");
    expect(message.html).toContain('href="https://waitron.local/alerts"');
    expect(deps.send).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        to: "manager@example.test",
        subject: words.subject,
        text: expect.stringContaining(words.text),
        html: expect.stringContaining(words.text),
      }),
    );
  },
);

it.each([
  ["backup.overdue", overdue],
  ["backup.resumed", resumed],
] as const)("uses the manager's Galician for %s and its button", async (code, params) => {
  await suite.db
    .update(persons)
    .set(withFoldedPersonChanges({ locale: "gl-ES" }))
    .where(eq(persons.id, personId));
  await queue(code, { incident: false, params });
  await runMailPass(deps);
  const message = vi.mocked(deps.send!).mock.calls[0]![1];
  expect(message.html).toContain('lang="gl-ES"');
  expect(message.html).toContain(">" + galicianBackups.link + "</a>");
  expect(message.subject).toBe("Corner Bistro: " + galicianBackups[code]);
  expect(message.text).toContain(galicianBackups.place);
});

it("chooses the backup link at send time", async () => {
  let outside: string | undefined;
  const owner = boxAlertMail({
    previousEpisodeMailIds: new Set(),
    venueLanguage: "en",
    log,
    managementOrigin: "https://box.test",
    outsideHostname: () => outside,
    signInMail: async () => true,
  });
  await queue("backup.overdue", { incident: false, params: overdue });
  const [mail] = await suite.db.select().from(outgoingMail);
  await suite.db.update(persons).set({ passwordHash: "hash" }).where(eq(persons.id, personId));
  const message = async () => {
    const claim = await owner.claim(suite.db, mail!, now);
    if (!claim || !("prepared" in claim)) throw new Error("Missing alert");
    return owner.compose(claim.prepared, mail!);
  };
  outside = "staff.test";
  const sent = await message();
  expect(sent.text).toContain("https://staff.test/backup");
  expect(sent.staffNotice).toMatchObject({ facts: { backupsUrl: "https://staff.test/backup" } });
  outside = undefined;
  expect((await message()).text).toContain("https://box.test/backup");
});
