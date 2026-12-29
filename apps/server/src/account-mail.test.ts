import * as brand from "./mail-brand.js";
import { uploadImage } from "@waitron/media";
import { samplePreparedImage } from "@waitron/media/testing/sample-image.js";
import { putThemeInUse } from "./testing/theme-logo.js";
import { BUILT_IN_LABEL, PERSON_ROLE_NAMES, isUuid, pickStaffText } from "@waitron/shared";
import { mailLanguage, mailWords } from "./i18n/mail-words.js";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { readVenueLocale } from "./venue-locale.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { randomUUID, randomInt } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CORE_MIGRATIONS, personRoles, roles, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  completeInvitationByCode,
  completePasswordResetByCode,
  completePinRecoveryByCode,
  checkPinRecoveryCode,
  hashPin,
  replacePersonPin,
  type AccountActionPurpose,
  queueAccountMail,
  queueAccountRecovery,
  withOutsideDashboard,
  checkTemporaryPassword,
  saveOwnProfile,
  startManagementSession,
  confirmOwnEmailChange,
  hashPassword,
} from "@waitron/identity";
import { ACCOUNT_EMAIL_WORDS } from "@waitron/ui-core/email";
import { accountActionMail } from "./account-mail.js";
import { runMailPass, type MailSenderDeps } from "./mail-sender.js";

vi.mock("node:crypto", async (original) => ({
  ...(await original<typeof import("node:crypto")>()),
  randomInt: vi.fn((await original<typeof import("node:crypto")>()).randomInt),
}));

describe("account mail owner", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  const personId = randomUUID();
  let time: Date, deps: MailSenderDeps;
  let messages: string[];
  let connections: string[];
  const keyRing = { current: { version: 1, key: Buffer.alloc(32, 21) } };
  const mailSettings = {
    keyRing,
    emailChangeUrl: "https://box.test/",
    venueLocale: "en-GB",
    readTimeZone: async () => "Europe/Madrid",
    readPrivacyNoticeUrl: async () => null,
  };
  beforeEach(async () => {
    time = new Date("2026-11-09T12:00:00.000Z");
    messages = [];
    connections = [];
    await seedPersons(suite.db, {
      id: personId,
      displayName: "Recipient",
      email: "person@example.test",
    });
    deps = {
      db: suite.db,
      now: () => time,
      isPrimary: () => true,
      signal: new AbortController().signal,
      log: vi.fn(),
      owners: [accountActionMail(mailSettings)],
      resolveDelivery: async (_, rule) => ({
        mode: "smtp",
        smtp: {
          url: rule === "notice" ? "smtp://mail.test" : "smtp://wrong-invoice.test",
          from: "sender",
        },
      }),
      send: async (smtp, message) => {
        connections.push(smtp.url);
        messages.push(message.text as string);
        return { status: "sent" };
      },
    };
  });
  const queue = async (purpose: AccountActionPurpose = "password_reset") =>
    withTransaction(suite.db, (tx) =>
      queueAccountMail(tx, {
        personId,
        purpose,
        ...(purpose === "invitation" ? {} : { origin: "https://entry.test:8443" }),
        now: time,
      }),
    );
  function mailWithoutIds() {
    return JSON.stringify(suite.db.all(sql`select * from outgoing_mail`), (key, value: unknown) => {
      if (typeof value !== "string") return value;
      if (
        key === "dedupe_key" &&
        value.startsWith("account:") &&
        isUuid(value.slice("account:".length))
      )
        return undefined;
      return isUuid(value) ? undefined : value;
    });
  }

  async function setVenueLogo() {
    const source = await samplePreparedImage({ width: 100, height: 40 });
    const { image } = await withTransaction(suite.db, (tx) =>
      uploadImage(tx, { image: source, names: { es: "Logo", en: "Logo" } }),
    );
    await putThemeInUse(suite.db, { light: image.filename });
  }
  it.each(["readThemeLogo", "mailLogo"] as const)(
    "sends without a logo when %s fails",
    async (step) => {
      const log = vi.fn();
      await setVenueLogo();
      await queue();
      const failure = vi.spyOn(brand, step).mockRejectedValueOnce(new Error("unavailable"));
      try {
        await runMailPass({ ...deps, owners: [accountActionMail({ ...mailSettings, log })] });
        expect(messages).toHaveLength(1);
        expect(log).toHaveBeenCalledWith("warn", "account.logo_unavailable");
      } finally {
        failure.mockRestore();
      }
    },
  );
  it("embeds the light venue logo in password resets", async () => {
    await setVenueLogo();
    await queue();
    const send = vi.fn<NonNullable<MailSenderDeps["send"]>>(async () => ({ status: "sent" }));
    await runMailPass({ ...deps, send });
    expect(send.mock.calls[0]?.[1]).toMatchObject({
      html: expect.stringContaining("cid:logo@waitron"),
      attachments: [{ cid: "logo@waitron", contentType: "image/png" }],
    });
  });
  it("sends the venue name in both bodies without a logo", async () => {
    await seedVenue(suite.db, { name: "Counter & Bar", province: "Valencia" });
    await queue();
    const send = vi.fn<NonNullable<MailSenderDeps["send"]>>(async () => ({ status: "sent" }));
    await runMailPass({ ...deps, send });
    expect(send.mock.calls[0]?.[1]).toMatchObject({
      text: expect.stringContaining("Counter & Bar"),
      html: expect.stringContaining("Counter &amp; Bar</h2>"),
    });
  });

  it.each(["ca-ES", "ca-ES-valencia", "gl-ES", null])(
    "requests Cloud resets with staff preference %s",
    async (locale) => {
      await seedVenue(suite.db, { name: "Counter 👩‍🍳" + "x".repeat(191), province: "Valencia" });
      await suite.db.run(
        sql`update persons set locale=${locale}, display_name=${"A<lex>\u200d"} where id=${personId}`,
      );
      const venueLocale = locale === null ? "ca-ES" : await readVenueLocale(suite.db);
      await queue();
      const sendCloudEmail = vi.fn(async () => ({ status: "sent" as const }));
      await runMailPass({
        ...deps,
        owners: [accountActionMail({ ...mailSettings, venueLocale })],
        resolveAccountRelay: async () => ({
          id: randomUUID(),
          revision: 1,
          enabled: true,
          expiresAt: new Date(time.getTime() + 3600000).toISOString(),
        }),
        sendCloudEmail,
      });
      expect(sendCloudEmail).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        expect.anything(),
        expect.objectContaining({
          class: "password_reset",
          locale: locale ?? "ca-ES",
          displayName: "Counter 👩🍳" + "x".repeat(190),
          greetingName: "Alex",
        }),
        deps.signal,
      );
    },
  );
  it.each(["pending", "missing origin"])("skips sign_in mail for %s", async (reason) => {
    if (reason === "pending") {
      await queue("sign_in");
      await suite.db.run(sql`update persons set status='pending' where id=${personId}`);
    } else {
      await withTransaction(suite.db, (tx) =>
        queueAccountMail(tx, { personId, purpose: "sign_in", now: time }),
      );
    }
    await runMailPass(deps);
    expect(messages).toEqual([]);
    expect(suite.db.all(sql`select id from account_actions`)).toEqual([]);
  });

  it("sends a sign_in code by venue mail with the outside address and warning", async () => {
    await queue("sign_in");
    await runMailPass(deps);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("https://entry.test:8443");
    expect(messages[0]).toContain(ACCOUNT_EMAIL_WORDS.en.loginWarning);
    expect(messages[0]).toMatch(/\b\d{6}\b/);
  });

  it.each(["invitation", "password_reset", "pin_recovery", "sign_in"] as const)(
    "sends a %s through Cloud instead of capture",
    async (purpose) => {
      await seedVenue(suite.db, { name: "Counter", province: "Valencia" });
      if (purpose === "invitation") {
        await suite.db.run(sql`update persons set status='pending' where id=${personId}`);
        await suite.db.insert(roles).values({ id: "bar", name: "Bar", nameFolded: "bar" });
        await suite.db.insert(personRoles).values({ personId, roleId: "bar" });
      }
      if (purpose === "pin_recovery")
        await withTransaction(suite.db, (tx) => replacePersonPin(tx, personId, hashPin("1234")));
      await queue(purpose);
      const authority = {
        id: randomUUID(),
        revision: 1,
        ...(purpose === "sign_in" ? { signInCode: true } : {}),
        enabled: true,
        expiresAt: new Date(time.getTime() + 3600000).toISOString(),
      };
      deps.resolveAccountRelay = async () => authority;
      let submitted: import("./cloud-email.js").CloudAccountEmail | undefined;
      let messageId: string | undefined;
      deps.sendCloudEmail = async (g, id, payload) => {
        if ("facts" in payload) throw new Error("Expected an account link or code");
        expect(g).toEqual(authority);
        expect(
          suite.db.get<{ status: string }>(sql`select status from outgoing_mail`)?.status,
        ).toBe("sending");
        messageId = id;
        submitted = payload;
        return { status: "sent" };
      };
      deps.resolveDelivery = async () => ({
        mode: "local_capture",
        smtp: { url: "smtp://capture.test", from: "sender" },
      });
      await runMailPass(deps);
      expect(connections).toEqual([]);
      expect(messageId).toMatch(/^[0-9a-f-]{36}$/);
      expect(submitted).toEqual({
        class: purpose === "invitation" ? "invitation" : "password_reset",
        ...(purpose === "pin_recovery" ? { purpose } : {}),
        ...(purpose === "sign_in" ? { purpose, dashboardOrigin: "https://entry.test:8443" } : {}),
        recipient: "person@example.test",
        displayName: "Counter",
        greetingName: "Recipient",
        ...(purpose === "invitation" ? { roles: ["staff"] } : {}),
        ...(purpose === "password_reset" ? { dashboardOrigin: "https://box.test" } : {}),
        locale: "en-GB",
        timeZone: "Europe/Madrid",
        code: expect.stringMatching(
          purpose === "password_reset"
            ? /^[2-9A-HJKMNP-Z]{4}(?:-[2-9A-HJKMNP-Z]{4}){2}$/
            : /^\d{6}$/,
        ),
        expiresAt:
          purpose === "invitation" ? "2026-11-10T12:00:00.000Z" : "2026-11-09T12:10:00.000Z",
      });
      expect(suite.db.get<{ status: string }>(sql`select status from outgoing_mail`)?.status).toBe(
        "sent",
      );
      expect(mailWithoutIds()).not.toContain(submitted!.code);
      if (purpose === "sign_in") {
        expect(suite.db.get(sql`select purpose, expires_at from account_actions`)).toEqual({
          purpose: "sign_in",
          expires_at: "2026-11-09T12:10:00.000Z",
        });
        return;
      }
      expect(
        await withTransaction(suite.db, async (tx) => {
          if (purpose === "pin_recovery") {
            return {
              personId: await completePinRecoveryByCode(tx, {
                email: submitted!.recipient,
                code: submitted!.code!,
                pinHash: hashPin("2468"),
                keyRing,
                now: time,
              }),
            };
          }
          const credentials = {
            password: "a new secure password",
            now: time,
            code: submitted!.code!,
            email: submitted!.recipient,
            keyRing,
          };
          return purpose === "invitation"
            ? completeInvitationByCode(tx, { ...credentials, pin: "123456" })
            : completePasswordResetByCode(tx, credentials);
        }),
      ).toMatchObject({ personId });
    },
  );
  it("delivers PIN wording and does not retry if the PIN changes while sending", async () => {
    await withTransaction(suite.db, (tx) => replacePersonPin(tx, personId, hashPin("1234")));
    await queue("pin_recovery");
    let release!: () => void;
    let offered!: (message: { subject: string | undefined; text: string }) => void;
    const sending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const composed = new Promise<{ subject: string | undefined; text: string }>((resolve) => {
      offered = resolve;
    });
    let attempts = 0;
    deps.send = async (_, message) => {
      attempts++;
      offered({ subject: message.subject, text: String(message.text) });
      await sending;
      return { status: "rejected", reason: "email.test_refused", serverRefused: true };
    };
    const pass = runMailPass(deps);
    try {
      const message = await Promise.race([composed, pass.then(() => null)]);
      expect(message?.subject).toBe("Reset your Waitron PIN");
      const code = /^PIN recovery code: (\d{6})$/m.exec(message!.text)?.[1];
      expect(code).toBeDefined();
      await withTransaction(suite.db, (tx) => replacePersonPin(tx, personId, hashPin("2468")));
      await expect(
        withTransaction(suite.db, (tx) =>
          checkPinRecoveryCode(tx, {
            email: "person@example.test",
            code: code!,
            keyRing,
            now: time,
          }),
        ),
      ).resolves.toBe(false);
    } finally {
      release();
      await pass;
    }
    time = new Date(time.getTime() + 60_000);
    await runMailPass(deps);
    expect(attempts).toBe(1);
    expect(suite.db.get(sql`select status, failure_code from outgoing_mail`)).toEqual({
      status: "unknown",
      failure_code: "mail.claim_abandoned",
    });
  });

  it("ends an ambiguous Cloud claim without retry or SMTP fallback", async () => {
    await queue();
    deps.resolveAccountRelay = async () => ({
      id: randomUUID(),
      revision: 1,
      enabled: true,
      expiresAt: new Date(time.getTime() + 3600000).toISOString(),
    });
    deps.sendCloudEmail = vi.fn(async () => ({
      status: "unknown" as const,
      failureCode: "mail.relay_unknown" as const,
    }));
    await runMailPass(deps);
    time = new Date(time.getTime() + 3600000);
    await runMailPass(deps);
    expect(suite.db.get(sql`select status, failure_code from outgoing_mail`)).toMatchObject({
      status: "unknown",
      failure_code: "mail.relay_unknown",
    });
    expect(deps.sendCloudEmail).toHaveBeenCalledTimes(1);
    expect(connections).toEqual([]);
  });
  it.each(["local", "outside"])("retries a refused %s reset with fresh IDs", async (side) => {
    const email = "person@example.test";
    const request = () =>
      withOutsideDashboard("staff.example.org", () =>
        withTransaction(suite.db, (tx) => queueAccountRecovery(tx, { email, now: time })),
      );
    if (side === "outside") await request();
    else await queue();
    deps.resolveAccountRelay = async () => ({
      id: randomUUID(),
      revision: 1,
      enabled: true,
      expiresAt: new Date(time.getTime() + 3600000).toISOString(),
    });
    for (const index of [0, 30])
      for (let i = 0; i < 12; i++) vi.mocked(randomInt).mockImplementationOnce(() => index);

    const ids: string[] = [];
    const codes: Array<string | undefined> = [];
    deps.sendCloudEmail = async (_g, id, payload) => {
      if ("facts" in payload) throw new Error("Expected an account link or code");
      ids.push(id);
      codes.push(payload.code);
      return ids.length === 1
        ? { status: "rejected", failureCode: "mail.relay_refused", serverRefused: true }
        : { status: "sent" };
    };
    await runMailPass(deps);
    expect(suite.db.get(sql`select status, failure_code from outgoing_mail`)).toMatchObject({
      status: "rejected",
      failure_code: "mail.relay_refused",
    });
    time = new Date(time.getTime() + 60000);
    await runMailPass(deps);
    expect(ids).toHaveLength(2);
    expect(ids[0]).not.toBe(ids[1]);
    expect(codes).toEqual(["2222-2222-2222", "ZZZZ-ZZZZ-ZZZZ"]);
    expect(suite.db.get(sql`select status from outgoing_mail`)).toMatchObject({ status: "sent" });
    if (side === "outside") {
      time = new Date(time.getTime() + 60000);
      expect(await request()).toBe(true);
      await runMailPass(deps);
      expect(codes).toHaveLength(2);
      expect(
        await checkTemporaryPassword(suite.db, {
          email,
          code: "ZZZZ-ZZZZ-ZZZZ",
          keyRing,
          now: time,
        }),
      ).toBe("password_reset");
    }
    expect(connections).toEqual([]);
  });
  it("uses the saved SMTP route when the relay is explicitly off", async () => {
    await queue();
    deps.resolveAccountRelay = async () => null;
    await runMailPass(deps);
    expect(connections).toEqual(["smtp://mail.test"]);
    expect(suite.db.get(sql`select status from outgoing_mail`)).toMatchObject({ status: "sent" });
  });
  it("expires old account mail without asking Cloud for sending authority", async () => {
    await queue();
    time = new Date(time.getTime() + 1800001);
    deps.resolveAccountRelay = vi.fn(async () => {
      throw new Error("offline");
    });
    await runMailPass(deps);
    expect(suite.db.get(sql`select status from outgoing_mail`)).toMatchObject({
      status: "expired",
    });
    expect(deps.resolveAccountRelay).not.toHaveBeenCalled();
    expect(connections).toEqual([]);
  });
  it("passes the worker stop signal into the grant read", async () => {
    await queue();
    const controller = new AbortController();
    deps.signal = controller.signal;
    let entered = () => {},
      observed: AbortSignal | undefined;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    deps.resolveAccountRelay = async (signal) => {
      observed = signal;
      entered();
      if (!signal) return null;
      await new Promise<void>((_resolve, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
      );
      return null;
    };
    const pass = runMailPass(deps);
    await started;
    controller.abort();
    await pass;
    expect(observed).toBe(controller.signal);
    expect(connections).toEqual([]);
  });
  it("leaves an account row arriving after the first snapshot for a prepared pass", async () => {
    await queue();
    time = new Date(time.getTime() + 1800001);
    deps.beforeClaim = async () => {
      await queue();
    };
    deps.resolveAccountRelay = async () => ({
      id: randomUUID(),
      revision: 1,
      enabled: true,
      expiresAt: new Date(time.getTime() + 3600000).toISOString(),
    });
    await runMailPass(deps);
    expect(suite.db.all(sql`select status from outgoing_mail order by seq`)).toEqual([
      { status: "expired" },
      { status: "pending" },
    ]);
    expect(connections).toEqual([]);
  });
  it("waits for unreadable Cloud authority without issuing a code or using SMTP", async () => {
    await queue();
    deps.resolveAccountRelay = async () => {
      throw new Error("unavailable");
    };
    await runMailPass(deps);
    expect(suite.db.get(sql`select status, attempts from outgoing_mail`)).toMatchObject({
      status: "pending",
      attempts: 0,
    });
    expect(suite.db.all(sql`select * from account_actions`)).toEqual([]);
    expect(connections).toEqual([]);
  });
  it("makes a working reset code at send and never stores it in the queue", async () => {
    await queue();
    expect(suite.db.all(sql`select * from account_actions`)).toEqual([]);
    await suite.db.run(
      sql`update outgoing_mail set next_attempt_at = '2026-11-09T12:15:00.001Z' where person_id=${personId}`,
    );
    time = new Date("2026-11-09T12:05:00.000Z");
    await runMailPass(deps);
    expect(connections).toEqual(["smtp://mail.test"]);
    const code = /^Temporary password: (\S+)$/m.exec(messages[0]!)?.[1];
    expect(code).toEqual(expect.stringMatching(/^[2-9A-HJKMNP-Z]{4}(?:-[2-9A-HJKMNP-Z]{4}){2}$/));
    expect(messages[0]).not.toContain("/account?");
    expect(
      await withTransaction(suite.db, (tx) =>
        completePasswordResetByCode(tx, {
          email: "person@example.test",
          code: code!,
          keyRing,
          password: "a new secure password",
          now: time,
        }),
      ),
    ).toMatchObject({ personId });
    expect(JSON.stringify(suite.db.all(sql`select params from outgoing_mail`))).not.toContain(code);
  });
  it.each(["smtp", "cloud"] as const)(
    "sends an email change to the newest pending address only over %s",
    async (transport) => {
      const relayCodes: string[] = [];
      if (transport === "cloud") {
        deps.resolveAccountRelay = async () => ({
          id: randomUUID(),
          revision: 1,
          enabled: true,
          expiresAt: new Date(Date.now() + 3600000).toISOString(),
        });
        deps.sendCloudEmail = async (_grant, _id, payload) => {
          if ("facts" in payload) throw new Error("Expected an account link or code");
          expect(payload).toMatchObject({
            class: "email_change",
            greetingName: "Recipient",
            recipient: "second@example.test",
            timeZone: "Europe/Madrid",
            locale: transport === "cloud" ? "es-ES" : "en-GB",
          });
          expect(payload).not.toHaveProperty("token");
          expect(Date.parse(payload.codeExpiresAt!)).toBeLessThan(Date.parse(payload.expiresAt));
          relayCodes.push(payload.code!);
          return { status: "sent" };
        };
      }
      const keyRing = { current: { version: 1, key: Buffer.alloc(32, 7) } };
      vi.mocked(randomInt)
        .mockReturnValueOnce(111111 as never)
        .mockReturnValueOnce(222222 as never);
      await suite.db.run(
        sql`update persons set password_hash=${hashPassword("correct horse")} where id=${personId}`,
      );
      await suite.db.run(
        sql`update persons set locale=${transport === "cloud" ? "es-ES" : "en-GB"} where id=${personId}`,
      );
      const session = await withTransaction(suite.db, (tx) =>
        startManagementSession(tx, { method: "password", personId }),
      );
      await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, session.token));
      for (const email of ["first@example.test", "second@example.test"]) {
        await withTransaction(suite.db, (tx) =>
          saveOwnProfile(tx, {
            managementSessionId: session.token,
            displayName: "Recipient",
            email,
            keyRing,
            queueEmailChange: true,
          }),
        );
      }
      deps.owners = [
        accountActionMail({
          keyRing,
          emailChangeUrl: "https://box.test/",
          venueLocale: "en-GB",
          readTimeZone: async () => "Europe/Madrid",
          readPrivacyNoticeUrl: async () => null,
        }),
      ];
      time = new Date();
      await runMailPass(deps);
      await runMailPass(deps);
      expect(suite.db.all(sql`select recipient, status from outgoing_mail order by seq`)).toEqual([
        { recipient: "second@example.test", status: "sent" },
        { recipient: "second@example.test", status: "sent" },
      ]);
      if (transport === "smtp") {
        expect(messages).toHaveLength(2);
        expect(messages[0]).toContain("111111");
        expect(messages[1]).toContain("222222");
      } else {
        expect(relayCodes).toEqual(["111111", "222222"]);
        expect(connections).toEqual([]);
        expect(mailWithoutIds()).not.toMatch(/111111|222222/);
      }
      await expect(
        withTransaction(suite.db, (tx) =>
          confirmOwnEmailChange(tx, {
            managementSessionId: session.token,
            code: "111111",
            keyRing,
          }),
        ),
      ).resolves.toBeNull();
      await expect(
        withTransaction(suite.db, (tx) =>
          confirmOwnEmailChange(tx, {
            managementSessionId: session.token,
            code: "222222",
            keyRing,
          }),
        ),
      ).resolves.toBe("second@example.test");
    },
  );

  it("cancels a reset suspended after queuing", async () => {
    await queue();
    await suite.db.run(sql`update persons set status='suspended' where id=${personId}`);
    await runMailPass(deps);
    expect(suite.db.get<{ status: string }>(sql`select status from outgoing_mail`)?.status).toBe(
      "cancelled",
    );
    expect(messages).toEqual([]);
  });
  it("tries a refused reset at 0, 1, 3, 7 and 17 minutes, and never after its lifetime", async () => {
    await queue();
    const tries: string[] = [];
    deps.send = async () => {
      tries.push(time.toISOString());
      return { status: "rejected", reason: "email.test_refused", serverRefused: true };
    };
    for (let minute = 0; minute <= 31; minute++) {
      time = new Date(Date.parse("2026-11-09T12:00:00.000Z") + minute * 60000);
      await runMailPass(deps);
    }
    expect(tries).toEqual([
      "2026-11-09T12:00:00.000Z",
      "2026-11-09T12:01:00.000Z",
      "2026-11-09T12:03:00.000Z",
      "2026-11-09T12:07:00.000Z",
      "2026-11-09T12:17:00.000Z",
    ]);
    expect(
      vi
        .mocked(deps.log)
        .mock.calls.every((c) => !JSON.stringify(c).includes("person@example.test")),
    ).toBe(true);
  });
  it.each(["ca-ES", "ca-ES-valencia", "gl-ES"])(
    "distinguishes both roles in one invitation in %s",
    async (locale) => {
      const name = pickStaffText(PERSON_ROLE_NAMES.manager, locale);
      const qualified = name + " (" + pickStaffText(BUILT_IN_LABEL, locale).toLowerCase() + ")";
      await suite.db.insert(roles).values({ id: "custom", name, nameFolded: name.toLowerCase() });
      await suite.db.run(
        sql`update persons set status='pending', locale=${locale} where id=${personId}`,
      );
      await setBuiltInRoleForTest(suite.db, personId, "manager");
      await suite.db.insert(personRoles).values({ personId, roleId: "custom" });
      const send = vi.fn(deps.send!);
      for (const names of [qualified + ", " + name, qualified]) {
        await queue("invitation");
        await runMailPass({ ...deps, send });
        const line = mailWords(ACCOUNT_EMAIL_WORDS, mailLanguage(locale)).yourRoles(names);
        const message = send.mock.calls.at(-1)![1];
        expect(message.text).toContain("\n" + line + "\n");
        expect(message.html).toContain(">" + line + "</p>");
        await suite.db.run(sql`delete from person_roles where role_id='custom'`);
      }
    },
  );
  it("lists the roles the person holds when the invitation is sent, and none in a reset", async () => {
    await suite.db.run(sql`update persons set status='pending' where id=${personId}`);
    await queue("invitation");
    await suite.db.insert(roles).values({ id: "bar", name: "Bar", nameFolded: "bar" });
    await suite.db.insert(personRoles).values({ personId, roleId: "bar" });
    await runMailPass(deps);
    await queue("password_reset");
    await runMailPass(deps);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain("\nYour roles: Staff, Bar.\n");
    expect(messages[1]).not.toContain("roles");
  });
  it.each(["invitation", "email_change"] as const)(
    "composes %s with its current address and locale",
    async (purpose) => {
      await suite.db.run(
        sql`update persons set status=${purpose === "invitation" ? "pending" : "active"}, pending_email='changed@example.test', pending_email_folded = 'changed@example.test',locale='es-ES' where id=${personId}`,
      );
      deps.owners = [
        accountActionMail({
          keyRing,
          emailChangeUrl: "https://box.test/",
          venueLocale: "en-GB",
          readTimeZone: async () => "Europe/Madrid",
          readPrivacyNoticeUrl: async () => "https://box.test/privacy",
        }),
      ];
      await queue(purpose);
      await runMailPass(deps);
      expect(connections).toEqual(["smtp://mail.test"]);
      expect(messages).toHaveLength(1);
      expect(messages[0]).toContain("https://box.test/privacy");
      expect(messages[0]).toContain(ACCOUNT_EMAIL_WORDS.es.hello("Recipient"));
      expect(messages[0]).toContain(
        purpose === "invitation"
          ? ACCOUNT_EMAIL_WORDS.es.invitationEntry("https://box.test/")
          : "\nhttps://box.test/profile\n",
      );
      expect(
        suite.db.get<{ recipient: string }>(sql`select recipient from outgoing_mail`)?.recipient,
      ).toBe(purpose === "email_change" ? "changed@example.test" : "person@example.test");
    },
  );
});
