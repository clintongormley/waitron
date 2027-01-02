import { bookingMailKinds } from "@waitron/db";
import { decimal } from "@waitron/shared";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { cloudNoticeLabel, sendCloudEmail, sendCloudMailRetry } from "./cloud-email.js";
import { createCloudConnection } from "./cloud-client.js";
import type { SavedCloudState } from "./cloud-client-types.js";

const grant = () => ({
  id: randomUUID(),
  revision: 1,
  expiresAt: new Date(Date.now() + 3600000).toISOString(),
  enabled: true,
});

it.each([
  "Mar\u00eda-Jos\u00e9 O'Neill",
  "\u0645\u062d\u0645\u062f \u0639\u0644\u064a",
  "\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645",
  "Chef \u{1f469}\u200d\u{1f373}",
  "Bea \u2764\ufe0f",
])("keeps the ordinary name %s in a notice", (name) => {
  expect(cloudNoticeLabel(name)).toBe(name);
});

it("cuts a notice name to 80 characters after cleaning it", () => {
  const name = "E".repeat(79) + "\u{1f37d}";
  expect(cloudNoticeLabel("\u202e\n" + name + "more")).toBe(name);
  const cook = "E".repeat(78) + "\u{1f469}";
  expect(cloudNoticeLabel(cook + "\u200d\u{1f373}")).toBe(cook);
});

it("does not ask Cloud for delivery failures while paid mail is off", async () => {
  const f = await installationFixture(undefined, {
    emailConfiguration: true,
    paidMailFailures: true,
  });
  try {
    f.patch({ emailRelay: { version: 1, grant: grant() } });
    await f.client.refresh();
    const before = f.requests.length;
    expect(await f.client.paidMailFailures()).toBeNull();
    expect(f.requests).toHaveLength(before);
  } finally {
    await f.close();
  }
});

it("shares the signed paid failure read across callers for one minute", async () => {
  const f = await installationFixture(undefined, {
    emailConfiguration: true,
    paidMailFailures: true,
  });
  f.patch({ emailRelay: { version: 1, grant: { ...grant(), paid: true } } });
  await f.client.refresh();
  const began = Date.now();
  vi.setSystemTime(began);
  try {
    // Reply shape from Cloud's installations.test.ts at fa5946ef97.
    const entries = [
      {
        messageId: randomUUID(),
        class: "invoice",
        failedAt: new Date(began - 120_000).toISOString(),
        reason: "complaint",
      },
      {
        messageId: randomUUID(),
        class: "invoice",
        failedAt: new Date(began - 180_000).toISOString(),
        reason: "hard_bounce",
      },
      ...[...bookingMailKinds, "shift_swap"].map((kind) => ({
        messageId: randomUUID(),
        class: kind,
        failedAt: new Date(began - 240_000).toISOString(),
        reason: "hard_bounce",
      })),
    ];
    f.patch({
      emailRelay: {
        version: 1,
        grant: null,
        paidFailures: { entries, olderCount: 3, typedRetry: true },
      },
    });
    const read = () => f.client.paidMailFailures();
    const before = f.requests.length;
    expect(await Promise.all([read(), read()])).toEqual([
      { entries, olderCount: 3, typedRetry: true },
      { entries, olderCount: 3, typedRetry: true },
    ]);
    expect(
      f.requests
        .slice(before)
        .filter((request) => request[2] === "configuration")
        .map((request) => request[7]),
    ).toEqual(['{"servicesVersion":2,"paidMailFailures":true}']);
    f.patch({ emailRelay: { version: 1, grant: null } });
    expect(await read()).toEqual({ entries, olderCount: 3, typedRetry: true });
    vi.setSystemTime(began + 60_001);
    expect(await read()).toBeNull();
    f.patch({
      emailRelay: {
        version: 1,
        grant: null,
        paidFailures: { entries: [{ ...entries[0], messageId: "not-an-id" }], olderCount: 0 },
      },
    });
    vi.setSystemTime(began + 120_002);
    await expect(read()).rejects.toMatchObject({ code: "cloud.unavailable" });
  } finally {
    vi.useRealTimers();
    await f.close();
  }
});

it.each([
  ["", 200, "resumed"],
  ["conflict", 400, "changed"],
  ["permission_denied", 403, "changed"],
] as const)(
  "refreshes the paid pause after a signed resume reply (%s %s)",
  async (code, status, result) => {
    const pauseId = randomUUID();
    const pause = { pauseId, operatorRequired: false };
    const feed = { entries: [], olderCount: 0 };
    const authority = { ...grant(), paid: true };
    const f = await installationFixture(undefined, {
      emailConfiguration: true,
      paidMailFailures: true,
      resumePaidMail: pauseId,
    });
    try {
      const emailRelay = { version: 1, grant: authority, paidFailures: feed };
      f.patch({ emailRelay: { ...emailRelay, paidPause: pause } });
      await f.client.refresh();
      expect(await f.client.paidMailFailures()).toEqual({ ...feed, pause });
      const before = f.requests.at(-1)!;
      if (code) f.fail(code, status);
      expect(await f.client.resumePaidMail(pauseId)).toEqual({ status: result });
      const request = f.requests.at(-1)!;
      expect(request[4]).not.toBe(before[4]);
      expect(request[7]).toBe(`{"servicesVersion":2,"resumePaidMail":"${pauseId}"}`);
      f.fail("");
      const refreshedGrant = code === "permission_denied" ? null : authority;
      f.patch({ emailRelay: { ...emailRelay, grant: refreshedGrant } });
      const count = f.requests.length;
      expect(await f.client.paidMailFailures()).toEqual(feed);
      expect(f.requests.slice(count).map((v) => v[2])).toEqual(["configuration"]);
    } finally {
      await f.close();
    }
  },
);

it("offers sign-in codes only while the current relay supports them, without a network read", async () => {
  const f = await installationFixture(undefined, { emailConfiguration: true });
  try {
    const ordinary = { ...grant(), paid: true };
    const codes = { ...ordinary, signInCode: true };
    for (const [answer, refresh, available] of [
      [ordinary, true, false],
      [codes, true, true],
      [ordinary, false, false],
      [codes, false, true],
      [{ ...codes, enabled: false }, true, false],
    ] as const) {
      f.patch({ emailRelay: { version: 1, grant: answer } });
      if (refresh) await f.client.refresh();
      else await f.client.emailRelay();
      const before = f.requests.length;
      const restarted = createCloudConnection(f.options);
      expect(await restarted.emailRelayEnabled("sign_in")).toBe(available);
      expect(f.requests).toHaveLength(before);
    }
  } finally {
    await f.close();
  }
});

it("learns from the refresh of a live box whether Cloud sends its emails", async () => {
  const f = await installationFixture(undefined, {
    emailConfiguration: true,
    environment: "production",
  });
  try {
    const on = { ...grant(), paid: true };
    for (const [answer, sends] of [
      [on, true],
      [{ ...on, enabled: false }, false],
      [on, true],
      [null, false],
    ] as const) {
      f.patch({ emailRelay: { version: 1, grant: answer } });
      await f.client.refresh();
      expect(await f.client.emailRelayEnabled()).toBe(sends);
      expect(await f.client.paidEmailRelayEnabled()).toBe(sends);
    }
    f.patch({ emailRelay: { version: 1, grant: grant() } });
    expect(await f.client.emailRelay()).not.toBeNull();
    expect(await f.client.emailRelayEnabled()).toBe(true);
    expect(await f.client.paidEmailRelayEnabled()).toBe(false);
  } finally {
    await f.close();
  }
});

it("keeps SMTP for a paired box that never relayed, then remembers enabled across restart", async () => {
  const f = await installationFixture(undefined, { emailConfiguration: true });
  try {
    f.patch({ emailRelay: { version: 1, grant: null } });
    expect(await f.client.emailRelay()).toBeNull();
    f.offline();
    expect(await f.client.emailRelay()).toBeNull();
    f.online();
    const authority = grant();
    f.patch({ emailRelay: { version: 1, grant: authority } });
    expect(await f.client.emailRelay()).toEqual(authority);
    const restarted = createCloudConnection(f.options);
    f.patch({ emailRelay: { version: 1, grant: null } });
    await expect(restarted.emailRelay()).rejects.toMatchObject({ code: "cloud.unavailable" });
    f.patch({
      emailRelay: { version: 1, grant: { ...authority, expiresAt: new Date(0).toISOString() } },
    });
    await expect(restarted.emailRelay()).rejects.toMatchObject({ code: "cloud.unavailable" });
    f.patch({ emailRelay: { version: 1, grant: { ...authority, enabled: false } } });
    expect(await restarted.emailRelay()).toBeNull();
    f.offline();
    expect(await createCloudConnection(f.options).emailRelay()).toBeNull();
  } finally {
    await f.close();
  }
});

it.each([
  { enabled: false, consent: true, via: "lookup" },
  { enabled: true, consent: false, via: "lookup" },
  { enabled: true, consent: false, via: "refresh" },
])("clears the saved paid grant on downgrade to %j", async ({ enabled, consent, via }) => {
  const f = await installationFixture(undefined, { emailConfiguration: true });
  try {
    const authority = grant();
    // Cloud installations.test.ts at a3fd617fc1, with a future grant expiry.
    f.patch({
      emailRelay: {
        version: 1,
        grant: { ...authority, paid: true },
        consent: true,
        sender: { address: "relay@example.test", name: "Waitron", replyTo: null },
      },
    });
    await f.client.refresh();
    const file = join(f.stateDir, "cloud/connection.json");
    expect(JSON.parse(await readFile(file, "utf8")).paidEmailRelayEnabled).toBe(true);
    const restarted = createCloudConnection(f.options);
    expect(await restarted.paidEmailRelayEnabled()).toBe(true);
    expect(await restarted.emailRelayEnabled()).toBe(true);
    f.patch({
      emailRelay: { version: 1, grant: { ...authority, enabled }, consent, sender: null },
    });
    if (via === "refresh") {
      await restarted.refresh();
    } else {
      expect(await restarted.emailRelay()).toEqual(enabled ? authority : null);
      expect(await restarted.emailRelayEnabled()).toBe(enabled);
    }
    expect(await restarted.paidEmailRelayEnabled()).toBe(false);
  } finally {
    await f.close();
  }
});

it("restores SMTP after a confirmed local pairing revoke", async () => {
  const f = await installationFixture(undefined, { emailConfiguration: true });
  try {
    f.patch({ emailRelay: { version: 1, grant: { ...grant(), paid: true } } });
    await f.client.emailRelay();
    await f.client.revoke(async () => {});
    const saved = JSON.parse(await readFile(join(f.stateDir, "cloud/connection.json"), "utf8"));
    expect(saved.paidEmailRelayEnabled).toBe(false);
    expect(await createCloudConnection(f.options).emailRelay()).toBeNull();
  } finally {
    await f.close();
  }
});

it("turns on by its own refresh when Cloud answers off until the box states its address", async () => {
  const managementOrigin = "https://waitron.local:3000";
  const f = await installationFixture(undefined, { emailConfiguration: true, managementOrigin });
  try {
    const stated = JSON.stringify({ servicesVersion: 2, managementOrigin });
    f.delay(async () => {
      const enabled = f.requests.some((request) => request[7] === stated);
      f.patch({
        emailRelay: {
          version: 1,
          grant: { ...grant(), enabled, ...(enabled && { paid: true }) },
        },
      });
    });
    await f.client.refresh();
    expect(await f.client.emailRelayEnabled()).toBe(true);
    expect(await f.client.paidEmailRelayEnabled()).toBe(true);
  } finally {
    await f.close();
  }
});

it("repeats a saved refresh unchanged after a restart, then states the new address", async () => {
  const managementOrigin = "https://waitron.local:3000";
  const f = await installationFixture(undefined, { managementOrigin });
  try {
    await f.client.refresh();
    f.lose();
    const old = "https://old-box.local:3000";
    const before = createCloudConnection({ ...f.options, managementOrigin: old });
    await expect(before.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
    const lost = f.requests.at(-1)!;
    const restarted = f.requests.length;
    await createCloudConnection(f.options).refresh();
    const sent = f.requests.slice(restarted).map((request) => [request[4], request[7]]);
    expect(sent).toEqual([
      [lost[4], '{"servicesVersion":2,"managementOrigin":"https://old-box.local:3000"}'],
      [expect.any(String), '{"servicesVersion":2,"managementOrigin":"https://waitron.local:3000"}'],
    ]);
    expect(sent[1]![0]).not.toBe(lost[4]);
  } finally {
    await f.close();
  }
});

it("states the management origin on the grant lookup and on the regular refresh", async () => {
  const f = await installationFixture(undefined, {
    emailConfiguration: true,
    managementOrigin: "https://waitron.local:3000",
  });
  try {
    f.patch({ emailRelay: { version: 1, grant: grant() } });
    await f.client.emailRelay();
    expect(f.requests.at(-1)?.[7]).toBe(
      '{"servicesVersion":2,"managementOrigin":"https://waitron.local:3000"}',
    );
    await f.client.refresh();
    expect(f.requests.at(-1)?.[7]).toBe(
      '{"servicesVersion":2,"managementOrigin":"https://waitron.local:3000"}',
    );
  } finally {
    await f.close();
  }
});

it("reads fresh email authority over configuration and uses only explicit off for SMTP", async () => {
  const f = await installationFixture(undefined, { emailConfiguration: true });
  try {
    const authority = grant();
    f.patch({ emailRelay: { version: 1, grant: authority } });
    expect(await f.client.emailRelay()).not.toBeNull();
    expect(f.requests.at(-1)?.[2]).toBe("configuration");
    expect(f.requests.at(-1)?.[7]).toBe('{"servicesVersion":2}');
    f.patch({ emailRelay: { version: 1, grant: { ...authority, enabled: false } } });
    expect(await f.client.emailRelay()).toBeNull();
    f.patch({ emailRelay: { version: 1, grant: authority } });
    await f.client.emailRelay();
    for (const hint of [
      undefined,
      { version: 1, grant: null },
      { version: 2, grant: authority },
      { version: 1, grant: { ...authority, expiresAt: new Date(0).toISOString() } },
      { version: 1, grant: { ...authority, revision: 0 } },
      { version: 1, grant: { ...authority, enabled: "false" } },
      { version: 1, grant: { ...authority, id: "other" } },
    ]) {
      f.patch({ emailRelay: hint });
      await expect(f.client.emailRelay()).rejects.toMatchObject({ code: "cloud.unavailable" });
    }
    f.offline();
    await expect(f.client.emailRelay()).rejects.toMatchObject({ code: "cloud.unavailable" });
  } finally {
    await f.close();
  }
});

it("keeps unpaired installations on SMTP and refuses a revoked paired relay", async () => {
  const f = await installationFixture(undefined, { emailConfiguration: true });
  try {
    f.patch({ emailRelay: { version: 1, grant: { ...grant(), paid: true } } });
    await f.client.emailRelay();
    f.revoke();
    await expect(f.client.emailRelay()).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect(await f.client.paidEmailRelayEnabled()).toBe(false);
    const unpaired = createCloudConnection({ ...f.options, readVenueId: async () => null });
    expect(await unpaired.emailRelay()).toBeNull();
  } finally {
    await f.close();
  }
});

it.each(["invalid_proof", "revoked", "revoked_reply"] as const)(
  "retains shared configuration handling for %s",
  async (failure) => {
    const f = await installationFixture(undefined, { emailConfiguration: true });
    try {
      f.patch({ emailRelay: { version: 1, grant: grant() } });
      await f.client.emailRelay();
      if (failure === "revoked_reply")
        f.patch({
          revokedAt: new Date().toISOString(),
          emailRelay: { version: 1, grant: grant() },
        });
      else f.fail(failure, failure === "invalid_proof" ? 401 : 403);
      await expect(f.client.emailRelay()).rejects.toMatchObject({ code: "cloud.unavailable" });
      const saved = JSON.parse(await readFile(join(f.stateDir, "cloud/connection.json"), "utf8"));
      if (failure === "invalid_proof") {
        expect(saved.lifecycle).not.toHaveProperty("lease");
        f.fail("");
        await f.client.emailRelay();
        expect(f.requests.slice(-2).map((v) => v[2])).toEqual(["renew", "configuration"]);
      } else expect(saved.lifecycle.revoked).toBe(true);
    } finally {
      await f.close();
    }
  },
);

it("does not hold the shared Cloud turn during the grant network read", async () => {
  const f = await installationFixture(undefined, { emailConfiguration: true });
  let release = () => {},
    entered = () => {};
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  let pending: Promise<unknown> | undefined;
  try {
    f.patch({ emailRelay: { version: 1, grant: grant() } });
    await f.client.emailRelay();
    let first = true;
    f.delay(async () => {
      if (first) {
        first = false;
        entered();
        await hold;
      }
    });
    pending = f.client.emailRelay();
    await started;
    const refreshError = await f.client.refresh().then(
      () => null,
      (e) => e.code,
    );
    release();
    await pending;
    expect(refreshError).toBeNull();
  } finally {
    release();
    await pending?.catch(() => {});
    await f.close();
  }
});

const message = () => ({
  class: "password_reset" as const,
  recipient: "person@example.test",
  displayName: "Recipient",
  locale: "en-GB",
  timeZone: "Europe/Madrid",
  expiresAt: new Date(Date.now() + 600000).toISOString(),
  code: "012345",
});

async function assertSignedEmail(purpose: "pin_recovery" | undefined) {
  const id = randomUUID(),
    payload = { ...message(), ...(purpose === undefined ? {} : { purpose }) },
    authority = grant();
  const f = await installationFixture(undefined, {
    emailConfiguration: true,
    email: async (v, _s, req, res) => {
      expect(req.url).toBe(
        v[2] === "email-submit"
          ? "/v1/installations/email/submit"
          : "/v1/installations/email/status",
      );
      expect(v[6]).toContain("payload");
      if (v[2] === "email-submit") {
        expect(v[4]).toBe(id);
        expect(JSON.parse(String(v[7]))).toEqual({
          version: 1,
          messageId: id,
          grantId: authority.id,
          grantRevision: 1,
          ...payload,
        });
      } else {
        expect(v[4]).not.toBe(id);
        expect(JSON.parse(String(v[7]))).toEqual({ version: 1, messageId: id });
      }
      res.end(
        JSON.stringify({
          version: 1,
          messageId: id,
          state: v[2] === "email-submit" ? "queued" : "accepted",
          statusRevision: v[2] === "email-submit" ? 1 : 2,
          expiresAt: payload.expiresAt,
          reason: null,
        }),
      );
    },
  });
  try {
    expect(await f.client.sendEmail(authority, id, payload)).toEqual({ status: "sent" });
    expect(await readFile(join(f.stateDir, "cloud/connection.json"), "utf8")).not.toContain(
      payload.code,
    );
    expect(f.requests.filter((v) => String(v[2]).startsWith("email-")).map((v) => v[2])).toEqual([
      "email-submit",
      "email-status",
    ]);
  } finally {
    await f.close();
  }
}

it.each([[undefined], ["pin_recovery"]] as const)(
  "signs one structured message and polls with a separate status id (%s)",
  assertSignedEmail,
);

it("submits a Dashboard sign-in code only to an enabled relay advertising support", async () => {
  const payload = {
    ...message(),
    purpose: "sign_in" as const,
    dashboardOrigin: "https://staff.example.org",
  };
  const id = randomUUID();
  const f = await installationFixture(undefined, {
    emailConfiguration: true,
    email: async (_v, _s, _req, res) => {
      res.end(
        JSON.stringify({
          version: 1,
          messageId: id,
          statusRevision: 1,
          state: "accepted",
          expiresAt: payload.expiresAt,
        }),
      );
    },
  });
  try {
    const authority = grant();
    const supported = { ...authority, signInCode: true };
    const submits = () => f.requests.filter((v) => v[2] === "email-submit");
    for (const unavailable of [authority, { ...supported, enabled: false }]) {
      expect.soft(await f.client.sendEmail(unavailable, id, payload)).toMatchObject({
        status: "rejected",
        failureCode: "mail.relay_refused",
      });
    }
    expect.soft(submits()).toHaveLength(0);
    expect(await f.client.sendEmail(supported, id, payload)).toEqual({ status: "sent" });
    expect(submits()).toHaveLength(1);
    expect(JSON.parse(String(submits()[0]![7]))).toMatchObject(payload);
  } finally {
    await f.close();
  }
});

it.each([sendCloudEmail, sendCloudMailRetry])(
  "checks collection support and paid access on %s",
  async (send) => {
    const f = await installationFixture(undefined, {
      email: async (_v, _saved, _req, res) => {
        res.end("{}");
      },
    });
    try {
      const submits = () => f.requests.filter((request) => request[2] === "email-submit");
      const payload = {
        class: "collection_ready" as const,
        recipient: "guest@example.org",
        displayName: "Bistro",
        locale: "en",
        timeZone: "Europe/Madrid",
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
        facts: { orderNumber: 42 },
      };
      await f.client.refresh();
      const saved = JSON.parse(
        await readFile(join(f.stateDir, "cloud/connection.json"), "utf8"),
      ) as SavedCloudState;
      const paid = { ...grant(), paid: true };
      const supported = { ...paid, collectionMail: true };
      await send(saved, { ...supported, paid: false }, randomUUID(), payload);
      expect(submits()).toHaveLength(0);
      await send(saved, paid, randomUUID(), payload);
      expect.soft(submits()).toHaveLength(0);
      await send(saved, supported, randomUUID(), payload);
      const orderUrl = "https://lunch.example.org/_order/o/private";
      const invoice = {
        ...payload,
        class: "invoice" as const,
        facts: {
          invoiceNumber: "F/1",
          invoiceType: "F1",
          total: "12.00",
          duplicate: false,
          orderUrl,
        },
        pdf: { filename: "F-1.pdf", bytes: Buffer.from("%PDF-1.7") },
      };
      await send(saved, paid, randomUUID(), invoice);
      await send(saved, supported, randomUUID(), invoice);
      const bodies = submits().map((v) => JSON.parse(String(v[7])));
      expect.soft(bodies.at(-2).facts).not.toHaveProperty("orderUrl");
      expect(bodies).toMatchObject([
        { class: "collection_ready", facts: { orderNumber: 42 } },
        { class: "invoice", facts: { invoiceNumber: "F/1" }, attachment: { filename: "F-1.pdf" } },
        { class: "invoice", facts: { orderUrl } },
      ]);
    } finally {
      await f.close();
    }
  },
);

it.each([sendCloudEmail, sendCloudMailRetry])(
  "sends a booking's email only once Cloud says it takes them, on %s",
  async (send) => {
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + 3600000).toISOString();
    const f = await installationFixture(undefined, {
      email: async (_v, _saved, _req, res) => {
        res.end(
          JSON.stringify({
            version: 1,
            messageId: id,
            state: "accepted",
            statusRevision: 1,
            expiresAt,
          }),
        );
      },
    });
    try {
      const submits = () => f.requests.filter((request) => request[2] === "email-submit");
      await f.client.refresh();
      const saved = JSON.parse(
        await readFile(join(f.stateDir, "cloud/connection.json"), "utf8"),
      ) as SavedCloudState;
      const booking = {
        displayName: "Casa Delgado",
        locale: "es",
        timeZone: "Europe/Madrid",
        expiresAt,
        recipient: "guest@example.org",
        facts: {
          businessDay: "2027-01-12",
          arrival: "2027-01-12T20:00:00.000Z",
          until: "2027-01-12T22:00:00.000Z",
          party: 4,
          holdMinutes: 15,
          guestName: "Laura Vega",
          area: "Terrace",
          venueAddress: "Calle Mayor 1, 28013 Madrid",
          venuePhone: "+34 910 000 000",
          message: "Sorry & thanks",
        },
      };
      const declined = { ...booking, class: "booking_declined" as const };
      const paid = { ...grant(), paid: true, collectionMail: true };
      const before = f.requests.length;
      for (const kind of bookingMailKinds)
        for (const refusing of [paid, { ...paid, bookingMail: true, paid: false }])
          expect(await send(saved, refusing, randomUUID(), { ...booking, class: kind })).toEqual(
            send === sendCloudEmail
              ? { status: "rejected", failureCode: "mail.relay_refused", serverRefused: true }
              : { status: "refused" },
          );
      expect(f.requests).toHaveLength(before);
      await send(saved, { ...paid, bookingMail: true }, id, declined);
      expect(submits().map((request) => JSON.parse(String(request[7])))).toEqual([
        {
          version: 2,
          messageId: id,
          grantId: paid.id,
          grantRevision: 1,
          ...declined,
          ...(send === sendCloudMailRetry && { typedRetry: true }),
        },
      ]);
    } finally {
      await f.close();
    }
  },
);

it("submits a signed 1 MiB invoice PDF and refuses a larger PDF before sending", async () => {
  const id = randomUUID();
  const authority = { ...grant(), paid: true };
  const pdf = Buffer.alloc(1024 * 1024, 7);
  const payload = {
    class: "invoice" as const,
    recipient: "customer@example.test",
    displayName: "Corner Bistro",
    locale: "en-GB",
    timeZone: "Europe/Madrid",
    expiresAt: new Date(Date.now() + 1800000).toISOString(),
    facts: { invoiceNumber: "F/1", invoiceType: "F1", total: "12.00", duplicate: true },
    pdf: { filename: "F-1.pdf", bytes: pdf },
  };
  let lastLogo: unknown;
  const submit = vi.fn();
  const f = await installationFixture(undefined, {
    email: async (v, _saved, _req, res, sent) => {
      lastLogo = Reflect.get(sent, "logo");
      submit(JSON.parse(String(v[7])), sent.attachment, Buffer.byteLength(JSON.stringify(sent)));
      res.end(
        JSON.stringify({
          version: 1,
          messageId: JSON.parse(String(v[7])).messageId,
          state: "accepted",
          statusRevision: 1,
          expiresAt: payload.expiresAt,
          reason: null,
        }),
      );
    },
  });
  try {
    expect(await f.client.sendEmail(authority, id, payload)).toEqual({ status: "sent" });
    expect(submit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        version: 2,
        class: "invoice",
        facts: payload.facts,
        attachment: {
          filename: "F-1.pdf",
          contentType: "application/pdf",
          length: pdf.length,
          sha256: createHash("sha256").update(pdf).digest("hex"),
        },
      }),
      pdf.toString("base64"),
      expect.any(Number),
    );
    expect(submit.mock.calls[0]![2]).toBeLessThanOrEqual(1536 * 1024);
    const oversize = { ...payload, pdf: { ...payload.pdf, bytes: Buffer.alloc(pdf.length + 1) } };
    expect(await f.client.sendEmail(authority, randomUUID(), oversize)).toMatchObject({
      status: "rejected",
    });
    expect(await f.client.sendEmail(grant(), randomUUID(), payload)).toMatchObject({
      status: "rejected",
    });
    expect(
      await f.client.sendEmail({ ...authority, enabled: false }, randomUUID(), payload),
    ).toMatchObject({ status: "rejected" });
    const bankChanged = {
      ...downloadNotice,
      expiresAt: payload.expiresAt,
      facts: {
        code: "venue.bank_account_changed" as const,
        changedAt: "2026-11-09T11:30:00.000Z",
        changedAtOffset: 60,
        editorName: "Bea",
        previousAccount: null,
        newAccount: "ES••••1234",
      },
    };
    expect(await f.client.sendEmail(grant(), randomUUID(), bankChanged)).toMatchObject({
      status: "rejected",
      failureCode: "mail.relay_refused",
    });
    expect(submit).toHaveBeenCalledOnce();
    const logo = Buffer.alloc(98304, 7);
    const privacy = {
      privacyEmail: "privacy@example.test",
      privacyNoticeUrl: null,
      taxRecord: true,
    };
    const branded = { ...authority, invoiceBranding: true };
    async function deliver(
      auth: typeof authority,
      issuerName: string,
      image = logo,
      number = "F/1",
    ) {
      const invoice = {
        ...payload,
        facts: { ...payload.facts, invoiceNumber: number, privacy },
        pdf: { ...payload.pdf, issuerName, logo: image },
      };
      expect(await f.client.sendEmail(auth, randomUUID(), invoice)).toEqual({ status: "sent" });
      const [body, bytes] = submit.mock.lastCall!;
      expect(bytes).toBe(pdf.toString("base64"));
      return { privacy: body.facts.privacy, proof: body.logo, bytes: lastLogo };
    }
    const named = { ...privacy, issuerName: "Original Ltd" };
    expect(await deliver(branded, named.issuerName)).toEqual({
      privacy: named,
      proof: { length: logo.length, sha256: createHash("sha256").update(logo).digest("hex") },
      bytes: logo.toString("base64"),
    });
    expect(
      await f.client.sendEmail(branded, randomUUID(), {
        ...payload,
        facts: { ...payload.facts, invoiceNumber: "X".repeat(4096) },
      }),
    ).toMatchObject({ status: "rejected" });
    const room = 4096 - Buffer.byteLength(JSON.stringify(submit.mock.lastCall![0])) + 3;
    expect(await deliver(branded, named.issuerName, logo, "X".repeat(room + 1))).toEqual({
      privacy: named,
    });
    expect(await deliver(branded, "Y".repeat(200), logo, "X".repeat(room + 1))).toEqual({
      privacy,
    });
    const saved = JSON.parse(await readFile(join(f.stateDir, "cloud/connection.json"), "utf8"));
    saved.lifecycle.lease.payload = "x".repeat(35000);
    expect(
      await sendCloudEmail(saved, branded, randomUUID(), {
        ...payload,
        facts: { ...payload.facts, privacy },
        pdf: { ...payload.pdf, logo, issuerName: named.issuerName },
      }),
    ).toEqual({ status: "sent" });
    expect(lastLogo).toBeUndefined();
    expect(submit.mock.lastCall![0].facts.privacy).toEqual(named);
    expect(await deliver(authority, named.issuerName)).toEqual({ privacy });
    expect(await deliver(branded, named.issuerName, Buffer.alloc(98305))).toEqual({
      privacy: named,
    });
    const longest = "X".repeat(200);
    expect((await deliver(branded, longest)).privacy.issuerName).toBe(longest);
    for (const invalid of ["Bad\nName", "A <B>", "A\u00adB", "X".repeat(201)]) {
      expect(await deliver(branded, invalid)).toEqual({ privacy });
    }
    expect(await deliver(branded, named.issuerName, Buffer.alloc(0))).toEqual({ privacy: named });
  } finally {
    await f.close();
  }
});

it("submits only the signed daily report totals and dated link", async () => {
  const id = randomUUID();
  const authority = { ...grant(), paid: true };
  const zero = decimal("0.00");
  const total = decimal("1200.00");
  const payload = {
    class: "daily_report" as const,
    recipient: "manager@example.test",
    displayName: "Corner Bistro",
    locale: "en-GB",
    timeZone: "Europe/Madrid",
    expiresAt: new Date(Date.now() + 1800000).toISOString(),
    facts: {
      businessDay: "2026-11-29",
      salesUrl: "https://box.test/sales/daily-report/2026-11-29",
      totals: {
        received: total,
        deferredPayments: zero,
        billsClosed: { count: 300, total: total },
        tips: zero,
        gross: total,
      },
    },
  };
  const submit = vi.fn();
  const refusals: number[] = [];
  const f = await installationFixture(undefined, {
    email: async (v, _saved, _req, res, sent) => {
      submit(JSON.parse(String(v[7])), sent.report);
      const refusal = refusals.shift();
      if (refusal) {
        res.statusCode = refusal;
        res.end('{"error":"invalid_message"}');
        return;
      }
      res.end(
        JSON.stringify({
          version: 1,
          messageId: id,
          state: "accepted",
          statusRevision: 1,
          expiresAt: payload.expiresAt,
          reason: null,
        }),
      );
    },
  });
  try {
    expect(await f.client.sendEmail(authority, id, payload)).toEqual({ status: "sent" });
    expect(submit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        version: 2,
        class: "daily_report",
        facts: payload.facts,
      }),
      undefined,
    );
    expect(submit.mock.calls[0]![0]).not.toHaveProperty("report");
    const facts = { ...payload.facts, stuckOrders: { numbers: [12], more: 0 } };
    const report = { ...payload, facts };
    const supported = { ...authority, dailyReportStuckOrders: true };
    submit.mockClear();
    expect(await f.client.sendEmail(authority, id, report)).toEqual({ status: "sent" });
    expect(submit.mock.calls[0]![0].facts).toEqual(payload.facts);
    submit.mockClear();
    refusals.push(500);
    expect(await f.client.sendEmail(supported, id, report)).toEqual({
      status: "unknown",
      failureCode: "mail.relay_unknown",
    });
    expect(submit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ facts }), undefined);
    submit.mockClear();
    refusals.push(400);
    expect(await f.client.sendEmail(supported, id, report)).toEqual({ status: "sent" });
    expect(submit.mock.calls.map(([body]) => body)).toEqual([
      expect.objectContaining({ messageId: id, facts }),
      expect.objectContaining({ messageId: id, facts: payload.facts }),
    ]);
    const saved = JSON.parse(
      await readFile(join(f.stateDir, "cloud/connection.json"), "utf8"),
    ) as SavedCloudState;
    for (const send of [sendCloudEmail, sendCloudMailRetry]) {
      submit.mockClear();
      refusals.push(400, 400);
      const result = await send(saved, supported, randomUUID(), report);
      expect(submit).toHaveBeenCalledTimes(2);
      expect(result.status).toBe(send === sendCloudEmail ? "rejected" : "refused");
    }
  } finally {
    await f.close();
  }
});

const securityNotice = {
  class: "security_change" as const,
  recipient: "person@example.test",
  displayName: "Corner Bistro",
  locale: "en-GB",
  timeZone: "Europe/Madrid",
  facts: { change: "password_changed" as const, at: "2026-11-13T12:00:00.000Z" },
};

const downloadNotice = {
  ...securityNotice,
  class: "box_alert" as const,
  facts: {
    code: "backup.downloaded" as const,
    editorName: "Bea",
    downloadedAt: "2026-11-09T11:30:00.000Z",
    downloadedAtOffset: 60,
  },
};

it.each([
  [false, securityNotice],
  [true, securityNotice],
  [false, downloadNotice],
])(
  "signs a v2 notice without the paid grant and reads v1 replies (clock stepped back: %s, case %#)",
  async (clockWentBack, unsent) => {
    const id = randomUUID();
    const authority = grant();
    const queuedAt = Date.now();
    const notice = {
      ...unsent,
      expiresAt: new Date(queuedAt + (clockWentBack ? 24 : 1) * 3600000).toISOString(),
    };
    const f = await installationFixture(undefined, {
      emailConfiguration: true,
      email: async (v, _saved, _req, res) => {
        const submitting = v[2] === "email-submit";
        const body = JSON.parse(String(v[7]));
        res.end(
          JSON.stringify({
            version: 1,
            messageId: id,
            state: submitting ? "queued" : "accepted",
            statusRevision: submitting ? 1 : 2,
            expiresAt: submitting ? body.expiresAt : notice.expiresAt,
            reason: null,
          }),
        );
      },
    });
    try {
      await f.client.refresh();
      const saved = JSON.parse(await readFile(join(f.stateDir, "cloud/connection.json"), "utf8"));
      const clock = clockWentBack
        ? vi.spyOn(Date, "now").mockReturnValueOnce(queuedAt - 3600000)
        : null;
      try {
        expect(await sendCloudEmail(saved, authority, id, notice)).toEqual({ status: "sent" });
      } finally {
        clock?.mockRestore();
      }
      const [submit, status] = f.requests.filter((v) => String(v[2]).startsWith("email-"));
      expect(submit![4]).toBe(id);
      if (clockWentBack) expect(Number(submit![5])).toBe(queuedAt - 3600000);
      expect(JSON.parse(String(submit![7]))).toEqual({
        version: 2,
        messageId: id,
        grantId: authority.id,
        grantRevision: 1,
        ...notice,
        expiresAt: clockWentBack
          ? new Date(queuedAt + 23 * 3600000).toISOString()
          : notice.expiresAt,
      });
      expect(status![4]).not.toBe(id);
      expect(JSON.parse(String(status![7]))).toEqual({ version: 1, messageId: id });
    } finally {
      await f.close();
    }
  },
);

it("records an explicit refusal when older Cloud refuses the v2 submission", async () => {
  const f = await installationFixture(undefined, {
    emailConfiguration: true,
    email: async (v, _saved, _req, res) => {
      const { version } = JSON.parse(String(v[7]));
      res.writeHead(version === 2 ? 400 : 500);
      res.end('{"error":"invalid_message"}');
    },
  });
  try {
    const notice = { ...securityNotice, expiresAt: message().expiresAt };
    expect(await f.client.sendEmail(grant(), randomUUID(), notice)).toEqual({
      status: "rejected",
      failureCode: "mail.relay_refused",
      serverRefused: true,
    });
    expect(f.requests.filter((v) => String(v[2]).startsWith("email-")).map((v) => v[2])).toEqual([
      "email-submit",
    ]);
  } finally {
    await f.close();
  }
});

it.each(["paid submit", "paid status", "free submit"] as const)(
  "classifies pause: %s",
  async (stage) => {
    const messageId = randomUUID();
    const expiresAt = message().expiresAt;
    const f = await installationFixture(undefined, {
      email: async (request, _saved, _req, res) => {
        if (stage !== "paid status") {
          res.writeHead(403);
          res.end('{"error":"paid_mail_paused"}');
          return;
        }
        const queued = request[2] === "email-submit";
        res.end(
          JSON.stringify({
            version: 1,
            messageId,
            state: queued ? "queued" : "cancelled",
            statusRevision: queued ? 1 : 2,
            expiresAt,
            reason: queued ? null : "paid_mail_paused",
          }),
        );
      },
    });
    try {
      const paid = stage !== "free submit";
      const notice = paid
        ? {
            ...securityNotice,
            class: "attendance_question" as const,
            expiresAt,
            facts: { businessDay: "2026-11-09", missing: "both" as const },
          }
        : message();
      expect(await f.client.sendEmail({ ...grant(), paid }, messageId, notice)).toEqual(
        paid ? { status: "paused" } : { status: "unknown", failureCode: "mail.relay_unknown" },
      );
      expect(f.requests.filter((v) => String(v[2]).startsWith("email-")).map((v) => v[2])).toEqual(
        stage === "paid status" ? ["email-submit", "email-status"] : ["email-submit"],
      );
    } finally {
      await f.close();
    }
  },
);

it.each([
  [201, null, { status: "queued" }],
  [409, "retry_blocked", { status: "blocked" }],
  [409, "provider_suppressed", { status: "blocked" }],
  [429, "retry_cooldown", { status: "cooldown", retryAfterSeconds: 86400 }, "86400"],
  [429, "retry_cooldown", { status: "refused" }],
  [429, "rate_limited", { status: "refused" }],
  [403, "paid_mail_paused", { status: "paused" }],
  [400, "invalid_input", { status: "refused" }],
  [408, "invalid_input", { status: "refused" }],
  [413, "invalid_input", { status: "refused" }],
  [429, "allowance_exhausted", { status: "allowance_exhausted" }],
  [503, "relay_unavailable", { status: "refused" }],
  [409, "message_conflict", { status: "unknown" }],
  [403, "unrecognised_reply", { status: "unknown" }],
  [500, "invalid_input", { status: "unknown" }],
] as const)(
  "reports a typed retry's first reply (%s %s)",
  async (status, error, expected, retryAfter?: string) => {
    const id = randomUUID();
    const sourceId = randomUUID();
    const authority = { ...grant(), paid: true };
    const payload = {
      class: "invoice" as const,
      recipient: "customer@example.test",
      displayName: "Corner Bistro",
      locale: "en-GB",
      timeZone: "Europe/Madrid",
      expiresAt: message().expiresAt,
      facts: { invoiceNumber: "F/1", invoiceType: "F1", total: "12.00", duplicate: true },
      pdf: { filename: "F-1.pdf", bytes: Buffer.from("%PDF-1.7") },
    };
    const f = await installationFixture(undefined, {
      emailConfiguration: true,
      paidMailFailures: true,
      email: async (v, _saved, _req, res, sent) => {
        res.writeHead(status, retryAfter ? { "retry-after": retryAfter } : {});
        res.end(
          JSON.stringify(
            error
              ? { error }
              : {
                  version: 1,
                  messageId: id,
                  state: v[2] === "email-submit" ? "queued" : "accepted",
                  statusRevision: 1,
                  expiresAt: payload.expiresAt,
                  reason: null,
                },
          ),
        );
        if (v[2] === "email-submit")
          expect(sent.attachment).toBe(payload.pdf.bytes.toString("base64"));
      },
    });
    try {
      f.patch({
        emailRelay: {
          version: 1,
          grant: authority,
          paidFailures: {
            entries: [
              {
                messageId: sourceId,
                class: "invoice",
                failedAt: new Date().toISOString(),
                reason: "hard_bounce",
              },
            ],
            olderCount: 0,
            typedRetry: true,
          },
        },
      });
      await f.client.refresh();
      expect(await f.client.openPaidMailRetry(randomUUID())).toBeNull();
      const retry = await f.client.openPaidMailRetry(sourceId);
      expect(retry?.entry).toMatchObject({ messageId: sourceId, class: "invoice" });
      expect(await retry!.send(id, payload)).toEqual(expected);
      const requests = f.requests.filter((v) => String(v[2]).startsWith("email-"));
      expect(requests.map((v) => v[2])).toEqual(["email-submit"]);
      expect(JSON.parse(String(requests[0]![7]))).toMatchObject({
        version: 2,
        messageId: id,
        grantId: authority.id,
        typedRetry: true,
      });
    } finally {
      await f.close();
    }
  },
);

it.each([
  ["accepted", null, "queued"],
  ["failed", null, "refused"],
  ["failed", "recipient_refused", "refused"],
  ["cancelled", "paid_mail_paused", "paused"],
  [null, null, "unknown"],
] as const)(
  "checks a typed attempt once when Cloud reports %s (%s)",
  async (state, reason, expected) => {
    const messageId = randomUUID();
    const f = await installationFixture(undefined, {
      email: async (_v, _saved, _req, res) => {
        if (state === null) res.writeHead(403);
        res.end(
          JSON.stringify(
            state === null
              ? { error: "grant_unavailable" }
              : {
                  version: 1,
                  messageId,
                  state,
                  statusRevision: 2,
                  expiresAt: message().expiresAt,
                  reason,
                },
          ),
        );
      },
    });
    try {
      expect(await f.client.checkPaidMailRetry?.(messageId)).toEqual({ status: expected });
      const requests = f.requests.filter((v) => String(v[2]).startsWith("email-"));
      expect(requests.map((v) => v[2])).toEqual(["email-status"]);
      expect(JSON.parse(String(requests[0]![7]))).toEqual({ version: 1, messageId });
    } finally {
      await f.close();
    }
  },
);

it.each([
  "refused",
  "allowance",
  "unavailable",
  "lost",
  "bad_identity",
  "bad_revision",
  "backwards_revision",
  "deadline",
])("does not resubmit after %s and distinguishes a definite refusal", async (failure) => {
  const id = randomUUID(),
    payload = message(),
    controller = new AbortController();
  const f = await installationFixture(undefined, {
    emailConfiguration: true,
    email: async (v, _s, req, res) => {
      if (failure === "refused" || failure === "allowance" || failure === "unavailable") {
        res.writeHead(failure === "unavailable" ? 503 : 429);
        res.end(
          JSON.stringify({
            error:
              failure === "refused"
                ? "rate_limited"
                : failure === "allowance"
                  ? "allowance_exhausted"
                  : "relay_unavailable",
          }),
        );
        return;
      }
      if (failure === "lost") {
        req.socket.destroy();
        return;
      }
      if (failure === "deadline" && v[2] === "email-status") controller.abort();
      res.end(
        JSON.stringify({
          version: 1,
          messageId: failure === "bad_identity" ? randomUUID() : id,
          state:
            failure === "backwards_revision" && v[2] === "email-status" ? "accepted" : "queued",
          statusRevision:
            failure === "bad_revision"
              ? 0
              : failure === "backwards_revision" && v[2] === "email-submit"
                ? 2
                : 1,
          expiresAt: payload.expiresAt,
          reason: null,
        }),
      );
    },
  });
  try {
    expect(await f.client.sendEmail(grant(), id, payload, controller.signal)).toEqual(
      failure === "allowance"
        ? { status: "rejected", failureCode: "mail.relay_allowance_exhausted", serverRefused: true }
        : failure === "refused" || failure === "unavailable"
          ? { status: "rejected", failureCode: "mail.relay_refused", serverRefused: true }
          : { status: "unknown", failureCode: "mail.relay_unknown" },
    );
    expect(f.requests.filter((v) => v[2] === "email-submit")).toHaveLength(1);
  } finally {
    await f.close();
  }
});

it("honours the relay wait before its first status read", async () => {
  const id = randomUUID(),
    payload = message();
  let submittedAt = 0;
  const f = await installationFixture(undefined, {
    emailConfiguration: true,
    email: async (v, _s, _req, res) => {
      if (v[2] === "email-submit") {
        submittedAt = Date.now();
        res.setHeader("retry-after", "1");
      } else if (Date.now() - submittedAt < 950) {
        res.writeHead(429);
        res.end('{"error":"rate_limited"}');
        return;
      }
      res.end(
        JSON.stringify({
          version: 1,
          messageId: id,
          state: v[2] === "email-submit" ? "queued" : "accepted",
          statusRevision: v[2] === "email-submit" ? 1 : 2,
          expiresAt: payload.expiresAt,
          reason: null,
        }),
      );
    },
  });
  try {
    expect(await f.client.sendEmail(grant(), id, payload)).toEqual({ status: "sent" });
  } finally {
    await f.close();
  }
});

it.each([
  ["recipient_refused", "mail.address_refused"],
  ["refused", "mail.relay_refused"],
  ["payload_unavailable", "mail.relay_refused"],
] as const)("records a status read failed for %s as %s", async (reason, failureCode) => {
  const id = randomUUID(),
    payload = message();
  const f = await installationFixture(undefined, {
    emailConfiguration: true,
    email: async (v, _s, _req, res) => {
      const submit = v[2] === "email-submit";
      res.end(
        JSON.stringify({
          version: 1,
          messageId: id,
          state: submit ? "queued" : "failed",
          statusRevision: submit ? 1 : 2,
          expiresAt: payload.expiresAt,
          reason: submit ? null : reason,
        }),
      );
    },
  });
  try {
    expect(await f.client.sendEmail(grant(), id, payload)).toEqual({
      status: "rejected",
      failureCode,
      serverRefused: true,
    });
    expect(f.requests.filter((v) => v[2] === "email-status")).toHaveLength(1);
  } finally {
    await f.close();
  }
});

it("retries a lease failure before submission instead of claiming uncertain delivery", async () => {
  let submits = 0;
  const f = await installationFixture(undefined, {
    emailConfiguration: true,
    email: async (_v, _s, _req, res) => {
      submits++;
      res.end("{}");
    },
  });
  try {
    const authority = grant();
    f.patch({ emailRelay: { version: 1, grant: authority } });
    await f.client.emailRelay();
    const file = join(f.stateDir, "cloud/connection.json");
    const saved = JSON.parse(await readFile(file, "utf8"));
    delete saved.lifecycle.lease;
    await writeFile(file, JSON.stringify(saved));
    f.offline();
    expect(await f.client.sendEmail(authority, randomUUID(), message())).toEqual({
      status: "rejected",
      failureCode: "mail.relay_refused",
      serverRefused: true,
    });
    expect(submits).toBe(0);
  } finally {
    await f.close();
  }
});

it.each(["revoked", "replaced"] as const)("sends for a live box until %s", async (end) => {
  const f = await installationFixture(undefined, {
    environment: "production",
    emailConfiguration: true,
    email: async (v, _s, _req, res) => {
      res.end(
        JSON.stringify({
          version: 1,
          messageId: v[4],
          state: "accepted",
          statusRevision: 1,
          expiresAt: new Date(Date.now() + 3600000).toISOString(),
          reason: null,
        }),
      );
    },
  });
  const submitted = () => f.requests.filter((v) => v[2] === "email-submit").length;
  const saved = async (): Promise<SavedCloudState> =>
    JSON.parse(await readFile(join(f.stateDir, "cloud/connection.json"), "utf8"));
  const refused = {
    status: "rejected",
    failureCode: "mail.relay_refused",
    serverRefused: true,
  };
  try {
    const authority = { ...grant(), paid: true };
    f.patch({ emailRelay: { version: 1, grant: { ...authority, enabled: false } } });
    expect(await f.client.emailRelay()).toBeNull();
    f.patch({ emailRelay: { version: 1, grant: authority } });
    expect(await f.client.emailRelay()).toEqual(authority);
    expect(await f.client.sendEmail(authority, randomUUID(), message())).toEqual({
      status: "sent",
    });
    expect(submitted()).toBe(1);
    if (end === "revoked") f.revoke();
    else f.replaceByLiveBox();
    await f.client.refresh();
    expect((await saved()).lifecycle).toMatchObject({ revoked: true });
    await expect(f.client.emailRelay()).rejects.toMatchObject({ code: "cloud.not_configured" });
    expect(await f.client.paidEmailRelayEnabled()).toBe(false);
    expect(await f.client.sendEmail(authority, randomUUID(), message())).toEqual(refused);
    expect(await sendCloudEmail(await saved(), authority, randomUUID(), message())).toEqual(
      refused,
    );
    expect(submitted()).toBe(1);
  } finally {
    await f.close();
  }
});

it("ends queued Cloud delivery within the mail claim even without a caller stop", async () => {
  const id = randomUUID(),
    payload = message();
  const f = await installationFixture(undefined, {
    emailConfiguration: true,
    email: async (_v, _s, _req, res) => {
      res.end(
        JSON.stringify({
          version: 1,
          messageId: id,
          state: "queued",
          statusRevision: 1,
          expiresAt: payload.expiresAt,
          reason: null,
        }),
      );
    },
  });
  try {
    expect(await f.client.sendEmail(grant(), id, payload)).toEqual({
      status: "unknown",
      failureCode: "mail.relay_unknown",
    });
    expect(f.requests.filter((v) => v[2] === "email-submit")).toHaveLength(1);
  } finally {
    await f.close();
  }
}, 45000);

it("submits all four shift notices only through the paid relay", async () => {
  const f = await installationFixture(undefined, {
    email: async (_v, _saved, _req, res) => {
      res.end("{}");
    },
  });
  try {
    const shift = { startsAt: "2027-01-03T18:00:00Z", endsAt: "2027-01-04T00:30:00Z", area: "Bar" };
    const returnShift = {
      startsAt: "2027-01-04T12:00:00Z",
      endsAt: "2027-01-04T15:00:00Z",
      area: null,
    };
    const paid = { ...grant(), paid: true };
    const submits = () => f.requests.filter((r) => r[2] === "email-submit");
    for (const kind of ["ask", "named", "cover", "swap"] as const) {
      const facts =
        kind === "swap" ? { kind, name: "Sam", shift, returnShift } : { kind, name: "Sam", shift };
      const notice = {
        class: "shift_swap" as const,
        recipient: "staff@example.org",
        displayName: "Bistro",
        locale: "en-GB",
        timeZone: "Europe/Madrid",
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
        facts,
      };
      const id = randomUUID();
      const before = submits().length;
      await f.client.sendEmail({ ...paid, paid: false }, id, notice);
      expect(submits()).toHaveLength(before);
      await f.client.sendEmail(paid, id, notice);
      expect(JSON.parse(String(submits().at(-1)?.[7]))).toEqual({
        version: 2,
        messageId: id,
        grantId: paid.id,
        grantRevision: paid.revision,
        ...notice,
      });
    }
  } finally {
    await f.close();
  }
});
