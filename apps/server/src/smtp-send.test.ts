import { describe, expect, it, vi } from "vitest";
import dns from "node:dns";
import { composeAccountEmail } from "./account-email.js";
import { attendanceReminderMessage } from "./attendance-email.js";
import { createTextEmailSender } from "./text-email.js";
import type { Socket } from "node:net";
import { sendSmtpMessage, statusAsBefore } from "./smtp-send.js";
import { smtpRig, smtpTestTls } from "./testing/smtp-settings-fixture.js";

const message = { to: "admin@example.test", subject: "Test subject", text: "Test body" };

describe("owned SMTP send", () => {
  it.each([
    ["accepted", { status: "sent" }],
    [
      "recipient-refused",
      {
        status: "rejected",
        reason: "email.test_refused",
        serverRefused: true,
        addressRefused: true,
      },
    ],
    ["data-refused", { status: "rejected", reason: "email.test_refused", serverRefused: true }],
    ["lost-ack", { status: "unknown", reason: "email.test_refused" }],
    ["silent", { status: "unknown", reason: "email.test_timeout" }],
  ] as const)(
    "closes the socket and reports %s without provider details",
    async (reply, expected) => {
      const rig = await smtpRig(reply, true);
      try {
        expect(
          await sendSmtpMessage(rig.config, message, {
            ca: smtpTestTls.caCertPem,
            timeoutMs: 2000,
          }),
        ).toEqual(expected);
        await rig.connectionClosed;
        expect(rig.sockets.size).toBe(0);
      } finally {
        await rig.close();
      }
    },
  );

  it("keeps an accepted send accepted if transport cleanup throws", async () => {
    let closed = false;
    expect(
      await sendSmtpMessage({ url: "smtp://localhost", from: "venue@example.test" }, message, {
        transport: {
          sendMail: async () => ({}),
          close: () => {
            closed = true;
            throw new Error("private-cleanup");
          },
        },
      }),
    ).toEqual({ status: "sent" });
    expect(closed).toBe(true);
  });

  it("uses the default deadline and consumes a late rejected send", async () => {
    vi.useFakeTimers();
    let reject!: (error: unknown) => void;
    let closed = false;
    const result = sendSmtpMessage(
      { url: "smtp://localhost", from: "venue@example.test" },
      message,
      {
        transport: {
          sendMail: () =>
            new Promise((_resolve, fail) => {
              reject = fail;
            }),
          close: () => {
            closed = true;
          },
        },
      },
    );
    let done = false;
    void result.then(() => {
      done = true;
    });
    try {
      await vi.advanceTimersByTimeAsync(29_999);
      expect(done).toBe(false);
      expect(closed).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await result).toEqual({ status: "unknown", reason: "email.test_timeout" });
      expect(closed).toBe(true);
      reject(new Error("late-provider-secret"));
      await vi.runAllTimersAsync();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([400, 599])(
    "keeps structured SMTP reply %s rejected independently of diagnostics",
    async (responseCode) => {
      expect(
        await sendSmtpMessage({ url: "smtp://localhost", from: "venue@example.test" }, message, {
          transport: {
            sendMail: async () => {
              throw { responseCode, code: "EAUTH", message: "secret-password" };
            },
            close() {},
          },
        }),
      ).toEqual({ status: "rejected", reason: "email.test_refused", serverRefused: true });
    },
  );
});

describe("SMTP wire diagnostics", () => {
  it.each([454, 502] as const)(
    "reports STARTTLS reply %s without sending credentials",
    async (starttls) => {
      const rig = await smtpRig("accepted", false, { starttls });
      try {
        const url = new URL(rig.config.url);
        url.username = "operator";
        url.password = "secret-smtp-password";
        url.searchParams.set("requireTLS", "true");
        expect(await sendSmtpMessage({ ...rig.config, url: url.href }, message)).toEqual({
          status: "rejected",
          serverRefused: true,
          reason: "email.test_starttls_refused",
        });
        expect(rig.authentications).toEqual([]);
        expect(rig.messages).toEqual([]);
        await rig.connectionClosed;
        expect(rig.sockets.size).toBe(0);
      } finally {
        await rig.close();
      }
    },
  );

  it("upgrades to trusted STARTTLS before authenticating and sending", async () => {
    const rig = await smtpRig("accepted", false, { starttls: true });
    try {
      const url = new URL(rig.config.url);
      url.username = "operator";
      url.password = "secret-smtp-password";
      url.searchParams.set("requireTLS", "true");
      expect(
        await sendSmtpMessage({ ...rig.config, url: url.href }, message, {
          ca: smtpTestTls.caCertPem,
        }),
      ).toEqual({ status: "sent" });
      expect(rig.authentications).toEqual(["\u0000operator\u0000secret-smtp-password"]);
      expect(rig.messages).toHaveLength(1);
      await rig.connectionClosed;
      expect(rig.sockets.size).toBe(0);
    } finally {
      await rig.close();
    }
  });

  it.each([
    ["login-refused", "operator", "email.test_login_refused"],
    ["login-required", "", "email.test_login_required"],
  ] as const)(
    "reports %s from the SMTP reply without provider text",
    async (reply, user, reason) => {
      const rig = await smtpRig(reply, true);
      try {
        const url = new URL(rig.config.url);
        url.username = user;
        url.password = user ? "secret-smtp-password" : "";
        expect(
          await sendSmtpMessage({ ...rig.config, url: url.href }, message, {
            ca: smtpTestTls.caCertPem,
          }),
        ).toEqual({ status: "rejected", reason, serverRefused: true });
        await rig.connectionClosed;
        expect(rig.sockets.size).toBe(0);
      } finally {
        await rig.close();
      }
    },
  );

  it("refuses an untrusted TLS chain despite insecure URL options", async () => {
    const rig = await smtpRig("accepted", true);
    try {
      expect(
        await sendSmtpMessage(
          {
            ...rig.config,
            url: rig.config.url + "?tls.rejectUnauthorized=false&logger=true&debug=true",
          },
          message,
        ),
      ).toEqual({
        status: "rejected",
        reason: "email.test_certificate_untrusted",
        serverRefused: false,
      });
      expect(rig.messages).toEqual([]);
      await rig.connectionClosed;
      expect(rig.sockets.size).toBe(0);
    } finally {
      await rig.close();
    }
  });

  it("checks the hostname even with a trusted fixture authority", async () => {
    const { smtpWrongHostTls } = await import("./testing/smtp-settings-fixture.js");
    const rig = await smtpRig("accepted", true, { wrongHostname: true });
    try {
      expect(
        await sendSmtpMessage(rig.config, message, { ca: smtpWrongHostTls.caCertPem }),
      ).toEqual({
        status: "rejected",
        reason: "email.test_certificate_untrusted",
        serverRefused: false,
      });
      expect(rig.messages).toEqual([]);
      await rig.connectionClosed;
      expect(rig.sockets.size).toBe(0);
    } finally {
      await rig.close();
    }
  });

  it("diagnoses implicit TLS against plaintext SMTP", async () => {
    const rig = await smtpRig("accepted");
    try {
      expect(
        await sendSmtpMessage(
          { ...rig.config, url: rig.config.url.replace("smtp:", "smtps:") },
          message,
        ),
      ).toEqual({ status: "rejected", reason: "email.test_tls_refused", serverRefused: false });
      expect(rig.messages).toEqual([]);
      await rig.connectionClosed;
      expect(rig.sockets.size).toBe(0);
    } finally {
      await rig.close();
    }
  });

  it("closes a connection that never sends its SMTP greeting", async () => {
    const rig = await smtpRig("no-greeting");
    try {
      expect(await sendSmtpMessage(rig.config, message, { timeoutMs: 100 })).toEqual({
        status: "rejected",
        serverRefused: false,
        reason: "email.test_timeout",
      });
      await rig.connectionClosed;
      expect(rig.sockets.size).toBe(0);
    } finally {
      await rig.close();
    }
  });

  it("reports a closed local port as refused", async () => {
    const rig = await smtpRig("accepted");
    await rig.close();
    expect(await sendSmtpMessage(rig.config, message, { timeoutMs: 2000 })).toEqual({
      status: "rejected",
      serverRefused: false,
      reason: "email.test_connection_refused",
    });
  });

  it("reports an invalid hostname as missing rather than a deadline", async () => {
    // A real resolver slower than the deadline would answer email.test_timeout instead.
    const lookup = vi.spyOn(dns, "lookup").mockImplementation(((
      _host: string,
      _options: unknown,
      callback: (error: Error) => void,
    ) => {
      setImmediate(() =>
        callback(Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" })),
      );
    }) as typeof dns.lookup);
    try {
      expect(
        await sendSmtpMessage(
          { url: "smtp://a987-smtp.invalid:587", from: "venue@example.test" },
          message,
          { timeoutMs: 5000 },
        ),
      ).toEqual({ status: "rejected", reason: "email.test_host_not_found", serverRefused: false });
      expect(lookup.mock.calls.map(([host]) => host)).toEqual(["a987-smtp.invalid"]);
    } finally {
      lookup.mockRestore();
    }
  });

  it.each(["not a URL", "https://localhost"])(
    "contains invalid connection input %s",
    async (url) => {
      expect(await sendSmtpMessage({ url, from: "venue@example.test" }, message)).toEqual({
        status: "rejected",
        serverRefused: false,
        reason: "email.test_refused",
      });
    },
  );

  it("contains a synchronous transport refusal and closes before resolving", async () => {
    let closed = false;
    expect(
      await sendSmtpMessage({ url: "smtp://localhost", from: "venue@example.test" }, message, {
        transport: {
          sendMail() {
            throw new Error("provider-secret");
          },
          close() {
            closed = true;
          },
        },
      }),
    ).toEqual({ status: "unknown", reason: "email.test_refused" });
    expect(closed).toBe(true);
  });
});

it("does not let URL logging options disclose the SMTP conversation", async () => {
  const rig = await smtpRig("data-refused", true);
  const spies = [
    vi.spyOn(console, "log"),
    vi.spyOn(console, "info"),
    vi.spyOn(console, "debug"),
    vi.spyOn(console, "error"),
  ];
  try {
    expect(
      await sendSmtpMessage(
        { ...rig.config, url: rig.config.url + "?logger=true&debug=true" },
        message,
        { ca: smtpTestTls.caCertPem },
      ),
    ).toEqual({ status: "rejected", reason: "email.test_refused", serverRefused: true });
    expect(spies.flatMap((spy) => spy.mock.calls)).toEqual([]);
  } finally {
    for (const spy of spies) spy.mockRestore();
    await rig.close();
  }
});

it("reaches a configured bracketed IPv6 relay address", async () => {
  const { createServer } = await import("node:net");
  const { once } = await import("node:events");
  const { parseEmailSettings } = await import("@waitron/provisioning");
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    socket.end("421 temporarily unavailable\r\n");
  });
  server.listen(0, "::1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (typeof address !== "object" || address === null) throw new Error("missing listener");
    const config = parseEmailSettings({
      server: "[::1]",
      port: address.port,
      encryption: "starttls",
      from: "venue@example.test",
    });
    expect(await sendSmtpMessage(config, message, { timeoutMs: 2000 })).toEqual({
      status: "rejected",
      serverRefused: true,
      reason: "email.test_refused",
    });
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

describe("SMTP hand-over", () => {
  it.each([
    [false, false, false],
    [true, false, false],
    [false, true, false],
    [false, false, true],
    [false, true, true],
  ] as const)(
    "distinguishes missing DATA from lost acknowledgement (TLS=%s pipelining=%s STARTTLS=%s)",
    async (secure, pipelining, starttls) => {
      for (const reply of ["dropped-before-data", "lost-ack"] as const) {
        const rig = await smtpRig(reply, secure, {
          pipelining,
          ...(starttls ? { starttls: true } : {}),
        });
        try {
          expect(
            await sendSmtpMessage(rig.config, message, {
              ca: smtpTestTls.caCertPem,
              timeoutMs: 2000,
            }),
          ).toEqual(
            reply === "dropped-before-data"
              ? { status: "rejected", serverRefused: false, reason: "email.test_refused" }
              : { status: "unknown", reason: "email.test_refused" },
          );
          expect(rig.messages).toHaveLength(reply === "lost-ack" ? 1 : 0);
        } finally {
          await rig.close();
        }
      }
    },
  );

  it.each([
    [false, false, false],
    [true, false, false],
    [false, true, false],
    [false, false, true],
    [false, true, true],
  ] as const)(
    "distinguishes deadlines before and after DATA (TLS=%s pipelining=%s STARTTLS=%s)",
    async (secure, pipelining, starttls) => {
      for (const reply of ["silent-before-data", "silent"] as const) {
        const rig = await smtpRig(reply, secure, {
          pipelining,
          ...(starttls ? { starttls: true } : {}),
        });
        try {
          expect(
            await sendSmtpMessage(rig.config, message, {
              ca: smtpTestTls.caCertPem,
              timeoutMs: reply === "silent" || starttls ? 2000 : 100,
            }),
          ).toEqual(
            reply === "silent-before-data"
              ? { status: "rejected", serverRefused: false, reason: "email.test_timeout" }
              : { status: "unknown", reason: "email.test_timeout" },
          );
          expect(rig.messages).toHaveLength(reply === "silent" ? 1 : 0);
        } finally {
          await rig.close();
        }
      }
    },
  );

  it("refuses two recipients before connecting", async () => {
    const rig = await smtpRig("accepted");
    try {
      expect(
        await sendSmtpMessage(rig.config, {
          ...message,
          to: ["one@example.test", "two@example.test"],
        }),
      ).toEqual({ status: "rejected", serverRefused: false, reason: "email.test_refused" });
      expect(rig.connections).toBe(0);
    } finally {
      await rig.close();
    }
  });
});

it.each([
  ["550 5.1.1 <admin@example.test>: User unknown", true],
  ["553 5.1.3 Bad recipient address syntax", true],
  ["550 5.1.2 Bad destination system address", true],
  ["550 5.1.6 Mailbox has moved", true],
  ["556 5.1.10 Recipient address has null MX", true],
  ["550 No such user here", true],
  ["550 unknown user", true],
  [
    "550-5.1.1 The email account that you tried to reach does not exist.\r\n550 5.1.1 Try again",
    true,
  ],
  ["550 5.7.1 Relaying denied", false],
  ["550 relay not permitted", false],
  ["450 4.2.1 Mailbox busy", false],
  ["551 User not local", false],
  ["552 5.2.2 Mailbox full", false],
  ["554 5.7.1 <admin@example.test>: Recipient address rejected: Access denied", false],
  ["553 sorry, that domain isn't in my list of allowed rcpthosts", false],
  ["550 Policy requires an approved sending host", false],
  ["550 5.1.7 Bad sender mailbox address syntax", false],
  ["550 5.1.8 Bad sender system address", false],
  ["550 5.1.0 Address rejected", false],
  ["550 5.1.1 Relaying denied", false],
  ["550-Please see the reason below\r\n550 5.7.1 Access denied", false],
  ["550 Requested action not taken: mailbox unavailable", false],
  ["550 Sender unknown", false],
  ["550 5.1.1 <ops@venue.test>: Sender address rejected: User unknown", false],
  ["550 Sender address rejected: User unknown", false],
  ["550-5.1.1 Unknown user\r\n550 5.7.1 Access denied", false],
] as const)("marks a refused address only for %j", async (reply, addressRefused) => {
  const rig = await smtpRig("accepted", false, { recipientReply: reply });
  try {
    expect(await sendSmtpMessage(rig.config, message, { timeoutMs: 2000 })).toEqual({
      status: "rejected",
      serverRefused: true,
      reason: "email.test_refused",
      ...(addressRefused ? { addressRefused: true } : {}),
    });
    expect(rig.messages).toEqual([]);
  } finally {
    await rig.close();
  }
});

it("never marks a refused address for a refusal of the sender", async () => {
  const rig = await smtpRig("accepted", false, {
    senderReply: "550 5.1.1 <admin@example.test>: User unknown",
  });
  try {
    expect(await sendSmtpMessage(rig.config, message, { timeoutMs: 2000 })).toEqual({
      status: "rejected",
      serverRefused: true,
      reason: "email.test_refused",
    });
    expect(rig.recipients).toEqual([]);
  } finally {
    await rig.close();
  }
});

it("preserves existing caller statuses", () => {
  expect(statusAsBefore({ status: "sent" })).toBe("sent");
  expect(statusAsBefore({ status: "unknown", reason: "email.test_refused" })).toBe("unknown");
  expect(
    statusAsBefore({ status: "rejected", reason: "email.test_refused", serverRefused: true }),
  ).toBe("rejected");
  expect(
    statusAsBefore({ status: "rejected", reason: "email.test_refused", serverRefused: false }),
  ).toBe("unknown");
});

it("contains malformed authentication input before connecting", async () => {
  const rig = await smtpRig("accepted");
  try {
    expect(
      await sendSmtpMessage(
        { ...rig.config, url: rig.config.url.replace("://", "://user%zz:secret@") },
        message,
        { timeoutMs: 100 },
      ),
    ).toEqual({ status: "rejected", serverRefused: false, reason: "email.test_refused" });
    expect(rig.connections).toBe(0);
  } finally {
    await rig.close();
  }
});

it("sends without login when a relay offers none despite URL credentials", async () => {
  const rig = await smtpRig("no-login");
  try {
    const url = new URL(rig.config.url);
    url.username = "operator";
    url.password = "secret-smtp-password";
    expect(await sendSmtpMessage({ ...rig.config, url: url.href }, message)).toEqual({
      status: "sent",
    });
    expect(rig.authentications).toEqual([]);
    expect(rig.messages).toHaveLength(1);
    expect(rig.commands).toContain("MAIL");
  } finally {
    await rig.close();
  }
});

it("refuses a relay that offers no login when a login is required, sending nothing", async () => {
  const rig = await smtpRig("no-login");
  try {
    const url = new URL(rig.config.url);
    url.username = "operator";
    url.password = "secret-smtp-password";
    expect(
      await sendSmtpMessage({ ...rig.config, url: url.href }, message, { requireLogin: true }),
    ).toEqual({ status: "rejected", reason: "email.test_login_required", serverRefused: false });
    expect(rig.authentications).toEqual([]);
    expect(rig.messages).toEqual([]);
    expect(rig.commands).toContain("EHLO");
    expect(rig.commands).not.toContain("MAIL");
  } finally {
    await rig.close();
  }
});

it("refuses to send without credentials when a login is required", async () => {
  const rig = await smtpRig("accepted");
  try {
    expect(await sendSmtpMessage(rig.config, message, { requireLogin: true })).toEqual({
      status: "rejected",
      reason: "email.test_login_required",
      serverRefused: false,
    });
    expect(rig.connections).toBe(0);
    expect(rig.messages).toEqual([]);
  } finally {
    await rig.close();
  }
});

it("still logs in and sends when a login is required and the relay offers one", async () => {
  const rig = await smtpRig("accepted", false, { starttls: true });
  try {
    const url = new URL(rig.config.url);
    url.username = "operator";
    url.password = "secret-smtp-password";
    url.searchParams.set("requireTLS", "true");
    expect(
      await sendSmtpMessage({ ...rig.config, url: url.href }, message, {
        ca: smtpTestTls.caCertPem,
        requireLogin: true,
      }),
    ).toEqual({ status: "sent" });
    expect(rig.authentications).toEqual(["\u0000operator\u0000secret-smtp-password"]);
    expect(rig.messages).toHaveLength(1);
  } finally {
    await rig.close();
  }
});

it("keeps a pipelined MAIL refusal when the relay closes immediately", async () => {
  const rig = await smtpRig("mail-closing", false, { pipelining: true });
  try {
    expect(await sendSmtpMessage(rig.config, message)).toEqual({
      status: "rejected",
      serverRefused: true,
      reason: "email.test_refused",
    });
    expect(rig.messages).toEqual([]);
  } finally {
    await rig.close();
  }
});

it("reports a relay ending without a reply before the deadline", async () => {
  const rig = await smtpRig("no-greeting");
  try {
    const sending = sendSmtpMessage(rig.config, message, { timeoutMs: 2000 });
    await expect.poll(() => rig.connections).toBe(1);
    for (const socket of rig.sockets) socket.end();
    expect(await sending).toEqual({
      status: "rejected",
      serverRefused: false,
      reason: "email.test_refused",
    });
  } finally {
    await rig.close();
  }
});

it("rejects a closed-port account send so the queue can retry", async () => {
  const rig = await smtpRig("accepted");
  await rig.close();
  expect(
    await sendSmtpMessage(rig.config, {
      to: "admin@example.test",
      ...composeAccountEmail(
        {
          purpose: "password_reset",
          email: "admin@example.test",
          displayName: "Alex",
          actionUrl: "https://example.test/reset",
          expiresAt: "2026-11-10T12:00:00Z",
          locale: "en",
        },
        { timeZone: "Europe/Madrid" },
      ),
    }),
  ).toEqual({
    status: "rejected",
    reason: "email.test_connection_refused",
    serverRefused: false,
  });
});

it("rejects a closed-port attendance send for retry without a server refusal", async () => {
  const rig = await smtpRig("accepted");
  await rig.close();
  expect(
    await sendSmtpMessage(rig.config, {
      to: "admin@example.test",
      ...attendanceReminderMessage({
        locale: "en",
        businessDay: "2026-11-09",
        venueName: "Test venue",
        missingKinds: ["in"],
      }),
    }),
  ).toEqual({ status: "rejected", serverRefused: false, reason: "email.test_connection_refused" });
});

it("keeps a closed-port text send unknown for the legacy caller", async () => {
  const rig = await smtpRig("accepted");
  await rig.close();
  expect(
    await createTextEmailSender()({
      smtp: rig.config,
      recipient: "admin@example.test",
      subject: "Test subject",
      text: "Test body",
    }),
  ).toBe("unknown");
});

it("keeps a rejected text send rejected if its diagnostic callback throws", async () => {
  const rig = await smtpRig("data-refused");
  const onFailure = vi.fn(() => {
    throw new Error("diagnostic failed");
  });
  try {
    expect(
      await createTextEmailSender({ onFailure })({
        smtp: rig.config,
        recipient: message.to,
        subject: message.subject,
        text: message.text,
      }),
    ).toBe("rejected");
    expect(onFailure).toHaveBeenCalledExactlyOnceWith("email.test_refused");
  } finally {
    await rig.close();
  }
});
