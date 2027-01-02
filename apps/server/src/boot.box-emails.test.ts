import * as returns from "./return-stop-alert.js";
import { refusedInvoices, type ReturnStops } from "./return-stop-alert.js";
import { signedMembershipDoc } from "./testing/membership-doc-fixture.js";
import { bookingMailKinds, writeNodeMembership } from "@waitron/db";
import * as cloudClient from "./cloud-client.js";
import * as liveApi from "./live-api.js";
import { runTestJob } from "./testing/run-job.js";
import { saveSmtpForTest } from "./testing/saved-smtp.js";
import { seedModuleSettings } from "../test/module-settings.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { queueAccountMail, startManagementSession } from "@waitron/identity";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { readVenue, saveCloudVenueId } from "@waitron/db";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { currentSif, FISCAL_SLOT } from "@waitron/fiscal-verifactu";
import { verifactuCertificates } from "@waitron/fiscal-verifactu/src/schema/index.js";
import { CLOUD_CONNECTION_FILE, SETUP_CLOCK_STEP_FILE } from "@waitron/store";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { eq, inArray, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  type Transaction,
  enqueueMail,
  incidents,
  outgoingMail,
  readSettings,
  saveSettings,
  stampDeployment,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { persons } from "@waitron/identity";
import { hasSavedSmtp, type EmailDelivery } from "./email-delivery.js";
type AccountMode = (
  tx: Transaction,
  purpose?: "sign_in",
) => Promise<EmailDelivery["mode"] | "cloud">;
import { mailSendJob, runMailPass } from "./mail-sender.js";
import { AppError } from "@waitron/shared";
import type { MailSenderDeps } from "./mail-sender.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { Alert } from "@waitron/module";
import { recordBackupOutcome, type BackupOutcomeHolder } from "./alert-sources.js";
import { BACKUP_WATCH } from "./backup-stopped-email.js";
import type { BackupSupervisor } from "./backup-supervisor.js";
import { createBackupRoomHooks } from "./backup-deletion-alert.js";
import type { StartedServer, StartServerSeams } from "./boot.js";
import { createErrorBoundary, MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { ALL_MODULES } from "./modules.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { queueDailyReportMail } from "./daily-report-mail.js";
import { DAILY_REPORT_MAIL_SETTINGS } from "./daily-report-mail-settings.js";
import { boxEmailMessage, type createBoxEmailDuty } from "./box-alert-email.js";
import type { DiskFullState } from "./disk-full-state.js";
import type { TextEmailSender } from "./text-email.js";
import { setupVenue } from "./testing/venue-fixtures.js";
import { freePorts } from "./testing/free-ports.js";
import { useTestProducer } from "./testing/test-producer.js";
import { readVenueLocale } from "./venue-locale.js";
import { loadKeyRing, venueCredentials } from "@waitron/credentials";
import { boxHostClient, type LastOfferedUpgrade } from "./box-host-client.js";
import { UPGRADE_ROLLBACK_EMAIL_WORDS } from "./i18n/box-emails.js";
import { synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";

useTestProducer();

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { startServer, httpPort } = ephemeralServerFixture();

const holder = vi.hoisted(() => ({
  pauseMail: false,
  deps: undefined as Parameters<typeof createBoxEmailDuty>[0] | undefined,
  armed: [] as (() => void)[],
  sent: [] as Parameters<TextEmailSender>[0][],
  outcomes: undefined as BackupOutcomeHolder | undefined,
  managementMode: undefined as AccountMode | undefined,
  profileMode: undefined as AccountMode | undefined,
  mail: undefined as MailSenderDeps | undefined,
  smtp: [] as Parameters<typeof import("./smtp-send.js").sendSmtpMessage>[0][],
  cloudPass: undefined as Promise<void> | undefined,
  certificateJobHold: undefined as Promise<void> | undefined,
  certificateJobIdle: undefined as Promise<void> | undefined,
}));

vi.mock("./management-api.js", async (load) => {
  const actual = await load<typeof import("./management-api.js")>();
  return {
    ...actual,
    mountManagementApi: (...args: Parameters<typeof actual.mountManagementApi>) => {
      holder.managementMode = args[1].accountMailMode;
      return actual.mountManagementApi(...args);
    },
  };
});
vi.mock("./me-api.js", async (load) => {
  const actual = await load<typeof import("./me-api.js")>();
  return {
    ...actual,
    mountMeApi: (...args: Parameters<typeof actual.mountMeApi>) => {
      holder.profileMode = args[1].accountMailMode;
      return actual.mountMeApi(...args);
    },
  };
});
vi.mock("./mail-sender.js", async (load) => {
  const actual = await load<typeof import("./mail-sender.js")>();
  return {
    ...actual,
    mailSendJob: (deps: Parameters<typeof actual.mailSendJob>[0]) => {
      const controller = new AbortController();
      holder.mail = { ...deps, signal: controller.signal };
      const job = actual.mailSendJob(deps);
      return {
        ...job,
        applies: () => !holder.pauseMail && job.applies(),
        onStop: async () => {
          controller.abort();
        },
      };
    },
  };
});
// Boot starts the Cloud connection job without awaiting it; its first pass sends its own requests.
vi.mock("./cloud-worker.js", async (load) => {
  const actual = await load<typeof import("./cloud-worker.js")>();
  return {
    ...actual,
    cloudConnectionJob: (options: Parameters<typeof actual.cloudConnectionJob>[0]) => {
      const job = actual.cloudConnectionJob(options);
      let settle!: () => void;
      holder.cloudPass = new Promise((resolve) => (settle = resolve));
      return {
        ...job,
        pass: async (context: Parameters<typeof job.pass>[0]) => {
          try {
            return await job.pass(context);
          } finally {
            settle();
          }
        },
      };
    },
  };
});
// A pass that queues a reminder is followed by another, which asks Cloud for the grant again.
vi.mock("./certificate-reminder-worker.js", async (load) => {
  const actual = await load<typeof import("./certificate-reminder-worker.js")>();
  return {
    ...actual,
    certificateReminderJob: (deps: Parameters<typeof actual.certificateReminderJob>[0]) => {
      const job = actual.certificateReminderJob(deps);
      let settle!: () => void;
      holder.certificateJobIdle = new Promise((resolve) => (settle = resolve));
      return {
        ...job,
        pass: async (context: Parameters<typeof job.pass>[0]) => {
          await Promise.race([holder.certificateJobHold, once(context.signal, "abort")]);
          const result = await job.pass(context);
          if (result.nextDueAt === null) settle();
          return result;
        },
      };
    },
  };
});
vi.mock("./smtp-send.js", async (load) => {
  const actual = await load<typeof import("./smtp-send.js")>();
  return {
    ...actual,
    sendSmtpMessage: async (
      smtp: Parameters<typeof actual.sendSmtpMessage>[0],
      message: Parameters<typeof actual.sendSmtpMessage>[1],
    ) => {
      holder.sent.push({
        smtp,
        recipient: String(message.to),
        subject: String(message.subject),
        text: String(message.text),
      });
      holder.smtp.push(smtp);
      return { status: "sent" as const };
    },
  };
});

vi.mock("./mailpit-client.js", async (load) => {
  const actual = await load<typeof import("./mailpit-client.js")>();
  return {
    ...actual,
    createMailpitClient: (baseUrl: string) =>
      actual.createMailpitClient(baseUrl, async (url) => {
        if (url !== "http://127.0.0.1:8025/api/v1/messages?limit=50")
          throw new Error(`Unexpected inbox request: ${url}`);
        return Response.json({ messages_count: 0, messages: [] });
      }),
  };
});

// The backup run's memory of its last stop, the one boot hands both the bell and the email duty.
vi.mock("./alert-sources.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./alert-sources.js")>();
  return {
    ...actual,
    backupAlertSource: (deps: Parameters<typeof actual.backupAlertSource>[0]) => {
      holder.outcomes = deps.outcomes;
      return actual.backupAlertSource(deps);
    },
  };
});

// Boot has no email seam; keep the real duty and every dep boot hands it, and replace only the
// timer, the sender and the delivery settings.
vi.mock("./box-alert-email.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./box-alert-email.js")>();
  return {
    ...actual,
    createBoxEmailDuty: (deps: Parameters<typeof actual.createBoxEmailDuty>[0]) => {
      holder.deps = deps;
      return actual.createBoxEmailDuty({
        ...deps,
        context: async () => ({
          ...(await deps.context()),
          delivery: {
            mode: "smtp",
            smtp: { url: "smtp://127.0.0.1:1", from: "box@example.test" },
          },
        }),
        send: async (message) => {
          holder.sent.push(message);
          return "sent";
        },
      });
    },
    boxAlertMailJob: (duty: ReturnType<typeof actual.createBoxEmailDuty>, interval: number) => {
      const job = actual.boxAlertMailJob(duty, interval);
      const controller = new AbortController();
      const arm = () =>
        holder.armed.push(() => {
          void job.pass({ now: new Date(), signal: controller.signal }).finally(arm);
        });
      arm();
      return {
        ...job,
        applies: () => false,
        onStop: async () => {
          controller.abort();
          await job.onStop?.();
        },
      };
    },
  };
});

const migrations = migrationOptionsFor(manifestSets(), null);
const liveReport = (taxId: string) =>
  JSON.stringify({ servicesVersion: 2, sameTaxId: { taxId, letters: "" } });
const suite = useVenueDb({ migrations });

async function tick(): Promise<void> {
  const n = holder.armed.length;
  holder.armed.at(-1)!();
  await vi.waitFor(() => expect(holder.armed.length).toBe(n + 1));
}

interface Booted {
  server?: StartedServer;
  scratch?: string;
}

/** Boots the server over the suite's venue in `booted`, so the caller's `finally` can stop it. */
async function bootServer(
  booted: Booted,
  venue: Awaited<ReturnType<typeof setupVenue>>,
  email?: { intent: "demo" | "prepare" | "live"; development: boolean },
  setupNote?: unknown[],
  seams: StartServerSeams = {},
  cloud?: {
    origin: string;
    stateDir: string;
    managementOrigin?: string;
    fiscalTestSubmissions?: true;
  },
): Promise<void> {
  const managementOrigin = cloud?.managementOrigin ?? "http://localhost:5191";
  const [port] = await freePorts(1);
  booted.scratch = cloud?.stateDir ?? (await mkdtemp(join(tmpdir(), "waitron-boot-box-emails-")));
  if (setupNote !== undefined)
    await writeFile(join(booted.scratch, SETUP_CLOCK_STEP_FILE), JSON.stringify(setupNote));
  const migrationsRoot = join(booted.scratch, "migrations");
  for (const [index, set] of manifestSets().entries()) {
    await cp(migrations[index]!.migrationsFolder, join(migrationsRoot, set.name), {
      recursive: true,
    });
  }
  await seedModuleSettings(suite.db, { "fiscal-none": false });
  const database = suite.db.all<{ file: string }>(sql`pragma database_list`)[0]!.file;
  const env = {
    ...(cloud ? { WAITRON_CLOUD_ORIGIN: cloud.origin } : {}),
    ...(cloud?.fiscalTestSubmissions ? { WAITRON_FISCAL_TEST_SUBMISSIONS: "enabled" } : {}),
    WAITRON_HTTP_LANDING_PORT: "0",
    WAITRON_HTTP_PORT: String(port),
    WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
    WAITRON_CREDENTIALS_KEY_VERSION: "1",
    WAITRON_STATE_DIR: booted.scratch,
    WAITRON_VENUE_DIR: dirname(database),
    WAITRON_NODE_ID: venue.cfg.nodeId,
    WAITRON_MIGRATIONS_DIR: migrationsRoot,
    WAITRON_ENV:
      email?.development === true
        ? "dev"
        : email?.intent === "live"
          ? "production"
          : "preproduction",
    WAITRON_MANAGEMENT_RP_ID: new URL(managementOrigin).hostname,
    WAITRON_MANAGEMENT_ORIGIN: managementOrigin,
    ...(email === undefined ? {} : { WAITRON_ONBOARDING_INTENT: email.intent }),
  };
  if (email?.intent === "live") await stampDeployment(suite.db, "production");
  booted.server = await startServer(env, env, seams);
  await vi.waitFor(async () => {
    expect((await fetch(`http://127.0.0.1:${httpPort()}/health`)).status).toBe(200);
  });
}

async function queueSecurityNotice(cloudVenueId?: string) {
  const [person] = await seedPersons(suite.db, {
    displayName: "Notice recipient",
    email: "notice@example.test",
  });
  await withTransaction(suite.db, async (tx) => {
    if (cloudVenueId !== undefined) await saveCloudVenueId(tx, cloudVenueId);
    const now = new Date();
    await enqueueMail(tx, {
      kind: "security_change",
      dedupeKey: "notice",
      personId: person!.id,
      params: { change: "password_changed" },
      now,
      notAfter: new Date(now.getTime() + 3600000),
    });
  });
}

async function shutDown(booted: Booted): Promise<void> {
  if (booted.server !== undefined) await booted.server.close();
  holder.deps = undefined;
  holder.outcomes = undefined;
  holder.managementMode = undefined;
  holder.profileMode = undefined;
  holder.mail = undefined;
  holder.cloudPass = undefined;
  holder.certificateJobHold = undefined;
  holder.certificateJobIdle = undefined;
  holder.pauseMail = false;
  holder.armed.length = 0;
  holder.sent.length = 0;
  holder.smtp.length = 0;
  if (booted.scratch !== undefined) await rm(booted.scratch, { recursive: true, force: true });
}

async function venueName(): Promise<string> {
  return (await readVenue(suite.db)).name;
}

describe("the running server's notice and email checks", () => {
  it("publishes captured mail to the running dashboard's email inbox", async () => {
    const venue = await setupVenue(suite.db);
    const booted: Booted = {};
    const live = vi.spyOn(liveApi, "mountLiveApi");
    let unsubscribe: (() => void) | undefined;
    try {
      const [person] = await seedPersons(suite.db, {
        displayName: "Capture recipient",
        email: "capture@example.test",
        locale: "en-GB",
      });
      await withTransaction(suite.db, (tx) =>
        queueAccountMail(tx, { personId: person!.id, purpose: "password_reset" }),
      );
      holder.pauseMail = true;
      await bootServer(booted, venue, { intent: "demo", development: true });
      const changes: unknown[] = [];
      unsubscribe = live.mock.calls[0]![1].bus.subscribe((event) => changes.push(event));
      await runMailPass(holder.mail!);
      expect(changes).toContainEqual({
        kind: "change",
        change: { resources: [{ type: "email_inbox" }] },
      });
    } finally {
      unsubscribe?.();
      live.mockRestore();
      await shutDown(booted);
    }
  });

  it.each(["on", "off", "never_enabled"] as const)(
    "wires paired account mail with relay %s while other notice delivery stays local",
    async (relay) => {
      const venue = await setupVenue(suite.db);
      const booted: Booted = {};
      let submitted: Record<string, unknown> | undefined;
      const f = await installationFixture(undefined, {
        emailConfiguration: true,
        managementOrigin: "http://localhost:5191",
        email: async (v, _saved, _req, res) => {
          submitted = JSON.parse(String(v[7]));
          res.end(
            JSON.stringify({
              version: 1,
              messageId: v[4],
              state: "accepted",
              statusRevision: 2,
              expiresAt: submitted!.expiresAt,
              reason: null,
            }),
          );
        },
      });
      try {
        const recipientId = randomUUID();
        await seedPersons(suite.db, {
          id: recipientId,
          displayName: "Relay recipient",
          email: "relay@example.test",
          locale: "en-GB",
        });
        await withTransaction(suite.db, (tx) => saveCloudVenueId(tx, f.venueId));
        f.patch({
          emailRelay: {
            version: 1,
            grant:
              relay === "never_enabled"
                ? null
                : {
                    id: randomUUID(),
                    revision: 1,
                    enabled: relay === "on",
                    expiresAt: new Date(Date.now() + 3600000).toISOString(),
                  },
          },
        });
        await withTransaction(suite.db, (tx) =>
          queueAccountMail(tx, { personId: recipientId, purpose: "password_reset" }),
        );
        holder.pauseMail = true;
        await bootServer(
          booted,
          venue,
          { intent: "demo", development: true },
          undefined,
          {},
          { origin: f.options.origin, stateDir: f.stateDir },
        );
        expect(holder.cloudPass).toBeInstanceOf(Promise);
        await holder.cloudPass;
        const requestsBeforeAdmission = f.requests.length;
        expect(await withTransaction(suite.db, holder.managementMode!)).toBe("local_capture");
        expect(await withTransaction(suite.db, holder.profileMode!)).toBe("local_capture");
        expect(f.requests).toHaveLength(requestsBeforeAdmission);
        await runMailPass(holder.mail!);
        const requestsAfterSend = f.requests.length;
        expect(await withTransaction(suite.db, holder.managementMode!)).toBe(
          relay === "on" ? "cloud" : "local_capture",
        );
        expect(await withTransaction(suite.db, holder.profileMode!)).toBe(
          relay === "on" ? "cloud" : "local_capture",
        );
        expect(f.requests).toHaveLength(requestsAfterSend);
        expect(
          f.requests.some(
            (v) =>
              v[2] === "configuration" &&
              v[7] === '{"servicesVersion":2,"managementOrigin":"http://localhost:5191"}',
          ),
        ).toBe(true);
        if (relay === "on") {
          expect(submitted).toMatchObject({ class: "password_reset", locale: "en-GB" });
          expect(holder.smtp).toEqual([]);
        } else {
          expect(submitted).toBeUndefined();
          expect(holder.smtp).toHaveLength(1);
        }
        expect(
          suite.db.get(sql`select status from outgoing_mail where kind='account_action'`),
        ).toMatchObject({ status: "sent" });
        expect(
          await withTransaction(holder.mail!.db, (tx) =>
            holder.mail!.resolveDelivery(tx, "notice"),
          ),
        ).toMatchObject({ mode: "local_capture" });
      } finally {
        await shutDown(booted);
        await f.close();
      }
    },
  );
  it.each([
    ["prepare", false, "venue@example.test", "smtp", 5],
    ["prepare", false, "one@example.test, two@example.test", "unconfigured", 5],
    ["prepare", false, "venue@example.test", "unconfigured", 7],
    ["demo", true, "venue@example.test", "smtp", 5],
    ["demo", false, "venue@example.test", "cloud", 5],
    ["prepare", false, "venue@example.test", "smtp", 5, "enabled"],
    ["prepare", false, "venue@example.test", "smtp", 5, "offline"],
  ] as const)(
    "routes paired %s account mail with development=%s and saved sender %s through %s (key %s, removal %s)",
    async (intent, development, from, mode, keyByte, removal?) => {
      const venue = await setupVenue(suite.db);
      const booted: Booted = {};
      let submitted: Record<string, unknown> | undefined;
      const f = await installationFixture(undefined, {
        emailConfiguration: true,
        managementOrigin: "http://localhost:5191",
        email: async (v, _saved, _req, res) => {
          submitted = JSON.parse(String(v[7]));
          res.end(
            JSON.stringify({
              version: 1,
              messageId: v[4],
              state: "accepted",
              statusRevision: 2,
              expiresAt: submitted!.expiresAt,
              reason: null,
            }),
          );
        },
      });
      const origin = vi.spyOn(cloudClient, "loadCloudOrigin").mockReturnValue(f.options.origin);
      try {
        const [person] = await seedPersons(suite.db, {
          displayName: "Reset recipient",
          email: "reset@example.test",
          locale: "en-GB",
        });
        await withTransaction(suite.db, async (tx) => {
          await saveCloudVenueId(tx, f.venueId);
          await queueAccountMail(tx, { personId: person!.id, purpose: "password_reset" });
        });
        const grant = {
          id: randomUUID(),
          revision: 1,
          enabled: true,
          expiresAt: new Date(Date.now() + 3600000).toISOString(),
        };
        f.patch({ emailRelay: { version: 1, grant: removal === "enabled" ? null : grant } });
        holder.pauseMail = true;
        await bootServer(
          booted,
          venue,
          { intent, development },
          undefined,
          {},
          {
            origin: f.options.origin,
            stateDir: f.stateDir,
          },
        );
        await holder.cloudPass;
        const beforeSave = await holder.mail!.resolveAccountRelay!(holder.mail!.signal);
        expect(beforeSave?.revision ?? null).toBe(removal === "enabled" ? null : 1);
        expect(await withTransaction(suite.db, holder.managementMode!)).toBe(
          removal === "enabled" ? "unconfigured" : "cloud",
        );
        const url = "smtp://smtp.example.test:2525";
        const ring = loadKeyRing({
          WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, keyByte).toString("base64"),
          WAITRON_CREDENTIALS_KEY_VERSION: "1",
        });
        await withTransaction(suite.db, (tx) => saveSmtpForTest(tx, ring, { url, from }));
        f.patch({ emailRelay: { version: 1, grant } });
        const requestsBeforeSend = f.requests.length;

        expect(await withTransaction(suite.db, holder.managementMode!)).toBe(mode);
        expect(await withTransaction(suite.db, holder.profileMode!)).toBe(mode);
        if (intent === "prepare" && from === "venue@example.test") {
          const inbox = await fetch(`http://127.0.0.1:${httpPort()}/management-api/email`, {
            headers: { cookie: venue.managerCookie },
          });
          expect(inbox.status).toBe(keyByte === 5 ? 200 : 400);
          expect(await inbox.json()).toEqual(
            keyByte === 5
              ? { mode: "smtp", count: 0, messages: [] }
              : {
                  error: { code: "credentials.decrypt_failed", params: { purpose: "email.smtp" } },
                },
          );
        }

        const mail = holder.mail!;
        await mailSendJob({ ...mail, maxSleepMs: 60_000 }).pass({
          now: mail.now(),
          signal: mail.signal,
        });

        if (mode === "cloud") {
          expect(submitted).toMatchObject({
            class: "password_reset",
            recipient: "reset@example.test",
          });
        } else {
          expect(f.requests.slice(requestsBeforeSend).map((request) => request[2])).toEqual([]);
        }
        expect(holder.smtp).toEqual(mode === "smtp" ? [expect.objectContaining({ url })] : []);
        expect(
          suite.db.get(sql`select status from outgoing_mail where kind='account_action'`),
        ).toMatchObject({ status: mode === "unconfigured" ? "pending" : "sent" });
        if (removal !== undefined) {
          if (removal === "offline") f.offline();
          const token = await withTransaction(suite.db, async (tx) => {
            const [admin] = await tx
              .select({ id: persons.id })
              .from(persons)
              .where(eq(persons.email, "owner@example.test"));
            const session = await startManagementSession(tx, {
              method: "password",
              personId: admin!.id,
            });
            await setFreshManagementSignIn(tx, session.token);
            return session.token;
          });
          const requestsBeforeRemoval = f.requests.length;
          let savedDuringRefresh: boolean | undefined;
          f.delay(async () => {
            savedDuringRefresh = await hasSavedSmtp(suite.db);
          });
          const boxOrigin = `http://127.0.0.1:${httpPort()}`;
          const response = await fetch(`${boxOrigin}/management-api/email/settings`, {
            method: "DELETE",
            headers: { origin: boxOrigin, cookie: `${MANAGEMENT_COOKIE}=${token}` },
          });
          expect(response.status).toBe(200);
          expect(await response.json()).toEqual({ removed: true });
          expect(await withTransaction(suite.db, holder.managementMode!)).toBe("cloud");
          expect(f.requests.slice(requestsBeforeRemoval).map((request) => request[2])).toEqual([
            "configuration",
          ]);
          expect(savedDuringRefresh).toBe(false);
        }
      } finally {
        await shutDown(booted);
        origin.mockRestore();
        await f.close();
      }
    },
  );
  it.each([
    ["security_change", false],
    ["box_alert", false],
    ["box_alert", true],
  ] as const)("routes a Prepare %s notice with saved SMTP=%s", async (kind, savedSmtp) => {
    const venue = await setupVenue(suite.db);
    const booted: Booted = {};
    let submitted: Record<string, unknown> | undefined;
    const f = await installationFixture(undefined, {
      emailConfiguration: true,
      managementOrigin: "http://localhost:5191",
      email: async (v, _saved, _req, res) => {
        submitted = JSON.parse(String(v[7]));
        res.end(
          JSON.stringify({
            version: 1,
            messageId: v[4],
            state: "accepted",
            statusRevision: 1,
            expiresAt: submitted!.expiresAt,
            reason: null,
          }),
        );
      },
    });
    const origin = vi.spyOn(cloudClient, "loadCloudOrigin").mockReturnValue(f.options.origin);
    try {
      f.patch({
        emailRelay: {
          version: 1,
          grant: {
            id: randomUUID(),
            revision: 1,
            enabled: true,
            expiresAt: new Date(Date.now() + 3600000).toISOString(),
          },
        },
      });
      if (kind === "security_change") {
        await queueSecurityNotice(f.venueId);
      } else {
        const [person] = await seedPersons(suite.db, {
          displayName: "Notice recipient",
          role: "manager",
          email: "notice@example.test",
        });
        await withTransaction(suite.db, async (tx) => {
          await saveCloudVenueId(tx, f.venueId);
          const now = new Date();
          const [incident] = await tx
            .insert(incidents)
            .values({
              source: "backup",
              code: "backup.archives_deleted",
              params: { count: 2, date: "2026-11-01", lastDate: "2026-11-02", severalDays: true },
              severity: "warning",
              detectedAt: now.toISOString(),
            })
            .returning({ id: incidents.id });
          await enqueueMail(tx, {
            kind,
            dedupeKey: "notice",
            personId: person!.id,
            subjectId: incident!.id,
            params: { code: "backup.archives_deleted" },
            now,
            notAfter: new Date(now.getTime() + 3600000),
          });
          if (savedSmtp)
            await saveSmtpForTest(
              tx,
              loadKeyRing({
                WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
                WAITRON_CREDENTIALS_KEY_VERSION: "1",
              }),
              { url: "smtp://smtp.example.test:2525", from: "venue@example.test" },
            );
        });
      }
      holder.pauseMail = true;
      await bootServer(
        booted,
        venue,
        { intent: "prepare", development: false },
        undefined,
        {},
        { origin: f.options.origin, stateDir: f.stateDir },
      );
      await holder.cloudPass;
      await runMailPass(holder.mail!);
      if (savedSmtp) {
        expect(submitted).toBeUndefined();
        expect(holder.smtp).toHaveLength(1);
      } else {
        expect(submitted).toMatchObject({
          version: 2,
          class: kind,
          recipient: "notice@example.test",
          ...(kind === "box_alert" && {
            facts: {
              code: "backup.archives_deleted",
              count: 2,
              date: "2026-11-01",
              lastDate: "2026-11-02",
            },
          }),
        });
        expect(holder.smtp).toEqual([]);
      }
    } finally {
      await shutDown(booted);
      origin.mockRestore();
      await f.close();
    }
  });

  it.each(["prepare", "live", "repair", "dev", "demo"] as const)(
    "uses the same paid routing check in %s mode and gives saved SMTP priority",
    async (mode) => {
      const venue = await setupVenue(suite.db);
      const booted: Booted = {};
      const f = await installationFixture(undefined, {
        sameTaxIdBodies: [liveReport(venue.taxId)],
        emailConfiguration: true,
        environment: mode === "live" ? "production" : "test",
      });
      const origin = vi.spyOn(cloudClient, "loadCloudOrigin").mockReturnValue(f.options.origin);
      const ring = loadKeyRing({
        WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
        WAITRON_CREDENTIALS_KEY_VERSION: "1",
      });
      try {
        f.patch({
          emailRelay: {
            version: 1,
            grant: {
              id: randomUUID(),
              revision: 1,
              enabled: true,
              paid: true,
              expiresAt: new Date(Date.now() + 3600000).toISOString(),
            },
          },
        });
        await f.client.emailRelay();
        await withTransaction(suite.db, (tx) => saveCloudVenueId(tx, f.venueId));
        if (mode === "repair")
          await suite.db.run(
            sql`update settings set doc = json_set(doc, '$.timeZone', 'Invalid/Zone') where module = 'business_day'`,
          );
        holder.pauseMail = true;
        await bootServer(
          booted,
          venue,
          {
            intent: mode === "demo" || mode === "live" ? mode : "prepare",
            development: mode === "dev",
          },
          undefined,
          {},
          { origin: f.options.origin, stateDir: f.stateDir },
        );
        const mail = holder.mail!;
        expect(await mail.paidRelayAllowed?.(mail.db)).toBe(
          mode === "prepare" || mode === "live" || mode === "repair",
        );
        if (mode !== "repair") {
          const inbox = await fetch(`http://127.0.0.1:${httpPort()}/management-api/email`, {
            headers: { cookie: venue.managerCookie },
          });
          expect(inbox.status).toBe(200);
          const inboxMode = mode === "prepare" || mode === "live" ? "cloud" : "local_capture";
          expect(await inbox.json()).toEqual({ mode: inboxMode, count: 0, messages: [] });
        }
        await withTransaction(suite.db, (tx) =>
          saveSmtpForTest(tx, ring, {
            url: "smtp://smtp.example.test:2525",
            from: "missing-address",
          }),
        );
        expect(await mail.paidRelayAllowed?.(mail.db)).toBe(false);
      } finally {
        await shutDown(booted);
        origin.mockRestore();
        await f.close();
      }
    },
  );

  it.each(["on", "own server", "off", "revoked"] as const)(
    "routes a live box's invitation and daily report with Cloud %s",
    async (cloud) => {
      const venue = await setupVenue(suite.db);
      const booted: Booted = {};
      const submitted: Record<string, unknown>[] = [];
      const managementOrigin = "https://waitron.local";
      const report = liveReport(venue.taxId);
      const f = await installationFixture(undefined, {
        environment: "production",
        sameTaxIdBodies: [report],
        emailConfiguration: true,
        managementOrigin,
        email: async (v, _saved, _req, res) => {
          const body = JSON.parse(String(v[7]));
          submitted.push(body);
          res.end(
            JSON.stringify({
              version: 1,
              messageId: v[4],
              state: "accepted",
              statusRevision: 1,
              expiresAt: body.expiresAt,
              reason: null,
            }),
          );
        },
      });
      const origin = vi.spyOn(cloudClient, "loadCloudOrigin").mockReturnValue(f.options.origin);
      try {
        const invited = randomUUID();
        await seedPersons(suite.db, {
          id: invited,
          displayName: "New colleague",
          email: "invited@example.test",
          status: "pending",
        });
        const [admin] = await suite.db
          .select({ id: persons.id })
          .from(persons)
          .where(eq(persons.email, "owner@example.test"));
        await withTransaction(suite.db, async (tx) => {
          await saveCloudVenueId(tx, f.venueId);
          await saveSettings(tx, DAILY_REPORT_MAIL_SETTINGS, {
            doc: { enabled: true, recipientIds: [admin!.id] },
            expectedRevision: 0,
            personId: null,
          });
          await queueAccountMail(tx, { personId: invited, purpose: "invitation" });
          await queueDailyReportMail(tx, "2026-12-26", new Date());
          if (cloud === "own server")
            await saveSmtpForTest(
              tx,
              loadKeyRing({
                WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
                WAITRON_CREDENTIALS_KEY_VERSION: "1",
              }),
              { url: "smtp://smtp.example.test:2525", from: "venue@example.test" },
            );
        });
        const grant = {
          id: randomUUID(),
          revision: 1,
          enabled: cloud !== "off",
          paid: true,
          expiresAt: "9999-12-31T23:59:59.999Z",
        };
        f.patch({ emailRelay: { version: 1, grant } });
        await f.client.refresh();
        if (cloud === "revoked") f.revoke();
        holder.pauseMail = true;
        const box = { origin: f.options.origin, stateDir: f.stateDir, managementOrigin };
        const refreshesBeforeStart = f.refreshes.length;
        // If the certificate job's own grant lookup learns first that Cloud revoked the box, the
        // refresh asks to renew the lease, is refused, and never states an address.
        let releaseCertificateJob!: () => void;
        holder.certificateJobHold = new Promise((resolve) => (releaseCertificateJob = resolve));
        await bootServer(booted, venue, { intent: "live", development: false }, undefined, {}, box);
        await holder.cloudPass;
        if (cloud === "on") expect(f.requests.map((v) => v[7])).toContain(report);
        expect(f.refreshes.slice(refreshesBeforeStart)).toEqual([
          '{"servicesVersion":2,"managementOrigin":"https://waitron.local"}',
        ]);
        releaseCertificateJob();
        await holder.certificateJobIdle;
        const asked = f.requests.length;
        for (let pass = 0; pass < 3; pass++) await runMailPass(holder.mail!);
        const rows = await suite.db
          .select({ kind: outgoingMail.kind, status: outgoingMail.status })
          .from(outgoingMail)
          .where(inArray(outgoingMail.kind, ["account_action", "daily_report"]))
          .orderBy(outgoingMail.kind);
        const sent = cloud === "on" || cloud === "own server" ? "sent" : "pending";
        expect(rows).toEqual([
          { kind: "account_action", status: sent },
          { kind: "daily_report", status: sent },
        ]);
        expect(submitted.map((body) => [body.class, body.recipient]).sort()).toEqual(
          cloud === "on"
            ? [
                ["daily_report", "owner@example.test"],
                ["invitation", "invited@example.test"],
              ]
            : [],
        );
        expect(holder.sent.map(({ recipient }) => recipient).sort()).toEqual(
          cloud === "own server" ? ["invited@example.test", "owner@example.test"] : [],
        );
        if (cloud === "own server") expect(f.requests).toHaveLength(asked);
      } finally {
        await shutDown(booted);
        origin.mockRestore();
        await f.close();
      }
    },
  );

  it.each([
    ["test", undefined, { fiscalTestSubmissions: true }],
    ["production", { intent: "live", development: false }, {}],
  ] as const)("sends a %s box's expiry reminder via Cloud", async (environment, email, filing) => {
    const venue = await setupVenue(suite.db);
    const { nodeId } = venue.cfg;
    const booted: Booted = {};
    const managementOrigin = "https://waitron.local";
    let submitted: Record<string, unknown> | undefined;
    const f = await installationFixture(undefined, {
      sameTaxIdBodies: [liveReport(venue.taxId)],
      emailConfiguration: true,
      environment,
      managementOrigin,
      email: async (v, _saved, _req, res) => {
        submitted = JSON.parse(String(v[7]));
        res.end(
          JSON.stringify({
            version: 1,
            messageId: v[4],
            state: "accepted",
            statusRevision: 1,
            expiresAt: submitted!.expiresAt,
            reason: null,
          }),
        );
      },
    });
    const origin = vi.spyOn(cloudClient, "loadCloudOrigin").mockReturnValue(f.options.origin);
    try {
      const now = new Date();
      await withTransaction(suite.db, async (tx) => {
        await saveCloudVenueId(tx, f.venueId);
        await tx.insert(verifactuCertificates).values({
          nodeId,
          source: "setup",
          kind: "representante",
          fingerprint: "reminder-fixture",
          installedAt: new Date("2026-01-01T00:00:00Z"),
          validFrom: new Date("2026-01-01T00:00:00Z"),
          validUntil: new Date("2026-07-01T00:00:00Z"),
        });
      });
      f.patch({
        emailRelay: {
          version: 1,
          grant: {
            id: randomUUID(),
            revision: 1,
            enabled: true,
            expiresAt: new Date(now.getTime() + 3600000).toISOString(),
          },
        },
      });
      expect(await f.client.emailRelay()).not.toBeNull();
      holder.pauseMail = true;
      await bootServer(
        booted,
        venue,
        email,
        undefined,
        {},
        {
          origin: f.options.origin,
          stateDir: f.stateDir,
          managementOrigin,
          ...filing,
        },
      );
      await holder.cloudPass;
      const queuedAt = await vi.waitFor(async () => {
        const [row] = await holder
          .mail!.db.select()
          .from(outgoingMail)
          .where(eq(outgoingMail.kind, "certificate_reminder"));
        expect(row).toMatchObject({ status: "pending" });
        return new Date(row!.queuedAt);
      });
      await holder.certificateJobIdle;
      const mail = { ...holder.mail!, now: () => queuedAt };
      const stateFile = join(f.stateDir, CLOUD_CONNECTION_FILE);
      const optedIn = await readFile(stateFile, "utf8");
      for (const state of [
        "{",
        JSON.stringify({ ...JSON.parse(optedIn), emailRelayEnabled: false }),
      ]) {
        await writeFile(stateFile, state);
        const inbox = await fetch(`http://127.0.0.1:${httpPort()}/management-api/email`, {
          headers: { cookie: venue.managerCookie },
        });
        expect(inbox.status).toBe(200);
        expect(await inbox.json()).toEqual({ mode: "unconfigured", count: 0, messages: [] });
        expect(await runMailPass(mail)).toMatchObject({ processed: false });
        expect(submitted).toBeUndefined();
      }
      await writeFile(stateFile, optedIn);
      await runMailPass(mail);
      expect(submitted).toMatchObject({
        class: "certificate_reminder",
        recipient: "owner@example.test",
        facts: { stage: "expired", date: "2026-07-01" },
      });
      expect(holder.smtp).toEqual([]);
    } finally {
      await shutDown(booted);
      origin.mockRestore();
      await f.close();
    }
  });

  it("says Cloud sends the emails only while the regular refresh says that this box's emails go through it", async () => {
    const venue = await setupVenue(suite.db);
    const booted: Booted = {};
    const f = await installationFixture(undefined, {
      emailConfiguration: true,
      managementOrigin: "http://localhost:5191",
    });
    const origin = vi.spyOn(cloudClient, "loadCloudOrigin").mockReturnValue(f.options.origin);
    const grant = {
      id: randomUUID(),
      revision: 1,
      enabled: true,
      paid: true,
      expiresAt: "9999-12-31T23:59:59.999Z",
    };
    const refresh = async (answer: object | null) => {
      f.patch({ emailRelay: { version: 1, grant: answer } });
      await f.client.refresh();
    };
    const page = async () => {
      const get = async (path: string) => {
        const url = `http://127.0.0.1:${httpPort()}/management-api/email${path}`;
        const reply = await fetch(url, { headers: { cookie: venue.managerCookie } });
        expect(reply.status).toBe(200);
        return reply.json();
      };
      const [inbox, settings] = [await get(""), await get("/settings")];
      return [inbox.mode, settings.mode, settings.paidCloudEmail];
    };
    const signInMode = () =>
      withTransaction(suite.db, (tx) => holder.managementMode!(tx, "sign_in"));
    const on = ["cloud", "unconfigured", true];
    const off = ["unconfigured", "unconfigured", false];
    try {
      await withTransaction(suite.db, (tx) => saveCloudVenueId(tx, f.venueId));
      f.patch({ emailRelay: { version: 1, grant: null } });
      holder.pauseMail = true;
      await bootServer(booted, venue, undefined, undefined, {}, { ...f.options });
      await holder.cloudPass;
      expect(await page()).toEqual(off);
      await refresh(grant);
      expect(await page()).toEqual(on);
      expect(await signInMode()).toBe("unconfigured");
      await refresh({ ...grant, signInCode: true });
      expect(await signInMode()).toBe("cloud");
      for (const answer of [{ ...grant, enabled: false }, null]) {
        await refresh(grant);
        // The first email sent through Cloud leaves its own mark in the saved connection.
        expect(await f.client.emailRelay()).not.toBeNull();
        expect(await page()).toEqual(on);
        await refresh(answer);
        expect(await page()).toEqual(off);
      }
      await refresh(grant);
      const ring = loadKeyRing({
        WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
        WAITRON_CREDENTIALS_KEY_VERSION: "1",
      });
      const smtp = { url: "smtp://mail.example.test:587", from: "venue@example.test" };
      await withTransaction(suite.db, (tx) => saveSmtpForTest(tx, ring, smtp));
      expect(await signInMode()).toBe("smtp");
      expect(await page()).toEqual(["smtp", "smtp", undefined]);
      await suite.db.delete(venueCredentials);
      expect(await page()).toEqual(on);
      f.revoke();
      await f.client.refresh().catch(() => undefined);
      expect(await page()).toEqual(off);
    } finally {
      await shutDown(booted);
      origin.mockRestore();
      await f.close();
    }
  });

  it("boot wires venue-space errors and retries failed notice checks through the bell", async () => {
    const venue = await setupVenue(suite.db);
    const booted: Booted = {};
    const source = ALL_MODULES.flatMap((module) => module.staffNotices ?? [])[0]!;
    let fail = true;
    const read = vi.spyOn(source, "read").mockImplementation(async () => {
      if (fail) throw new Error("notice check failed");
      return [];
    });
    try {
      await bootServer(booted, venue, undefined, undefined, {
        freeSpaceWatch: { statfs: async () => ({ bavail: 0, frsize: 4096 }) },
        observeApp(app) {
          const run = createErrorBoundary({}, "probe.failed");
          app.use("/api/space-probe", async (c, next) => {
            await next();
            c.res = await run(
              c,
              () => {},
              () => Promise.reject(Object.assign(new Error("full"), { code: "ENOSPC" })),
            );
          });
        },
      });
      const refused = await fetch(`http://127.0.0.1:${httpPort()}/api/space-probe`);
      expect(refused.status).toBe(507);
      expect(await refused.json()).toEqual({ error: { code: "storage.disk_full", params: {} } });
      const alerts = async () => {
        const response = await fetch(`http://127.0.0.1:${httpPort()}/management-api/alerts`, {
          headers: { cookie: venue.managerCookie },
        });
        expect(response.status).toBe(200);
        return ((await response.json()) as { alerts: Alert[] }).alerts.filter(
          (alert) => alert.code === "alert.source_unavailable" && alert.area === "box",
        );
      };
      expect(await alerts()).toHaveLength(1);
      fail = false;
      expect(await alerts()).toEqual([]);
    } finally {
      read.mockRestore();
      await shutDown(booted);
    }
  });

  it.each([
    ["demo", false, false, "local_capture"],
    ["demo", false, true, "local_capture"],
    ["demo", true, true, "smtp"],
    ["prepare", false, false, "unconfigured"],
    ["prepare", false, true, "smtp"],
    ["prepare", true, false, "local_capture"],
    ["prepare", true, true, "smtp"],
  ] as const)(
    "resolves box mail for %s development=%s configured=%s as %s",
    async (intent, development, configured, mode) => {
      const venue = await setupVenue(suite.db);
      const booted: Booted = {};
      if (configured) {
        await withTransaction(suite.db, (tx) =>
          saveSmtpForTest(
            tx,
            loadKeyRing({
              WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
              WAITRON_CREDENTIALS_KEY_VERSION: "1",
            }),
            { url: "smtp://smtp.example.test:2525", from: "venue@example.test" },
          ),
        );
      }
      try {
        await bootServer(booted, venue, { intent, development });
        expect((await holder.deps!.context()).delivery).toEqual(
          mode === "unconfigured"
            ? { mode }
            : {
                mode,
                smtp:
                  mode === "smtp"
                    ? {
                        url: "smtp://smtp.example.test:2525",
                        from: { name: await venueName(), address: "venue@example.test" },
                      }
                    : {
                        url: "smtp://127.0.0.1:1025",
                        from: "Waitron <no-reply@waitron.test>",
                      },
              },
        );
      } finally {
        await shutDown(booted);
      }
    },
  );

  it.each([false, true])(
    "Prepare account senders require SMTP during zone repair=%s",
    async (repair) => {
      const venue = await setupVenue(suite.db);
      if (repair)
        await suite.db.run(
          sql`update settings set doc = json_set(doc, '$.timeZone', ${"Invalid/Zone"}) where module = 'business_day'`,
        );
      const booted: Booted = {};
      try {
        await bootServer(booted, venue, { intent: "prepare", development: false });
        expect(holder.managementMode).toBeTypeOf("function");
        expect(holder.profileMode).toBeTypeOf("function");
        await expect(withTransaction(suite.db, holder.managementMode!)).resolves.toBe(
          "unconfigured",
        );
        await expect(withTransaction(suite.db, holder.profileMode!)).resolves.toBe("unconfigured");
        if (!repair) {
          const inbox = await fetch(`http://127.0.0.1:${httpPort()}/management-api/email`, {
            headers: { cookie: venue.managerCookie },
          });
          expect(inbox.status).toBe(200);
          expect(await inbox.json()).toEqual({ mode: "unconfigured", count: 0, messages: [] });
          expect(holder.mail!.owners).toContainEqual(
            expect.objectContaining({ kind: "attendance_question", deliveryRule: "notice" }),
          );
          expect(holder.mail!.owners).toContainEqual(
            expect.objectContaining({ kind: "shift_swap", deliveryRule: "notice" }),
          );
          expect(
            await withTransaction(suite.db, (tx) => holder.mail!.resolveDelivery(tx, "notice")),
          ).toEqual({ mode: "unconfigured" });
        }
      } finally {
        await shutDown(booted);
      }
    },
  );
  it.each([false, true])(
    "reports capture at both account boundaries in Demo (development %s)",
    async (development) => {
      const venue = await setupVenue(suite.db);
      const booted: Booted = {};
      try {
        await bootServer(booted, venue, { intent: "demo", development });
        await expect(withTransaction(suite.db, holder.managementMode!)).resolves.toBe(
          "local_capture",
        );
        await expect(withTransaction(suite.db, holder.profileMode!)).resolves.toBe("local_capture");
      } finally {
        await shutDown(booted);
      }
    },
  );

  it("Prepare sends through the saved relay at both account boundaries", async () => {
    const venue = await setupVenue(suite.db);
    await withTransaction(suite.db, (tx) =>
      saveSmtpForTest(
        tx,
        loadKeyRing({
          WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
          WAITRON_CREDENTIALS_KEY_VERSION: "1",
        }),
        { url: "smtp://smtp.example.test:2525", from: "venue@example.test" },
      ),
    );
    await queueSecurityNotice();
    holder.pauseMail = true;
    const booted: Booted = {};
    try {
      await bootServer(booted, venue, { intent: "prepare", development: false });
      expect(holder.mail!.owners).toContainEqual(
        expect.objectContaining({ kind: "collection_ready", deliveryRule: "invoice" }),
      );
      expect(holder.mail!.owners.map(({ kind }) => kind)).toEqual(
        expect.arrayContaining([...bookingMailKinds]),
      );
      expect(holder.mail!.owners).toContainEqual(
        expect.objectContaining({ kind: "security_change", deliveryRule: "notice" }),
      );
      expect(holder.mail!.owners).toContainEqual(
        expect.objectContaining({ kind: "email_changed", deliveryRule: "notice" }),
      );
      expect(holder.mail!.owners).toContainEqual(
        expect.objectContaining({ kind: "role_membership_changed", deliveryRule: "notice" }),
      );
      expect(holder.mail!.owners).toContainEqual(
        expect.objectContaining({ kind: "daily_report", deliveryRule: "venue_smtp" }),
      );
      expect(
        (await withTransaction(suite.db, (tx) => holder.mail!.resolveDelivery(tx, "venue_smtp")))
          .mode,
      ).toBe("smtp");
      await expect(withTransaction(suite.db, holder.managementMode!)).resolves.toBe("smtp");
      await expect(withTransaction(suite.db, holder.profileMode!)).resolves.toBe("smtp");
      expect(
        (await withTransaction(suite.db, (tx) => holder.mail!.resolveDelivery(tx, "notice"))).mode,
      ).toBe("smtp");
      await runMailPass(holder.mail!);
      expect(holder.sent).toContainEqual(
        expect.objectContaining({
          recipient: "notice@example.test",
          smtp: expect.objectContaining({ url: "smtp://smtp.example.test:2525" }),
        }),
      );
    } finally {
      await shutDown(booted);
    }
  });

  it.each([
    ["demo", false, false, "venue@example.test", "captured"],
    ["demo", false, true, "venue@example.test", "captured"],
    ["demo", false, false, "broken\r\nFrom", "captured"],
    ["demo", true, false, "venue@example.test", "sent"],
    ["live", false, false, "venue@example.test", "sent"],
  ] as const)(
    "%s development=%s repair=%s uses %s and reports %s for account mail",
    async (intent, development, repair, from, outcome) => {
      const venue = await setupVenue(suite.db);
      await withTransaction(suite.db, (tx) =>
        saveSmtpForTest(
          tx,
          loadKeyRing({
            WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
            WAITRON_CREDENTIALS_KEY_VERSION: "1",
          }),
          { url: "smtp://smtp.example.test:2525", from },
        ),
      );
      if (repair)
        await suite.db.run(
          sql`update settings set doc = json_set(doc, '$.timeZone', ${"Invalid/Zone"}) where module = 'business_day'`,
        );
      const booted: Booted = {};
      await seedPersons(
        suite.db,
        [1, 2].map((n) => ({
          displayName: `Queued mail ${n}`,
          email: `queued-${n}@example.test`,
        })),
      );
      try {
        await bootServer(booted, venue, { intent, development });
        for (const n of [1, 2]) {
          const response = await fetch(
            `http://127.0.0.1:${httpPort()}/management-api/password-reset`,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ email: `queued-${n}@example.test` }),
            },
          );
          expect(response.status).toBe(202);
          await response.body?.cancel();
        }
        await expect.poll(() => holder.smtp.length, { timeout: 10000 }).toBe(2);
        await expect(withTransaction(suite.db, holder.managementMode!)).resolves.toBe(
          outcome === "captured" ? "local_capture" : "smtp",
        );
        await expect(withTransaction(suite.db, holder.profileMode!)).resolves.toBe(
          outcome === "captured" ? "local_capture" : "smtp",
        );
        const delivery =
          outcome === "captured"
            ? {
                mode: "local_capture",
                smtp: { url: "smtp://127.0.0.1:1025", from: "Waitron <no-reply@waitron.test>" },
              }
            : {
                mode: "smtp",
                smtp: {
                  url: "smtp://smtp.example.test:2525",
                  from: { name: await venueName(), address: "venue@example.test" },
                },
              };
        expect(holder.smtp.slice(-2).map(({ url, from }) => ({ url, from }))).toEqual([
          delivery.smtp,
          delivery.smtp,
        ]);
        if (!repair) {
          expect(
            await withTransaction(suite.db, (tx) => holder.mail!.resolveDelivery(tx, "notice")),
          ).toEqual(delivery);
          expect((await holder.deps!.context()).delivery).toEqual(delivery);
          if (outcome === "captured") {
            const inbox = await fetch(`http://127.0.0.1:${httpPort()}/management-api/email`, {
              headers: { cookie: venue.managerCookie },
            });
            expect(inbox.status).toBe(200);
            expect(await inbox.json()).toEqual({ mode: "local_capture", count: 0, messages: [] });
          }
        }
      } finally {
        await shutDown(booted);
      }
    },
  );

  it("delivers a pending security notice while the venue time zone needs repair", async () => {
    const venue = await setupVenue(suite.db);
    const [person] = await seedPersons(suite.db, {
      displayName: "Security recipient",
      email: "security@example.test",
      locale: "en-GB",
    });
    const now = new Date();
    const queued = await withTransaction(suite.db, (tx) =>
      enqueueMail(tx, {
        kind: "security_change",
        dedupeKey: "repair-security",
        personId: person!.id,
        params: { change: "password_changed" },
        now,
        notAfter: new Date(now.getTime() + 86400000),
      }),
    );
    await suite.db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${"Invalid/Zone"}) where module = 'business_day'`,
    );
    const booted: Booted = {};
    try {
      await bootServer(booted, venue, { intent: "demo", development: false });
      await expect
        .poll(() => holder.sent.filter((mail) => mail.recipient === "security@example.test"), {
          timeout: 10000,
        })
        .toHaveLength(1);
      const notice = holder.sent.find((mail) => mail.recipient === "security@example.test")!;
      expect(notice).toMatchObject({
        subject: "Your account security changed",
        text: expect.stringContaining("Your password was changed."),
      });
      expect(
        (await suite.db.select().from(outgoingMail).where(eq(outgoingMail.id, queued.id)))[0],
      ).toMatchObject({ status: "sent", recipient: "security@example.test" });
    } finally {
      await shutDown(booted);
    }
  });

  it("boot emails the managers when the disk is full, once", async () => {
    const venue = await setupVenue(suite.db);
    const booted: Booted = {};
    try {
      const [admin] = await suite.db
        .select({ locale: persons.locale })
        .from(persons)
        .where(eq(persons.email, "owner@example.test"));
      const venueDoc = await readVenue(suite.db);
      const venueLocale = await readVenueLocale(suite.db);
      // The admin has no language of their own, so the email takes the venue's.
      expect(admin!.locale).toBeNull();
      expect(venueLocale).toBe("es-ES");

      await bootServer(booted, venue);
      const boxAlerts = async () => {
        const response = await fetch(`http://127.0.0.1:${httpPort()}/management-api/alerts`, {
          headers: { cookie: venue.managerCookie },
        });
        expect(response.status).toBe(200);
        const body = (await response.json()) as { alerts: Alert[] };
        return body.alerts.filter((alert) => alert.area === "box");
      };
      // A noted stop is cleared by any write that finds room, so every request that may write
      // (the session's last-seen stamp) goes before the stop is noted.
      expect(await boxAlerts()).toEqual([]);

      const disk = holder.deps!.disk as DiskFullState;
      disk.noteRefused();
      expect((await boxAlerts()).map((alert) => alert.code)).toEqual(["storage.disk_full"]);
      expect(disk.noted()).toBe(true);

      await tick();
      expect(holder.sent).toHaveLength(1);
      expect(holder.sent[0]).toMatchObject({
        recipient: "owner@example.test",
        subject: boxEmailMessage("storage.disk_full", "es", venueDoc!.name).subject,
      });

      await tick();
      expect(holder.sent).toHaveLength(1);
    } finally {
      await shutDown(booted);
    }
  });

  it("emails the rollback written after the restored server starts, in the manager's language", async () => {
    const venue = await setupVenue(suite.db);
    const booted: Booted = {};
    holder.pauseMail = true;
    let result: LastOfferedUpgrade | null = null;
    const lastOfferedUpgrade = vi.fn(async () => result);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      await bootServer(booted, venue, undefined, undefined, {
        boxHost: {
          ...synchronisedBoxHost(),
          upgradeStatus: async () => ({ result: await lastOfferedUpgrade(), waiting: null }),
        },
      });
      await tick();
      result = {
        attemptId: "nightly-offer",
        status: "rolled-back",
        finishedAt: new Date().toISOString(),
        fromVersion: "1.2.0",
        toVersion: "1.3.0",
      };
      await tick();
      expect(await holder.mail!.db.select().from(outgoingMail)).toEqual([]);
      vi.setSystemTime(Date.now() + 60_000);
      await tick();
      await runMailPass({
        ...holder.mail!,
        resolveDelivery: async () => ({
          mode: "smtp",
          smtp: { url: "smtp://127.0.0.1:1", from: "box@example.test" },
        }),
      });
      const words = UPGRADE_ROLLBACK_EMAIL_WORDS.es;
      expect(holder.sent).toEqual([
        expect.objectContaining({
          recipient: "owner@example.test",
          subject: words.subject.replace("{venue}", await venueName()),
          text: words.text.replace("{toVersion}", "1.3.0").replace("{fromVersion}", "1.2.0"),
        }),
      ]);
      expect(lastOfferedUpgrade).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
      await shutDown(booted);
    }
  });

  it("sends a saved rollback email after restart while the host socket is unavailable", async () => {
    const venue = await setupVenue(suite.db);
    const booted: Booted = {};
    holder.pauseMail = true;
    const [admin] = await suite.db
      .select()
      .from(persons)
      .where(eq(persons.email, "owner@example.test"));
    const queued = await withTransaction(suite.db, (tx) =>
      enqueueMail(tx, {
        kind: "box_alert",
        dedupeKey: `alert:upgrade.rolled_back:nightly-offer:${admin!.id}`,
        personId: admin!.id,
        params: {
          code: "upgrade.rolled_back",
          wording: JSON.stringify({ fromVersion: "1.2.0", toVersion: "1.3.0" }),
        },
        notAfter: new Date(Date.now() + 86_400_000),
      }),
    );
    const lastOfferedUpgrade = vi.fn(
      async () =>
        (await boxHostClient({ socketPath: join(booted.scratch!, "box.sock") }).upgradeStatus())
          .result,
    );
    try {
      await bootServer(booted, venue, undefined, undefined, {
        boxHost: {
          ...synchronisedBoxHost(),
          upgradeStatus: async () => ({ result: await lastOfferedUpgrade(), waiting: null }),
        },
      });
      await tick();
      expect(lastOfferedUpgrade).toHaveBeenCalledTimes(1);
      await expect(lastOfferedUpgrade.mock.results[0]!.value).resolves.toBeNull();
      const pass = () =>
        runMailPass({
          ...holder.mail!,
          resolveDelivery: async () => ({
            mode: "smtp",
            smtp: { url: "smtp://127.0.0.1:1", from: "box@example.test" },
          }),
        });
      await pass();
      await pass();
      const [mail] = await holder
        .mail!.db.select()
        .from(outgoingMail)
        .where(eq(outgoingMail.id, queued.id));
      expect(mail?.status).toBe("sent");
      expect(holder.sent).toHaveLength(1);
    } finally {
      await shutDown(booted);
    }
  });

  it("cancels a prior process's notice before the first duty check", async () => {
    const venue = await setupVenue(suite.db);
    const booted: Booted = {};
    holder.pauseMail = true;
    const [admin] = await suite.db
      .select()
      .from(persons)
      .where(eq(persons.email, "owner@example.test"));
    const queued = await withTransaction(suite.db, (tx) =>
      enqueueMail(tx, {
        kind: "box_alert",
        dedupeKey: "old-low-space",
        personId: admin!.id,
        params: { code: "storage.space_low", wording: null },
        notAfter: new Date(Date.now() + 86400000),
      }),
    );
    try {
      await bootServer(booted, venue);
      const send = vi.fn(async () => ({ status: "sent" as const }));
      await runMailPass({
        ...holder.mail!,
        send,
        resolveDelivery: async () => ({
          mode: "smtp",
          smtp: { url: "smtp://127.0.0.1:1", from: "box@example.test" },
        }),
      });
      expect(holder.armed).toHaveLength(1);
      expect(
        (
          await holder.mail!.db.select().from(outgoingMail).where(eq(outgoingMail.id, queued.id))
        )[0]!.status,
      ).toBe("cancelled");
      expect(send).not.toHaveBeenCalled();
    } finally {
      await shutDown(booted);
    }
  });

  it("holds due mail without claim errors while the full-disk stop is noted, then sends it", async () => {
    const venue = await setupVenue(suite.db);
    const booted: Booted = {};
    holder.pauseMail = true;
    const [admin] = await suite.db
      .select()
      .from(persons)
      .where(eq(persons.email, "owner@example.test"));
    const [incident] = await suite.db
      .insert(incidents)
      .values({
        source: "backup",
        code: "backup.archives_deleted",
        params: { count: 1, date: "2026-11-09", lastDate: "2026-11-09", severalDays: false },
        severity: "warning",
        detectedAt: new Date().toISOString(),
      })
      .returning();
    const queued = await withTransaction(suite.db, (tx) =>
      enqueueMail(tx, {
        kind: "box_alert",
        dedupeKey: "full-disk-pause",
        personId: admin!.id,
        subjectId: incident!.id,
        params: { code: "backup.archives_deleted", wording: null },
        notAfter: new Date(Date.now() + 86400000),
      }),
    );
    try {
      await bootServer(booted, venue);
      const disk = holder.deps!.disk as DiskFullState;
      disk.noteRefused();
      const log = vi.fn();
      const send = vi.fn(async () => ({ status: "sent" as const }));
      const deps = {
        ...holder.mail!,
        log,
        send,
        resolveDelivery: async () => ({
          mode: "smtp" as const,
          smtp: { url: "smtp://127.0.0.1:1", from: "box@example.test" },
        }),
      };
      const lock = vi
        .spyOn(deps.db, "withWriteLock")
        .mockRejectedValue(new AppError("storage.disk_full", {}));
      const controller = new AbortController();
      let sleeps = 0;
      try {
        await runTestJob(mailSendJob({ ...deps, maxSleepMs: 60_000 }), controller.signal, {
          log,
          now: deps.now,
          sleep: async () => {
            if (++sleeps === 3) controller.abort();
          },
        }).done;
        expect(log.mock.calls.filter(([, event]) => event === "job.failed")).toEqual([]);
        expect(lock).not.toHaveBeenCalled();
        expect(send).not.toHaveBeenCalled();
        expect(
          (await deps.db.select().from(outgoingMail).where(eq(outgoingMail.id, queued.id)))[0]!
            .status,
        ).toBe("pending");
      } finally {
        lock.mockRestore();
      }
      expect(await disk.full()).toBe(false);
      await runMailPass(deps);
      expect(send).toHaveBeenCalledOnce();
      expect(
        (await deps.db.select().from(outgoingMail).where(eq(outgoingMail.id, queued.id)))[0]!
          .status,
      ).toBe("sent");
    } finally {
      await shutDown(booted);
    }
  });

  it("boot raises and emails each clock step the setup page noted, then deletes the note", async () => {
    const venue = await setupVenue(suite.db);
    const booted: Booted = {};
    const step = (id: string, person: string | null, stepMs: number) => ({
      id,
      detectedAt: new Date(Date.parse("2026-10-18T21:40:00.000Z") + stepMs).toISOString(),
      params: {
        confirmationId: null,
        source: "setup",
        person,
        deviceId: null,
        device: null,
        before: "2026-10-18T21:40:00.000Z",
        beforeOffsetMinutes: 120,
        after: new Date(Date.parse("2026-10-18T21:40:00.000Z") + stepMs).toISOString(),
        afterOffsetMinutes: 120,
        stepMs,
        direction: stepMs < 0 ? "back" : "forward",
        verified: true,
        unverified: false,
        byAdmin: false,
        byStaff: false,
        ...(person === null ? { bySetup: true } : { bySetupAdmin: true }),
      },
    });
    const steps = [
      step("5b0c7f4e-1d2a-4c3b-9e8f-7a6b5c4d3e2f", "Ben", 3_600_000),
      step("6c1d8a5f-2e3b-4d4c-8f9a-8b7c6d5e4f3a", null, -60_000),
    ];
    try {
      await withTransaction(suite.db, (tx) =>
        saveSmtpForTest(
          tx,
          loadKeyRing({
            WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
            WAITRON_CREDENTIALS_KEY_VERSION: "1",
          }),
          { url: "smtp://smtp.example.test:2525", from: "venue@example.test" },
        ),
      );
      await bootServer(booted, venue, undefined, steps);
      const rows = await suite.db
        .select({ id: incidents.id, handled: incidents.acknowledgedAt })
        .from(incidents)
        .where(eq(incidents.code, "clock.corrected"));
      expect(rows.map((row) => row.id).sort()).toEqual(steps.map((s) => s.id).sort());
      expect(rows.filter((row) => row.handled === null).map((row) => row.id)).toEqual([
        steps[1]!.id,
      ]);
      await expect(readFile(join(booted.scratch!, SETUP_CLOCK_STEP_FILE))).rejects.toMatchObject({
        code: "ENOENT",
      });
      const name = await venueName();
      await tick();
      await vi.waitFor(
        () =>
          expect(holder.sent.map((message) => message.text).sort()).toEqual(
            steps.map((s) => boxEmailMessage("clock.corrected", "es", name, s.params).text).sort(),
          ),
        { timeout: 5_000 },
      );
    } finally {
      await shutDown(booted);
    }
  });

  it("boot emails a backup refused for room and an open old-backups-deleted alert", async () => {
    const venue = await setupVenue(suite.db);
    const booted: Booted = {};
    try {
      const name = await venueName();
      // Before the server starts, so the test writes only while it is down.
      await createBackupRoomHooks({
        db: suite.db,
        nodeId: venue.cfg.nodeId,
        fiscal: null,
      }).recordArchivesDeleted(
        [
          { destination: "local", dir: "/b", key: "a1", bytes: 1, takenAt: new Date(0) },
          { destination: "local", dir: "/b", key: "a2", bytes: 1, takenAt: new Date(0) },
        ],
        new Date(),
      );
      const [deleted] = await suite.db
        .select({ params: incidents.params })
        .from(incidents)
        .where(eq(incidents.code, "backup.archives_deleted"));

      await withTransaction(suite.db, (tx) =>
        saveSmtpForTest(
          tx,
          loadKeyRing({
            WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
            WAITRON_CREDENTIALS_KEY_VERSION: "1",
          }),
          { url: "smtp://smtp.example.test:2525", from: "venue@example.test" },
        ),
      );
      await bootServer(booted, venue);
      expect(holder.mail!.owners.some((owner) => owner.kind === "box_alert")).toBe(true);
      const sizes = { neededBytes: 3 * 1024 ** 3, availableBytes: 1024 ** 3 };
      const stoppedAt = new Date().toISOString();
      holder.outcomes!.runStopped = {
        code: "backup.staging_space_low",
        at: stoppedAt,
        since: stoppedAt,
        sizes,
      };

      const refusal = boxEmailMessage("backup.run_stopped", "es", name, sizes);
      const deletion = boxEmailMessage("backup.archives_deleted", "es", name, deleted!.params);
      await tick();
      await vi.waitFor(
        () =>
          expect(holder.sent.map((message) => message.subject).sort()).toEqual(
            [refusal.subject, deletion.subject].sort(),
          ),
        { timeout: 5_000 },
      );
      expect(holder.sent).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ recipient: "owner@example.test", ...refusal }),
          expect.objectContaining({ recipient: "owner@example.test", ...deletion }),
        ]),
      );
    } finally {
      await shutDown(booted);
    }
  });

  it("boot emails once that a backup has stopped and once that it is back", async () => {
    const venue = await setupVenue(suite.db);
    const booted: Booted = {};
    try {
      const name = await venueName();
      const { nodeId } = venue.cfg;
      const day = 24 * 3_600_000;
      const ago = (days: number) => new Date(Date.now() - days * day).toISOString();
      await withTransaction(suite.db, async (tx) => {
        await saveSmtpForTest(
          tx,
          loadKeyRing({
            WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
            WAITRON_CREDENTIALS_KEY_VERSION: "1",
          }),
          { url: "smtp://smtp.example.test:2525", from: "venue@example.test" },
        );
        await saveSettings(tx, BACKUP_WATCH, {
          doc: {
            box: `${nodeId} ${(await currentSif(tx, nodeId)).registradoEn.toISOString()}`,
            places: { bucket: { lastGood: ago(3), failingSince: ago(2) } },
          },
          expectedRevision: 0,
          personId: null,
        });
      });
      await bootServer(booted, venue);
      const { supervisor } = holder.deps!.backupReads!;
      const real = supervisor as BackupSupervisor;
      const current = {
        ...real.current(),
        enabled: true,
        revision: "r1",
        destinations: [{ id: "bucket" }] as never,
      };
      vi.spyOn(real, "current").mockReturnValue(current);
      vi.spyOn(real, "status").mockResolvedValue({
        backupStatus: { configured: true, destinations: [{ id: "bucket", stale: true }] },
      } as never);
      const subjects = () => holder.sent.map((message) => message.subject);
      const written = async () => [
        await readSettings(suite.db, BACKUP_WATCH),
        await suite.db.select().from(outgoingMail),
      ];
      const { subject: stopped } = boxEmailMessage("backup.overdue", "es", name, {
        failing: [],
        others: [],
      });
      const { subject: back } = boxEmailMessage("backup.resumed", "es", name, {
        working: [],
        failing: [],
      });
      const before = await written();
      recordBackupOutcome(holder.outcomes!, "bucket", false, ago(0));
      await tick();
      await tick();
      expect(await written()).toEqual(before);
      const steady = performance.now.bind(performance);
      const later = vi.spyOn(performance, "now").mockImplementation(() => steady() + 10 * 60_000);
      onTestFinished(() => later.mockRestore());
      await tick();
      await tick();
      await vi.waitFor(() => expect(subjects()).toEqual([stopped]), { timeout: 5_000 });
      recordBackupOutcome(holder.outcomes!, "bucket", true, ago(0));
      await tick();
      await tick();
      await vi.waitFor(() => expect(subjects()).toEqual([stopped, back]), { timeout: 5_000 });
      const link = "Abre Copias de seguridad: http://localhost:5191/backup";
      for (const { text } of holder.sent) expect(String(text).split("\n\n").at(-1)).toBe(link);
    } finally {
      await shutDown(booted);
    }
  });
});

it("warns about old invoices only while a listed box has a refused return", async () => {
  const stops: ReturnStops = new Map();
  const warning = () => withTransaction(suite.db, (tx) => refusedInvoices(tx, stops));
  stops.refusedInvoices = new Set(["B", "C", "removed"]);
  expect(await warning()).toBe(false);
  await writeNodeMembership(
    suite.db,
    signedMembershipDoc(1, {
      nodes: [
        { nodeId: "A", contactUrl: "https://a", standing: "serving-primary" },
        { nodeId: "B", contactUrl: "https://b", standing: "sell-only" },
        { nodeId: "C", contactUrl: "https://c", standing: "evicted" },
      ],
    }),
  );
  expect(await warning()).toBe(true);
  expect(stops.refusedInvoices).toEqual(new Set(["B"]));
  stops.refusedInvoices.delete("B");
  expect(await warning()).toBe(false);
});

it.each([false, true])(
  "checks refused returns for the filing warning only when filing is enabled (%s)",
  async (enabled) => {
    const venue = await setupVenue(suite.db);
    const booted: Booted = {};
    const read = vi.spyOn(returns, "refusedInvoices").mockResolvedValue(false);
    const filing = vi.spyOn(FISCAL_SLOT.outbox!, "needsAttention");
    try {
      await bootServer(booted, venue, enabled ? { intent: "live", development: false } : undefined);
      expect(await holder.deps!.filingWarning!()).toBe(false);
      filing.mockResolvedValue(true);
      expect(await holder.deps!.filingWarning!()).toBe(enabled);
      filing.mockResolvedValue(false);
      read.mockResolvedValue(true);
      expect(await holder.deps!.filingWarning!()).toBe(enabled);
      expect(read.mock.calls.length > 0).toBe(enabled);
    } finally {
      filing.mockRestore();
      read.mockRestore();
      await shutDown(booted);
    }
  },
);
