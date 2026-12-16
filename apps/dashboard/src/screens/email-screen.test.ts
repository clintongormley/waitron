import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { DashboardApi } from "../api/client.js";
import type { EmailInbox } from "../api/email-theme-api.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { EmailScreen } from "./email-screen.js";
import { codeMessage } from "../i18n/codes.js";
import { es, regionalDashboardCatalogues, type StringKey } from "../i18n/strings.js";
import { setLocale, t } from "../i18n/t.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

const LOCAL: EmailInbox = {
  mode: "local_capture",
  count: 1,
  messages: [
    {
      id: "mail-1",
      from: { name: "Waitron", address: "no-reply@waitron.test" },
      to: [{ name: "", address: "owner@example.test" }],
      subject: "Set up your account",
      snippet: "Open the link",
      createdAt: "2026-09-09T18:00:00Z",
      read: false,
    },
  ],
};

function api(inbox: EmailInbox = LOCAL): DashboardApi {
  return {
    getEmailInbox: vi.fn().mockResolvedValue(inbox),
    getEmailFailures: vi.fn().mockResolvedValue(null),
    getTestEmail: vi.fn().mockResolvedValue({
      id: "mail-1",
      from: LOCAL.messages[0]!.from,
      to: LOCAL.messages[0]!.to,
      subject: LOCAL.messages[0]!.subject,
      date: LOCAL.messages[0]!.createdAt,
      text: `Open ${window.location.origin}/account?token=secret`,
    }),
  } as unknown as DashboardApi;
}

async function mount(inbox: EmailInbox = LOCAL) {
  const client = api(inbox);
  const mounted = await mountWidget<EmailScreen>("dashboard-email-screen", {
    api: client,
    canReadCaptured: true,
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  await mounted.el.updateComplete;
  return { ...mounted, api: client };
}

const q = (el: EmailScreen, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector);

describe("email-screen", () => {
  it("updates the visible heading when the screen language changes", async () => {
    setLocale("en-GB");
    const { el } = await mount({ mode: "smtp", count: 0, messages: [] });
    expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe("Email");
    setLocale("es");
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe("Correo"));
  });
  it("shows the Galician Email heading and Cloud delivery explanation", async () => {
    const words: Partial<Record<StringKey, string>> = regionalDashboardCatalogues["gl-ES"];
    setLocale("gl-ES");
    const { el } = await mount({ mode: "cloud", count: 0, messages: [] });
    expect(q(el, "h1")?.textContent?.trim()).toBe(words["nav.email"]);
    expect(q(el, "[data-test=cloud]")?.textContent?.trim()).toBe(words["email.cloud"]);
  });
  it("shows delivery-failure loading shapes only until the box says there is no feed", async () => {
    const client = api({ mode: "smtp", count: 0, messages: [] });
    let answer!: (value: null) => void;
    vi.mocked(client.getEmailFailures).mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
      api: client,
      canReadCaptured: true,
    });
    try {
      await expect
        .poll(() => q(el, "[data-test=email-failures-loading] wt-placeholder")?.checkVisibility())
        .toBe(true);
      expect(q(el, "[data-test=smtp]")).not.toBeNull();
    } finally {
      answer(null);
    }
    await expect.poll(() => q(el, "[data-test=email-failures-loading]")).toBeNull();
  });
  it("shows when Waitron Cloud sends account email", async () => {
    const { el } = await mount({ mode: "cloud", count: 0, messages: [] });
    expect(q(el, "[data-test=cloud]")?.textContent?.trim()).toBe(
      "Waitron Cloud sends invitations and password reset emails.",
    );
  });
  it("shows managers the delivery mode without captured headers, snippets, links or a misleading empty inbox", async () => {
    const client = api();
    const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
      api: client,
      canReadCaptured: false,
    });
    await vi.waitFor(() => expect(q(el, "[data-test=local-capture]")).not.toBeNull());
    expect(q(el, ".message-list")).toBeNull();
    expect(q(el, ".empty")).toBeNull();
    expect(el.shadowRoot!.textContent).not.toContain("Set up your account");
    expect(el.shadowRoot!.textContent).not.toContain("Open the link");
    expect(client.getTestEmail).not.toHaveBeenCalled();
    expect(client.getEmailFailures).not.toHaveBeenCalled();
  });

  it("ignores a captured-message click after the permission is removed", async () => {
    const { el, api: client } = await mount();
    await vi.waitFor(() => expect(q(el, "[data-test=message-mail-1]")).not.toBeNull());
    const old = q(el, "[data-test=message-mail-1]")!;
    el.canReadCaptured = false;
    await el.updateComplete;
    old.click();
    await el.updateComplete;
    expect(client.getTestEmail).not.toHaveBeenCalled();
    expect(q(el, "[data-test=message-body]")).toBeNull();
  });
  it("opens the local test inbox and lists captured messages", async () => {
    const { el, api: client } = await mount();

    expect(client.getEmailInbox).toHaveBeenCalled();
    expect(q(el, "[data-test=local-capture]")).not.toBeNull();
    expect(q(el, "[data-test=message-mail-1]")?.textContent).toContain("Set up your account");
  });

  it("opens a captured message as escaped text with its same-origin account link", async () => {
    const { el, api: client } = await mount();

    q(el, "[data-test=message-mail-1]")!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;

    expect(client.getTestEmail).toHaveBeenCalledWith("mail-1");
    expect(q(el, "[data-test=message-body]")?.textContent).toContain("token=secret");
    expect(q(el, "[data-test=message-link]")).not.toBeNull();
  });

  it("explains that configured SMTP delivers messages externally", async () => {
    const { el } = await mount({ mode: "smtp", count: 0, messages: [] });

    expect(q(el, "[data-test=smtp]")).not.toBeNull();
    expect(q(el, "[data-test=local-capture]")).toBeNull();
  });

  it("explains that live email is unconfigured", async () => {
    const { el } = await mount({ mode: "unconfigured", count: 0, messages: [] });

    expect(q(el, "[data-test=unconfigured]")).not.toBeNull();
  });

  it("shows a localized alert when the inbox cannot be loaded", async () => {
    const client = api();
    client.getEmailInbox = vi.fn().mockRejectedValue({ code: "server.internal" });
    const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
      api: client,
      canReadCaptured: true,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;

    expect(q(el, "[role=alert]")).not.toBeNull();
    expect(q(el, "[role=alert]")?.textContent).not.toContain("server.internal");
  });
});

it("shows paid Cloud delivery failures on a phone even without a configured mail server", async () => {
  vi.setSystemTime(new Date(2026, 11, 2, 12));
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { innerWidth, innerHeight } = window;
  onTestFinished(() => page.viewport(innerWidth, innerHeight));
  await page.viewport(390, 844);
  const liveData = new LiveData();
  const recipient = "restaurantaccountsdepartmentfortheinvoicereturns@example.test";
  const failedAt = new Date(2026, 11, 1, 10, 15).toISOString();
  const client = api({ mode: "unconfigured", count: 0, messages: [] });
  const passive = vi.fn().mockResolvedValue({
    entries: [
      {
        messageId: "e9c7d27b-0fb1-4566-a400-9f3a5b88af45",
        class: "invoice",
        failedAt,
        reason: "hard_bounce",
        recipient,
      },
    ],
    olderCount: 2,
  });
  const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
    api: Object.assign(client, { liveData, background: { ...client, getEmailFailures: passive } }),
    canReadCaptured: true,
  });
  el.style.maxWidth = "358px";
  const reason = "The recipient's mail server rejected the address";
  const addressText = page.getByText(recipient, { exact: true });
  const reasonText = page.getByText(reason, { exact: true });
  await vi.waitFor(() => {
    expect(reasonText.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
      addressText.element().getBoundingClientRect().bottom,
    );
  });
  const entry = page.getByRole("listitem").element();
  expect(entry.textContent).toContain("Invoice");
  expect(q(el, "time")?.textContent).toBe("Yesterday 10:15");
  expect(q(el, "time")?.getAttribute("datetime")).toBe(failedAt);
  expect(entry.scrollWidth).toBeLessThanOrEqual(entry.clientWidth);
  expect(el.shadowRoot!.textContent).toContain("2 more in the last 31 days.");
  expect(client.getEmailFailures).not.toHaveBeenCalled();

  setLocale("es-ES");
  await vi.waitFor(() => expect(q(el, "time")?.textContent).toBe("Ayer 10:15"));
  setLocale("en-GB");

  passive.mockRejectedValueOnce({ code: "cloud.unavailable" });
  liveData.refresh();
  await vi.waitFor(() => {
    expect(q(el, "[role=status]")?.textContent).toBe(
      "Waitron could not reach Cloud or verify its reply.",
    );
    expect(addressText.query()).toBeNull();
  });
  liveData.refresh();
  await vi.waitFor(() => expect(addressText.query()).not.toBeNull());
  expect(q(el, "[role=status]")).toBeNull();
});

it.each(["resumed", "changed", "operator", "failed"] as const)(
  "shows the email status after Resume (%s)",
  async (scenario) => {
    const pauseId = "e9c7d27b-0fb1-4566-a400-9f3a5b88af45";
    const feed = { entries: [], olderCount: 0 };
    const client = api({ mode: "unconfigured", count: 0, messages: [] });
    const read = vi
      .fn()
      .mockResolvedValueOnce({ ...feed, pause: { pauseId, operatorRequired: false } })
      .mockResolvedValue(
        scenario === "operator" ? { ...feed, pause: { pauseId, operatorRequired: true } } : feed,
      );
    const send = vi
      .fn()
      .mockResolvedValue({ status: scenario === "resumed" ? "resumed" : "changed" });
    if (scenario === "failed") send.mockRejectedValueOnce({ code: "cloud.unavailable" });
    const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
      api: Object.assign(client, {
        liveData: new LiveData(),
        background: { ...client, getEmailFailures: read },
        resumePaidMail: send,
      }),
      canReadCaptured: true,
    });
    const resume = page.getByRole("button", { name: "Resume sending" });
    await expect.element(resume).toBeVisible();
    expect(q(el, ".pause")?.textContent).toMatch(
      /bounced or were reported as spam.*paid emails such as invoices and daily sales reports/,
    );
    expect(q(el, ".pause")?.textContent).toContain("Blocked addresses stay blocked.");
    await resume.click();
    expect(send).toHaveBeenCalledExactlyOnceWith(pauseId);
    if (scenario === "failed") {
      await vi.waitFor(() =>
        expect(q(el, ".pause wt-notice")?.textContent).toBe(
          "Waitron Cloud could not resume sending.",
        ),
      );
      await expect.element(resume).toBeEnabled();
      return;
    }
    await expect.element(resume).not.toBeInTheDocument();
    expect(read).toHaveBeenCalledTimes(2);
    expect(q(el, "section")?.textContent).not.toContain("Waitron Cloud did not resume sending.");
    const operator = page.getByText("Cloud alerts the venue owner and Waitron.");
    if (scenario === "operator") await expect.element(operator).toBeVisible();
    else await expect.element(operator).not.toBeInTheDocument();
    const resumed = page.getByText("Waitron Cloud resumed sending.");
    if (scenario === "resumed") await expect.element(resumed).toBeVisible();
    else await expect.element(resumed).not.toBeInTheDocument();
  },
);

it("shows the resume result and the failed status refresh separately", async () => {
  const pauseId = "e9c7d27b-0fb1-4566-a400-9f3a5b88af45";
  const client = api({ mode: "unconfigured", count: 0, messages: [] });
  const read = vi
    .fn()
    .mockResolvedValueOnce({
      entries: [],
      olderCount: 0,
      pause: { pauseId, operatorRequired: false },
    })
    .mockRejectedValueOnce({ code: "cloud.unavailable" });
  await mountWidget<EmailScreen>("dashboard-email-screen", {
    api: Object.assign(client, {
      liveData: new LiveData(),
      background: { ...client, getEmailFailures: read },
      resumePaidMail: vi.fn().mockResolvedValue({ status: "resumed" }),
    }),
    canReadCaptured: true,
  });
  const resume = page.getByRole("button", { name: "Resume sending" });
  await resume.click();
  await expect.element(page.getByText("Waitron Cloud resumed sending.")).toBeVisible();
  await expect
    .element(page.getByText("Waitron could not reach Cloud or verify its reply."))
    .toBeVisible();
  await expect.element(resume).not.toBeInTheDocument();
});

it.each([
  ["queued", "Waitron Cloud queued the email.", null],
  ["already_queued", "Waitron Cloud already queued the email.", null],
  [
    "blocked",
    "Waitron Cloud kept this address blocked. This attempt did not use a 30-day lift.",
    null,
  ],
  [
    "cooldown",
    "Waitron Cloud can lift a block on an address once every 30 days. The next lift is available from 2 Dec 2026 13:00.",
    3600,
  ],
  [
    "unknown",
    "Waitron Cloud could not confirm whether it queued this email. If Waitron Cloud cannot confirm it, Waitron waits 24 hours from the previous attempt before it can send another copy.",
    null,
  ],
  ["refused", "Waitron Cloud did not queue the email.", null],
  ["paused", "Waitron Cloud has paused paid email. The email was not sent.", null],
  ["allowance_exhausted", "This venue has used its email allowance in Waitron Cloud.", null],
] as const)(
  "shows the %s typed retry reply (%j, delay %s)",
  async (status, wording, retryAfterSeconds) => {
    if (status === "cooldown") {
      vi.setSystemTime(new Date(2026, 11, 2, 12));
      onTestFinished(() => {
        vi.useRealTimers();
      });
    }
    const messageId = "e9c7d27b-0fb1-4566-a400-9f3a5b88af45";
    const address = "buyer@example.test";
    const client = api({ mode: "unconfigured", count: 0, messages: [] });
    vi.mocked(client.getEmailFailures).mockResolvedValue({
      entries: [
        {
          messageId,
          recipient: address,
          class: "invoice",
          failedAt: "2026-12-01T10:15:00.000Z",
          reason: "hard_bounce",
          retry: "available",
        },
      ],
      olderCount: 0,
    });
    const send = vi.fn().mockResolvedValue({ status, retryAfterSeconds });
    Object.assign(client, { retryEmailFailure: send });
    const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
      api: client,
      canReadCaptured: true,
    });
    const retry = page.getByRole("button", { name: "Retry email" });
    await expect.element(retry).toBeVisible();
    expect(q(el, ".failure-row wt-notice")).toBeNull();
    await retry.click();
    const input = el.shadowRoot!.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
    expect(input.value).toBe("");
    expect(input.autocomplete).toBe("off");
    expect(
      input.dispatchEvent(
        new ClipboardEvent("paste", { bubbles: true, composed: true, cancelable: true }),
      ),
    ).toBe(false);
    expect(
      input.dispatchEvent(
        new DragEvent("drop", { bubbles: true, composed: true, cancelable: true }),
      ),
    ).toBe(false);
    await page.getByRole("textbox", { name: /Type the full email address/ }).fill(address);
    await page.getByRole("button", { name: "Send retry" }).click();
    await vi.waitFor(() =>
      expect(q(el, ".failure-row wt-notice")?.textContent?.trim()).toBe(wording),
    );
    if (status === "queued" || status === "already_queued") {
      expect(retry.query()).toBeNull();
    }
    expect(send).toHaveBeenCalledExactlyOnceWith(messageId, address);
    if (status === "cooldown" || status === "allowance_exhausted") {
      await expect.element(retry).toBeDisabled();
    }
    if (status === "cooldown") {
      setLocale("es-ES");
      await vi.waitFor(() => {
        expect(q(el, ".failure-row wt-notice")?.textContent?.trim()).toBe(
          es["email.retry.cooldown_until"].replace("{date}", "2 dic 2026 13:00"),
        );
      });
    }
    if (status === "unknown") {
      await retry.click();
      expect(input.isConnected).toBe(false);
      const addressField = page.getByRole("textbox", { name: /Type the full email address/ });
      await expect.element(addressField).toHaveValue("");
      await addressField.fill(address);
      const checkAndSend = page.getByRole("button", { name: "Check and send" });
      expect(checkAndSend.query()).not.toBeNull();
      await checkAndSend.click();
      await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
      expect(send).toHaveBeenLastCalledWith(messageId, address);
    }
  },
);

it("requires an edit after an address refusal and keeps Send retry available after a request refusal", async () => {
  const client = api({ mode: "unconfigured", count: 0, messages: [] });
  vi.mocked(client.getEmailFailures).mockResolvedValue({
    entries: [
      {
        messageId: "e9c7d27b-0fb1-4566-a400-9f3a5b88af45",
        recipient: "buyer@example.test",
        class: "invoice",
        failedAt: "2026-12-01T10:15:00.000Z",
        reason: "hard_bounce",
        retry: "available",
      },
    ],
    olderCount: 0,
  });
  const send = vi
    .fn()
    .mockRejectedValueOnce({ code: "email.retry_address_mismatch" })
    .mockRejectedValueOnce({ code: "email.retry_unavailable" });
  client.retryEmailFailure = send;
  await mountWidget<EmailScreen>("dashboard-email-screen", { api: client, canReadCaptured: true });
  await page.getByRole("button", { name: "Retry email" }).click();
  const field = page.getByRole("textbox", { name: /Type the full email address/ });
  const submit = page.getByRole("button", { name: "Send retry" });
  await field.fill("another@example.test");
  await submit.click();
  await expect.element(page.getByText(codeMessage("email.retry_address_mismatch"))).toBeVisible();
  await expect.element(page.getByText(/fields? (?:is|are) not valid\./)).not.toBeInTheDocument();
  expect(submit.element().hasAttribute("disabled")).toBe(true);
  await vi.waitFor(() => expect(field.element().matches(":focus")).toBe(true));
  await userEvent.keyboard("{Enter}");
  expect(send).toHaveBeenCalledTimes(1);
  await field.fill("buyer@example.test");
  await submit.click();
  await expect.element(page.getByText(codeMessage("email.retry_unavailable"))).toBeVisible();
  await expect.element(submit).toBeEnabled();
});

it.each([
  { outcome: "off", feed: null, wording: "" },
  {
    outcome: "empty",
    feed: { entries: [], olderCount: 0 },
    wording: "Couldn't deliver No delivery failures in the last 31 days.",
  },
])("keeps the captured inbox when the failure list is $outcome", async ({ feed, wording }) => {
  const client = api();
  vi.mocked(client.getEmailFailures).mockResolvedValue(feed);
  const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
    api: client,
    canReadCaptured: true,
  });
  await vi.waitFor(() => {
    expect(q(el, "[data-test=message-mail-1]")).not.toBeNull();
    expect(q(el, "section")?.textContent?.trim().replace(/\s+/gu, " ") ?? "").toBe(wording);
  });
});

it("refreshes the inbox without a screen action", async () => {
  const liveData = new LiveData();
  const client = Object.assign(api(), { liveData });
  const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
    api: client,
    canReadCaptured: true,
  });
  await vi.waitFor(() => expect(q(el, "[data-test=message-mail-1]")).not.toBeNull());
  vi.mocked(client.getEmailInbox).mockResolvedValue({ ...LOCAL, count: 0, messages: [] });
  liveData.invalidate([{ type: "email_inbox" }]);
  await vi.waitFor(() => expect(q(el, "[data-test=message-mail-1]")).toBeNull());
});

describe("email-screen message and inbox edge cases", () => {
  function withBody(
    text: string,
    overrides: Partial<{ to: EmailInbox["messages"][number]["to"] }> = {},
  ) {
    const client = api();
    client.getTestEmail = vi.fn().mockResolvedValue({
      id: "mail-1",
      from: LOCAL.messages[0]!.from,
      to: overrides.to ?? LOCAL.messages[0]!.to,
      subject: LOCAL.messages[0]!.subject,
      date: LOCAL.messages[0]!.createdAt,
      text,
    });
    return client;
  }

  async function openFirst(client: DashboardApi) {
    const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
      api: client,
      canReadCaptured: true,
    });
    await vi.waitFor(() => expect(q(el, "[data-test=message-mail-1]")).not.toBeNull());
    q(el, "[data-test=message-mail-1]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=message-body]")).not.toBeNull());
    return el;
  }

  it("offers no account link when the message carries no URL", async () => {
    const el = await openFirst(withBody("Your account is ready."));

    expect(q(el, "[data-test=message-body]")?.textContent).toBe("Your account is ready.");
    expect(q(el, "[data-test=message-link]")).toBeNull();
  });

  it("offers no account link to another origin", async () => {
    const el = await openFirst(withBody("Open https://attacker.example/account?token=secret"));

    expect(q(el, "[data-test=message-body]")?.textContent).toContain("attacker.example");
    expect(q(el, "[data-test=message-link]")).toBeNull();
  });

  it("offers no account link when the URL cannot be parsed", async () => {
    const el = await openFirst(withBody("Open http://[not-a-host/"));

    expect(q(el, "[data-test=message-body]")?.textContent).toContain("http://[not-a-host/");
    expect(q(el, "[data-test=message-link]")).toBeNull();
  });

  it("links the same-origin account URL itself", async () => {
    const el = await openFirst(withBody(`Open ${window.location.origin}/account?token=abc now`));

    expect(q(el, "[data-test=message-link]")?.getAttribute("href")).toBe(
      `${window.location.origin}/account?token=abc`,
    );
  });

  it("shows the named recipient in angle brackets beside the display name", async () => {
    const el = await openFirst(
      withBody("Hello", { to: [{ name: "Owner", address: "owner@example.test" }] }),
    );

    expect(el.shadowRoot!.textContent).toContain("Owner <owner@example.test>");
  });

  it("lists a message with no recipient with an empty recipient line", async () => {
    const inbox: EmailInbox = {
      ...LOCAL,
      messages: [{ ...LOCAL.messages[0]!, to: [] }],
    };
    const { el } = await mount(inbox);

    const spans = q(el, "[data-test=message-mail-1]")!.querySelectorAll("span");
    expect(spans[0]!.textContent).toBe("");
    expect(spans[1]!.textContent).toBe("Open the link");
  });

  it("shows a localized alert when a message cannot be opened, and clears it on the next open", async () => {
    const client = api();
    client.getTestEmail = vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValueOnce({
        id: "mail-1",
        from: LOCAL.messages[0]!.from,
        to: LOCAL.messages[0]!.to,
        subject: LOCAL.messages[0]!.subject,
        date: LOCAL.messages[0]!.createdAt,
        text: "Welcome",
      });
    const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
      api: client,
      canReadCaptured: true,
    });
    await vi.waitFor(() => expect(q(el, "[data-test=message-mail-1]")).not.toBeNull());

    q(el, "[data-test=message-mail-1]")!.click();
    await vi.waitFor(() =>
      expect(q(el, "[role=alert]")?.textContent).toBe(codeMessage("connection.failed")),
    );
    expect(q(el, "[data-test=message-body]")).toBeNull();

    q(el, "[data-test=message-mail-1]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=message-body]")?.textContent).toBe("Welcome"));
    expect(q(el, "[role=alert]")).toBeNull();
  });

  it("reloads the inbox when Refresh is pressed", async () => {
    const { el, api: client } = await mount();
    expect(client.getEmailInbox).toHaveBeenCalledTimes(1);
    vi.mocked(client.getEmailInbox).mockResolvedValue({
      ...LOCAL,
      messages: [{ ...LOCAL.messages[0]!, id: "mail-2", subject: "Second message" }],
    });

    q(el, "[data-test=refresh]")!.click();

    await vi.waitFor(() =>
      expect(q(el, "[data-test=message-mail-2]")?.textContent).toContain("Second message"),
    );
    expect(client.getEmailInbox).toHaveBeenCalledTimes(2);
    expect(q(el, "[data-test=message-mail-1]")).toBeNull();
  });

  it("shows the empty-inbox copy when local capture holds no messages", async () => {
    const { el } = await mount({ mode: "local_capture", count: 0, messages: [] });

    expect(q(el, ".empty")?.textContent).toBe(t("email.empty"));
    expect(q(el, ".message-list")).toBeNull();
  });
});

it.each([
  ["an empty", ""],
  ["a malformed", "buyer-at-example.test"],
])(
  "asks for a valid address and sends nothing when Enter is pressed on %s one",
  async (_case, typed) => {
    const client = api({ mode: "unconfigured", count: 0, messages: [] });
    vi.mocked(client.getEmailFailures).mockResolvedValue({
      entries: [
        {
          messageId: "e9c7d27b-0fb1-4566-a400-9f3a5b88af45",
          recipient: "buyer@example.test",
          class: "invoice",
          failedAt: "2026-12-01T10:15:00.000Z",
          reason: "hard_bounce",
          retry: "available",
        },
      ],
      olderCount: 0,
    });
    const send = vi.fn();
    client.retryEmailFailure = send;
    await mountWidget<EmailScreen>("dashboard-email-screen", {
      api: client,
      canReadCaptured: true,
    });
    await page.getByRole("button", { name: "Retry email" }).click();
    const field = page.getByRole("textbox", { name: /Type the full email address/ });
    await expect.element(page.getByRole("button", { name: "Send retry" })).toBeDisabled();
    await vi.waitFor(() => expect(field.element().matches(":focus")).toBe(true));
    if (typed !== "") await field.fill(typed);
    await expect.element(page.getByText(t("email.retry.invalid"))).not.toBeInTheDocument();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByText(t("email.retry.invalid"))).toBeVisible();
    expect(send).not.toHaveBeenCalled();
  },
);

it("names a delivery failure that has no address as such", async () => {
  const client = api({ mode: "unconfigured", count: 0, messages: [] });
  vi.mocked(client.getEmailFailures).mockResolvedValue({
    entries: [
      {
        messageId: "e9c7d27b-0fb1-4566-a400-9f3a5b88af45",
        recipient: null,
        class: "invoice",
        failedAt: "2026-12-01T10:15:00.000Z",
        reason: "hard_bounce",
      },
    ],
    olderCount: 0,
  });
  const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
    api: client,
    canReadCaptured: true,
  });
  await vi.waitFor(() =>
    expect(q(el, ".failure-row strong")?.textContent).toBe(t("email.failures.no_address")),
  );
});
