import { NavigationGuard } from "@waitron/ui";
import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { DashboardApi } from "../api/client.js";
import type {
  EmailFailures,
  EmailInbox,
  EmailRetryResult,
  EmailSettingsView,
} from "../api/email-theme-api.js";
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

const panels = (el: EmailScreen) => [
  ...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-first-read-failed]"),
];
const panelWords = (el: EmailScreen, testId: string) =>
  q(el, `[data-test=${testId}] [data-first-read-failed] [role=alert]`)
    ?.textContent?.replace(/\s+/g, " ")
    .trim();
async function pressTryAgain(el: EmailScreen, testId: string): Promise<void> {
  q(el, `[data-test=${testId}] [data-first-read-retry]`)!.focus();
  await userEvent.keyboard("{Enter}");
}
const UNREACHABLE = { code: "connection.failed" };

describe("email-screen", () => {
  it("updates the visible heading when the screen language changes", async () => {
    setLocale("en-GB");
    const { el } = await mount({ mode: "smtp", count: 0, messages: [] });
    expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe("Email");
    setLocale("es");
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe("Correo"));
  });
  it.each(["gl-ES", "eu-ES"] as const)(
    "shows the %s Email heading and Cloud delivery explanation",
    async (locale) => {
      const words: Partial<Record<StringKey, string>> = regionalDashboardCatalogues[locale];
      setLocale(locale);
      const { el } = await mount({ mode: "cloud", count: 0, messages: [] });
      expect(q(el, "h1")?.textContent?.trim()).toBe(words["nav.email"]);
      expect(q(el, "[data-test=cloud]")?.textContent?.trim()).toBe(words["email.cloud"]);
    },
  );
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
      expect(
        q(el, "[data-test=email-failures-loading]")!.closest("section")?.querySelector("h2")
          ?.textContent,
      ).toBe(t("email.failures.title"));
      expect(q(el, "[data-test=smtp]")).not.toBeNull();
    } finally {
      answer(null);
    }
    await expect.poll(() => q(el, "[data-test=email-failures-loading]")).toBeNull();
  });
  describe("who sends the email", () => {
    const view = { mode: "unconfigured", editable: true, settings: null } as const;
    const server = {
      server: "smtp.example.test",
      port: 465,
      encryption: "tls",
      from: "venue@example.test",
      hasAuthentication: true,
    } as const;
    async function mountWith(mode: EmailInbox["mode"], settings: EmailSettingsView) {
      const client = api({ mode, count: 0, messages: [] });
      client.getEmailSettings = vi.fn().mockResolvedValue(settings);
      const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
        api: client,
        canManage: true,
      });
      const panel = () => el.shadowRoot!.querySelector("dashboard-email-settings-panel");
      await vi.waitFor(() =>
        expect(panel()?.shadowRoot?.querySelector("[data-test=summary]")).not.toBeNull(),
      );
      await vi.waitFor(() => expect(q(el, `[data-test=${mode}]`)).not.toBeNull());
      const card = panel()!.shadowRoot!;
      return {
        status: q(el, `[data-test=${mode}]`)!.textContent!.trim(),
        text: el.shadowRoot!.textContent! + card.textContent!,
        buttons: [...card.querySelectorAll("wt-button")].map((b) => b.getAttribute("data-test")),
      };
    }

    it.each([
      ["en-GB", "Waitron Cloud sends your emails."],
      ["es-ES", es["email.cloud"]],
    ])("says in %s that Cloud sends, with nothing to enable or check", async (locale, words) => {
      setLocale(locale);
      const page = await mountWith("cloud", { ...view, paidCloudEmail: true });
      expect(page.status).toBe(words);
      expect(page.buttons).toEqual(["change"]);
    });

    it.each([
      ["its own mail server sends", "smtp", { ...view, mode: "smtp", settings: server }],
      ["nothing sends", "unconfigured", { ...view, paidCloudEmail: false }],
    ] as const)("does not mention Cloud when %s", async (_state, mode, settings) => {
      const page = await mountWith(mode, settings);
      expect(page.text).not.toContain("Cloud");
      expect(page.buttons).toEqual(settings.settings ? ["change", "remove"] : ["change"]);
    });
  });
  it("shows managers the delivery mode without captured headers, snippets, links or a misleading empty inbox", async () => {
    const client = api();
    const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
      api: client,
      canReadCaptured: false,
    });
    await vi.waitFor(() => expect(q(el, "[data-test=local-capture]")).not.toBeNull());
    expect(q(el, ".message-list")).toBeNull();
    expect(q(el, ".empty-read-message")).toBeNull();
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

  it("shows the failed-load panel when the inbox cannot be loaded", async () => {
    const client = api();
    client.getEmailInbox = vi.fn().mockRejectedValue({ code: "server.internal" });
    const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
      api: client,
      canReadCaptured: true,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;

    expect(panelWords(el, "inbox-read-error")).toBe("Email could not be loaded.");
    expect(panels(el)).toHaveLength(1);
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
    expect(panelWords(el, "failures-read-error")).toBe(
      "Delivery failures could not be loaded. Waitron could not reach Cloud or verify its reply.",
    );
  });
  await expect.element(addressText).toBeVisible();
  expect(el.shadowRoot!.textContent).toContain("2 more in the last 31 days.");
  const panel = q(el, "[data-test=failures-read-error]")!.getBoundingClientRect();
  expect(panel.top).toBeGreaterThanOrEqual(q(el, "section h2")!.getBoundingClientRect().bottom);
  const gap = parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-3"));
  expect(gap).toBeGreaterThan(0);
  expect(q(el, "section .message-list")!.getBoundingClientRect().top - panel.bottom).toBeCloseTo(
    gap,
    0,
  );
  liveData.refresh();
  await vi.waitFor(() => expect(panels(el)).toHaveLength(0));
  await expect.element(addressText).toBeVisible();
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
      /bounced or were reported as spam.*cannot send emails such as invoices and daily sales reports/,
    );
    expect(q(el, ".pause")?.textContent).toContain("Blocked addresses stay blocked.");
    await resume.click();
    expect(send).toHaveBeenCalledExactlyOnceWith(pauseId);
    if (scenario === "failed") {
      await vi.waitFor(() =>
        expect(q(el, ".pause .form-message:has(+ wt-button)")?.textContent).toBe(
          "Waitron Cloud could not resume sending.",
        ),
      );
      const line = q(el, ".pause .form-message")!;
      const rect = line.getBoundingClientRect();
      expect(rect.top - line.previousElementSibling!.getBoundingClientRect().bottom).toBe(16);
      expect(line.nextElementSibling!.getBoundingClientRect().top - rect.bottom).toBe(12);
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
  ["paused", "Waitron Cloud has paused this kind of email. The email was not sent.", null],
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
      expect(
        q(
          el,
          status === "queued" || status === "already_queued"
            ? ".failure-row wt-notice"
            : ".failure-row .form-message",
        )?.textContent?.trim(),
      ).toBe(wording),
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
        expect(q(el, ".failure-row .form-message")?.textContent?.trim()).toBe(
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

  it("shows the failed-load panel when a message cannot be opened, and clears it on the next open", async () => {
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
    await vi.waitFor(() => expect(panelWords(el, "connection-error")).toBe("Can't reach the box."));
    expect(q(el, "[data-test=message-body]")).toBeNull();

    q(el, "[data-test=message-mail-1]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=message-body]")?.textContent).toBe("Welcome"));
    expect(panels(el)).toHaveLength(0);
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

    expect(q(el, "[data-test=inbox-empty] .empty-read-message")?.textContent).toBe(
      t("email.empty"),
    );
    expect(q(el, ".message-list")).toBeNull();
  });
});

it.each([
  ["an empty", ""],
  ["a malformed", "buyer-at-example.test"],
])("marks %s address after Enter and sends nothing", async (_case, typed) => {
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
  const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
    api: client,
    canReadCaptured: true,
  });
  await page.getByRole("button", { name: "Retry email" }).click();
  const field = page.getByRole("textbox", { name: /Type the full email address/ });
  const submit = page.getByRole("button", { name: "Send retry" });
  expect(submit.element().hasAttribute("disabled")).toBe(true);
  await vi.waitFor(() => expect(field.element().matches(":focus")).toBe(true));
  if (typed !== "") {
    await field.fill(typed);
    await expect.element(submit).toBeEnabled();
  }
  await expect.element(page.getByText(t("email.retry.invalid"))).not.toBeInTheDocument();
  await userEvent.keyboard("{Enter}");
  await expect.element(field).toHaveAttribute("aria-invalid", "true");
  await expect.element(submit).toBeDisabled();
  if (typed) {
    await expect.element(page.getByText(t("email.retry.invalid"))).toBeVisible();
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        ".retry-form wt-button:not([slot])",
      )?.variant,
    ).toBe("primary");
  } else await expect.element(page.getByText(t("email.retry.invalid"))).not.toBeInTheDocument();
  expect(send).not.toHaveBeenCalled();
});

it.each([
  ["invoice", "Invoice"],
  ["collection_ready", "Order ready"],
  ["booking_confirmed", "Booking confirmed"],
  ["booking_changed", "Booking changed"],
  ["booking_requested", "Booking request received"],
  ["booking_declined", "Booking declined"],
  ["booking_missed", "Booking not confirmed"],
  ["booking_cancelled", "Booking cancelled"],
  ["booking_reminder", "Booking reminder"],
  ["shift_swap", "Shift cover or swap"],
] as const)("names a %s failure with no address", async (kind, label) => {
  const client = api({ mode: "unconfigured", count: 0, messages: [] });
  vi.mocked(client.getEmailFailures).mockResolvedValue({
    entries: [
      {
        messageId: "e9c7d27b-0fb1-4566-a400-9f3a5b88af45",
        recipient: null,
        class: kind,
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
  expect(q(el, ".failure-row")?.textContent).toContain(label);
});

describe("email-screen failed loads", () => {
  const SECOND: EmailInbox["messages"][number] = {
    ...LOCAL.messages[0]!,
    id: "mail-2",
    subject: "Second message",
  };
  const TWO: EmailInbox = { ...LOCAL, count: 2, messages: [LOCAL.messages[0]!, SECOND] };
  const FEED = { entries: [], olderCount: 0 };
  const opened = (id: string, text: string) => ({
    id,
    from: LOCAL.messages[0]!.from,
    to: LOCAL.messages[0]!.to,
    subject: id,
    date: LOCAL.messages[0]!.createdAt,
    text,
  });
  const heading = (el: EmailScreen) => q(el, "h1")!;
  const below = (upper: HTMLElement, lower: HTMLElement) =>
    expect(lower.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      upper.getBoundingClientRect().bottom,
    );

  async function mountApi(client: DashboardApi) {
    const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
      api: client,
      canReadCaptured: true,
    });
    return el;
  }

  /**
   * Waits until both reads have failed to reach the box and the page panel speaks for both.
   * `section` is every word of the Couldn't deliver section; without it, no section may be drawn.
   */
  const bothUnreachable = (el: EmailScreen, client: DashboardApi, section?: string) =>
    vi.waitFor(() => {
      for (const read of [client.getEmailInbox, client.getEmailFailures])
        expect(vi.mocked(read).mock.settledResults.at(-1)?.type).toBe("rejected");
      expect(panelWords(el, "connection-error")).toBe("Can't reach the box.");
      expect(q(el, "[data-test=email-failures-loading]")).toBeNull();
      expect(panels(el)).toHaveLength(1);
      expect(q(el, "section")?.textContent?.replace(/\s+/g, " ").trim()).toBe(section);
    });
  const NOT_DELIVERED: EmailFailures = {
    entries: ["first@example.test", "second@example.test"].map((recipient, at) => ({
      messageId: `failure-${at + 1}`,
      recipient,
      class: "invoice",
      failedAt: "2026-12-01T10:15:00.000Z",
      reason: "hard_bounce",
      retry: "available",
    })),
    olderCount: 2,
  };
  it("floats the unavailable inbox notice below the failed deliveries heading", async () => {
    const address = location.href;
    const state: unknown = history.state;
    history.replaceState(null, "", "/email/message/mail-1");
    onTestFinished(() => history.replaceState(state, "", address));
    const client = api({ mode: "smtp", messages: [], count: 0 });
    vi.mocked(client.getEmailFailures).mockResolvedValue(NOT_DELIVERED);
    const el = await mountApi(client);
    await expect.poll(() => q(el, "section h2")).toBeTruthy();
    const notice = q(el, ".list-refusal wt-banner")!;
    expect(notice.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      q(el, "section h2")!.getBoundingClientRect().bottom,
    );
  });

  const PAUSE = { pauseId: "pause-1", operatorRequired: false };
  async function mountLive(failures: EmailFailures | null) {
    const liveData = new LiveData();
    const client = Object.assign(api(), { liveData });
    vi.mocked(client.getEmailFailures).mockResolvedValue(failures);
    const el = await mountApi(client);
    await vi.waitFor(() => {
      expect(q(el, "[data-test=message-mail-1]")).not.toBeNull();
      expect(q(el, "[data-test=email-failures-loading]")).toBeNull();
    });
    return { el, client, liveData };
  }

  it("shows a failed first inbox read in the inbox's place, and Try again reads it and moves focus to the heading", async () => {
    const client = api();
    vi.mocked(client.getEmailInbox).mockRejectedValueOnce({ code: "server.internal" });
    const el = await mountApi(client);
    await vi.waitFor(() =>
      expect(panelWords(el, "inbox-read-error")).toBe("Email could not be loaded."),
    );
    expect(q(el, "[data-test=inbox-read-error] .first-read-notice.inline")).not.toBeNull();
    expect(q(el, "[data-test=refresh]")).toBeNull();

    await pressTryAgain(el, "inbox-read-error");

    await vi.waitFor(() => expect(q(el, "[data-test=message-mail-1]")).not.toBeNull());
    expect(panels(el)).toHaveLength(0);
    expect(client.getEmailInbox).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(heading(el)));
  });

  it("says in Spanish what could not be loaded", async () => {
    setLocale("es-ES");
    const client = api();
    vi.mocked(client.getEmailInbox).mockRejectedValue({ code: "server.internal" });
    vi.mocked(client.getEmailFailures).mockRejectedValue({ code: "server.internal" });
    const el = await mountApi(client);
    await vi.waitFor(() =>
      expect(panelWords(el, "inbox-read-error")).toBe(es["email.load_failed"]),
    );
    expect(panelWords(el, "failures-read-error")).toBe(es["email.failures.load_failed"]);
  });

  it("keeps the captured messages usable under a later failed read's panel, and Refresh still reads", async () => {
    const client = api(TWO);
    const el = await mountApi(client);
    await vi.waitFor(() => expect(q(el, "[data-test=message-mail-1]")).not.toBeNull());
    vi.mocked(client.getEmailInbox).mockRejectedValueOnce({ code: "server.internal" });
    q(el, "[data-test=refresh]")!.click();
    await vi.waitFor(() =>
      expect(panelWords(el, "inbox-read-error")).toBe("Email could not be loaded."),
    );

    const panel = q(el, "[data-test=inbox-read-error]")!;
    below(q(el, "[data-test=local-capture]")!, panel);
    below(panel, q(el, ".toolbar")!);
    const list = q(el, ".message-list")!;
    expect(list.checkVisibility({ opacityProperty: true })).toBe(true);
    for (let at: Element | null = list; at; at = at.parentElement)
      expect(getComputedStyle(at).opacity).toBe("1");
    await userEvent.click(q(el, "[data-test=message-mail-1]")!);
    await vi.waitFor(() => expect(q(el, "[data-test=message-body]")).not.toBeNull());
    expect(panels(el)).toHaveLength(1);

    q(el, "[data-test=refresh]")!.click();
    await vi.waitFor(() => expect(panels(el)).toHaveLength(0));
    expect(q(el, "[data-test=message-mail-2]")).not.toBeNull();
    expect(client.getEmailInbox).toHaveBeenCalledTimes(3);
  });

  it("puts a later failed read's panel under the delivery line when mail is not captured", async () => {
    const liveData = new LiveData();
    const client = Object.assign(api({ mode: "smtp", count: 0, messages: [] }), { liveData });
    const el = await mountApi(client);
    await vi.waitFor(() => expect(q(el, "[data-test=smtp]")).not.toBeNull());
    vi.mocked(client.getEmailInbox).mockRejectedValueOnce({ code: "server.internal" });
    liveData.invalidate([{ type: "email_inbox" }]);
    await vi.waitFor(() =>
      expect(panelWords(el, "inbox-read-error")).toBe("Email could not be loaded."),
    );
    below(q(el, "[data-test=smtp]")!, q(el, "[data-test=inbox-read-error]")!);
  });

  it("shows the failures list's own reason in its place, and Try again reads only that list", async () => {
    const client = api();
    vi.mocked(client.getEmailFailures)
      .mockRejectedValueOnce({ code: "cloud.unavailable" })
      .mockResolvedValue(FEED);
    const el = await mountApi(client);
    await vi.waitFor(() =>
      expect(panelWords(el, "failures-read-error")).toBe(
        "Delivery failures could not be loaded. Waitron could not reach Cloud or verify its reply.",
      ),
    );
    expect(panels(el)).toHaveLength(1);
    expect(q(el, "section h2")?.textContent).toBe("Couldn't deliver");
    expect(q(el, "[data-test=failures-empty]")).toBeNull();

    await pressTryAgain(el, "failures-read-error");

    await vi.waitFor(() =>
      expect(q(el, "[data-test=failures-empty] .empty-read-message")?.textContent).toBe(
        "No delivery failures in the last 31 days.",
      ),
    );
    expect(panels(el)).toHaveLength(0);
    expect(client.getEmailFailures).toHaveBeenCalledTimes(2);
    expect(client.getEmailInbox).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(heading(el)));
  });

  it("shows one panel when neither the inbox nor the failures list can reach the box, and its Try again reads both", async () => {
    const client = api();
    vi.mocked(client.getEmailInbox).mockRejectedValueOnce(UNREACHABLE);
    vi.mocked(client.getEmailFailures).mockRejectedValueOnce(UNREACHABLE).mockResolvedValue(FEED);
    const el = await mountApi(client);
    await bothUnreachable(el, client);
    expect(el.shadowRoot!.textContent).not.toContain("Couldn't deliver");

    await pressTryAgain(el, "connection-error");

    await vi.waitFor(() => {
      expect(q(el, "[data-test=message-mail-1]")).not.toBeNull();
      expect(q(el, "[data-test=failures-empty]")).not.toBeNull();
    });
    expect(panels(el)).toHaveLength(0);
    expect(client.getEmailInbox).toHaveBeenCalledTimes(2);
    expect(client.getEmailFailures).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(heading(el)));
  });

  it("waits for the last reply before returning focus to Email", async () => {
    let finish!: (feed: EmailFailures) => void;
    const client = api();
    vi.mocked(client.getEmailInbox).mockRejectedValueOnce(UNREACHABLE);
    vi.mocked(client.getEmailFailures)
      .mockRejectedValueOnce(UNREACHABLE)
      .mockReturnValue(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
    const el = await mountApi(client);
    await bothUnreachable(el, client);

    await pressTryAgain(el, "connection-error");

    await vi.waitFor(() => expect(q(el, "[data-test=message-mail-1]")).not.toBeNull());
    expect(client.getEmailFailures).toHaveBeenCalledTimes(2);
    expect(el.shadowRoot!.activeElement).not.toBe(heading(el));
    finish(FEED);
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(heading(el)));
  });

  it("retries all four disconnected reads above the guide and ignores a late message after switching", async () => {
    const liveData = new LiveData();
    const settings = vi
      .fn()
      .mockRejectedValueOnce(UNREACHABLE)
      .mockResolvedValue({ mode: "smtp", editable: false });
    const client = Object.assign(api(TWO), { liveData, getEmailSettings: settings });
    const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
      api: client,
      canReadCaptured: true,
      canManage: true,
    });
    await vi.waitFor(() => expect(q(el, "[data-test=message-mail-1]")).not.toBeNull());
    let fail!: () => void;
    vi.mocked(client.getTestEmail)
      .mockRejectedValueOnce(UNREACHABLE)
      .mockReturnValueOnce(
        new Promise((_, reject) => {
          fail = () => reject(UNREACHABLE);
        }),
      );
    q(el, "[data-test=message-mail-2]")!.click();
    vi.mocked(client.getEmailInbox).mockRejectedValueOnce(UNREACHABLE);
    vi.mocked(client.getEmailFailures).mockRejectedValueOnce(UNREACHABLE);
    liveData.refresh();
    await bothUnreachable(el, client);
    expect(heading(el).nextElementSibling).toBe(q(el, "[data-test=connection-error]"));
    expect(
      q(el, "dashboard-email-settings-panel")!.shadowRoot!.querySelector(
        "[data-first-read-failed]",
      ),
    ).toBeNull();
    expect(q(el, "dashboard-email-settings-panel")!.shadowRoot!.querySelector(".card")).toBeNull();
    await pressTryAgain(el, "connection-error");
    expect(vi.mocked(client.getTestEmail).mock.calls).toEqual([["mail-2"], ["mail-2"]]);
    expect(settings).toHaveBeenCalledTimes(2);
    expect(client.getEmailInbox).toHaveBeenCalledTimes(3);
    expect(client.getEmailFailures).toHaveBeenCalledTimes(3);
    q(el, "[data-test=message-mail-1]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=message-body]")).not.toBeNull());
    fail();
    await vi.mocked(client.getTestEmail).mock.results[1]!.value.catch(() => undefined);
    await el.updateComplete;
    expect(panels(el)).toHaveLength(0);
    expect(q(el, "[data-test=message-body]")).not.toBeNull();
  });

  it("lets a system manager retry guest messages from the page outside Demo", async () => {
    const guest = vi
      .fn()
      .mockRejectedValueOnce(UNREACHABLE)
      .mockResolvedValue({
        content: { languages: ["en"], defaultLanguage: "en" },
        receiptLocales: ["es-ES"],
        ready: {},
        receipt: {},
        revision: 0,
      });
    const client = Object.assign(api(), {
      getEmailSettings: async () => ({
        mode: "smtp",
        editable: false,
        settings: {
          server: "smtp.example.test",
          port: 465,
          encryption: "tls",
          from: "sender@example.test",
          hasAuthentication: true,
        },
      }),
      getGuestEmailSettings: guest,
    });
    const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
      api: client,
      canManage: true,
      intent: "live",
    });
    const editor = () =>
      q(el, "dashboard-email-settings-panel")!.shadowRoot!.querySelector(
        "dashboard-guest-email-form",
      );
    await vi.waitFor(() => expect(guest).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(panelWords(el, "connection-error")).toBe("Can't reach the box."));
    expect(editor()!.shadowRoot!.querySelector("[data-first-read-failed]")).toBeNull();
    await pressTryAgain(el, "connection-error");
    await vi.waitFor(() =>
      expect(editor()!.shadowRoot!.querySelectorAll("wt-disclosure")).toHaveLength(2),
    );
    expect(panels(el)).toHaveLength(0);
    el.intent = "demo";
    await vi.waitFor(() => expect(editor()).toBeNull());
  });

  it("retries the daily report and inbox together without rereading mail settings", async () => {
    const settings = vi.fn().mockResolvedValue({ mode: "smtp", editable: false });
    const report = vi.fn().mockRejectedValueOnce(UNREACHABLE).mockResolvedValue({
      enabled: false,
      recipients: [],
      recipientIds: [],
      revision: 1,
    });
    const client = Object.assign(api(), {
      getEmailSettings: settings,
      getDailyReportSettings: report,
    });
    vi.mocked(client.getEmailInbox).mockRejectedValueOnce(UNREACHABLE);
    const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
      api: client,
      canManage: true,
      canConfigureDailyReport: true,
    });
    await vi.waitFor(() => expect(report).toHaveBeenCalledOnce());
    const form = q(el, "dashboard-email-settings-panel")!.shadowRoot!.querySelector(
      "dashboard-daily-report-mail-form",
    )!;
    await form.updateComplete;
    await vi.waitFor(() => expect(panelWords(el, "connection-error")).toBe("Can't reach the box."));
    expect(heading(el).nextElementSibling).toBe(q(el, "[data-test=connection-error]"));
    expect(form.shadowRoot!.querySelector("[data-first-read-failed]")).toBeNull();
    await pressTryAgain(el, "connection-error");
    await vi.waitFor(() => expect(form.shadowRoot!.querySelector("wt-switch")).not.toBeNull());
    expect(client.getEmailInbox).toHaveBeenCalledTimes(2);
    expect(settings).toHaveBeenCalledOnce();
    expect(panels(el)).toHaveLength(0);
  });

  it("drops the daily report outage when the report leaves Email", async () => {
    const client = Object.assign(api(), {
      getEmailSettings: vi.fn().mockResolvedValue({ mode: "smtp", editable: false }),
      getDailyReportSettings: vi.fn().mockRejectedValue(UNREACHABLE),
    });
    const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
      api: client,
      canManage: true,
      canConfigureDailyReport: true,
    });
    await vi.waitFor(() => expect(panelWords(el, "connection-error")).toBe("Can't reach the box."));
    el.canConfigureDailyReport = false;
    await vi.waitFor(() => expect(panels(el)).toHaveLength(0));
  });

  it("retries settings alone without captured access and drops its panel on lost access", async () => {
    const settings = vi.fn().mockRejectedValue(UNREACHABLE);
    const client = Object.assign(api(), { getEmailSettings: settings });
    const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
      api: client,
      canManage: true,
    });
    await vi.waitFor(() => expect(panelWords(el, "connection-error")).toBe("Can't reach the box."));
    await pressTryAgain(el, "connection-error");
    expect(settings).toHaveBeenCalledTimes(2);
    expect(client.getEmailInbox).toHaveBeenCalledTimes(1);
    expect(client.getEmailFailures).not.toHaveBeenCalled();
    el.canManage = false;
    await el.updateComplete;
    expect(panels(el)).toHaveLength(0);
    settings.mockReturnValueOnce(new Promise(() => {}));
    el.canManage = true;
    await el.updateComplete;
    expect(settings).toHaveBeenCalledTimes(3);
    expect(panels(el)).toHaveLength(0);
  });

  it("shows the page panel when only the failures list cannot reach the box", async () => {
    const client = api();
    vi.mocked(client.getEmailFailures).mockRejectedValue(UNREACHABLE);
    const el = await mountApi(client);
    await vi.waitFor(() => expect(panelWords(el, "connection-error")).toBe("Can't reach the box."));
    await vi.waitFor(() => expect(q(el, "[data-test=message-mail-1]")).not.toBeNull());
    expect(panels(el)).toHaveLength(1);
  });

  it("gives each read its own panel when only one of them cannot reach the box", async () => {
    const client = api();
    vi.mocked(client.getEmailInbox).mockRejectedValue(UNREACHABLE);
    vi.mocked(client.getEmailFailures).mockRejectedValue({ code: "cloud.unavailable" });
    const el = await mountApi(client);
    await vi.waitFor(() => expect(panels(el)).toHaveLength(2));
    await pressTryAgain(el, "connection-error");
    await vi.waitFor(() => expect(client.getEmailInbox).toHaveBeenCalledTimes(2));
    expect(client.getEmailFailures).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["for its own reason", { code: "cloud.unavailable" }, "failures-read-error"],
    ["because the box cannot be reached", UNREACHABLE, "connection-error"],
  ])(
    "keeps the failed deliveries and an open Retry email usable when they fail to load again %s",
    async (_why, error, panel) => {
      const { el, client, liveData } = await mountLive(NOT_DELIVERED);
      const send = vi
        .fn()
        .mockResolvedValueOnce({ status: "refused" })
        .mockResolvedValue({ status: "queued" });
      Object.assign(client, { retryEmailFailure: send });
      const rows = () => [...el.shadowRoot!.querySelectorAll<HTMLElement>(".failure-row")];
      const result = (at: number) =>
        rows()[at]!.querySelector("wt-notice, .form-message")?.textContent?.trim();
      const field = page.getByRole("textbox", { name: /Type the full email address/ });
      const retry = page.getByRole("button", { name: "Retry email" });
      const submit = page.getByRole("button", { name: "Send retry" });
      await retry.first().click();
      await field.fill("first@example.test");
      await submit.click();
      await vi.waitFor(() => expect(result(0)).toBe(t("email.retry.refused")));
      await retry.nth(1).click();
      await field.fill("second@exam");
      const form = q(el, ".retry-form")!;
      const keptOpen = async () => {
        expect(q(el, ".retry-form")).toBe(form);
        await expect.element(field).toHaveValue("second@exam");
        expect(field.element().matches(":focus")).toBe(true);
        expect(result(0)).toBe(t("email.retry.refused"));
        expect(el.shadowRoot!.textContent).toContain("2 more in the last 31 days.");
      };

      vi.mocked(client.getEmailFailures).mockRejectedValue(error);
      if (error === UNREACHABLE) vi.mocked(client.getEmailInbox).mockRejectedValue(error);
      liveData.refresh();
      await vi.waitFor(() => {
        expect(vi.mocked(client.getEmailFailures).mock.settledResults.at(-1)?.type).toBe(
          "rejected",
        );
        expect(panelWords(el, panel)).toBeTruthy();
        expect(panels(el)).toHaveLength(1);
      });
      expect(q(el, "section h2")?.textContent).toBe("Couldn't deliver");
      await keptOpen();
      for (let at: Element | null = rows()[0]!; at; at = at.parentElement)
        expect(getComputedStyle(at).opacity).toBe("1");

      vi.mocked(client.getEmailFailures).mockResolvedValue(NOT_DELIVERED);
      vi.mocked(client.getEmailInbox).mockResolvedValue(LOCAL);
      liveData.refresh();
      await vi.waitFor(() => expect(panels(el)).toHaveLength(0));
      await keptOpen();

      vi.mocked(client.getEmailFailures).mockRejectedValue(error);
      liveData.refresh();
      await vi.waitFor(() => expect(panels(el)).toHaveLength(1));
      await field.fill("second@example.test");
      await submit.click();
      await vi.waitFor(() => expect(result(1)).toBe(t("email.retry.queued")));
      expect(send).toHaveBeenLastCalledWith("failure-2", "second@example.test");
    },
  );

  it("ignores an earlier Retry email answer while a newer attempt on the same row is still being sent", async () => {
    const { el, client } = await mountLive(NOT_DELIVERED);
    let answerEarlier!: (result: EmailRetryResult) => void;
    let refuseNewer!: (error: unknown) => void;
    const send = vi
      .fn()
      .mockReturnValueOnce(new Promise((resolve) => (answerEarlier = resolve)))
      .mockReturnValueOnce(new Promise((_resolve, reject) => (refuseNewer = reject)));
    client.retryEmailFailure = send;
    const field = page.getByRole("textbox", { name: /Type the full email address/ });
    const sending = page.getByRole("button", { name: t("email.retry.sending") });
    const startRetry = async () => {
      await page.getByRole("button", { name: "Retry email" }).first().click();
      await field.fill("first@example.test");
      await page.getByRole("button", { name: "Send retry" }).click();
      await expect.element(sending).toBeVisible();
    };
    await startRetry();
    el.canReadCaptured = false;
    await el.updateComplete;
    el.canReadCaptured = true;
    await startRetry();
    expect(send).toHaveBeenCalledTimes(2);

    answerEarlier({ status: "queued" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    const row = q(el, ".failure-row")!;
    expect(row.querySelector(".retry-form")).not.toBeNull();
    await expect.element(field).toBeDisabled();
    await expect.element(sending).toBeVisible();

    refuseNewer({ code: "email.retry_unavailable" });
    const refusal = page.elementLocator(row).getByText(codeMessage("email.retry_unavailable"));
    await expect.element(refusal).toBeVisible();
    expect(row.querySelector(".retry-form")).not.toBeNull();
    expect(row.textContent).not.toContain(t("email.retry.queued"));
  });

  it.each([
    ["rows", NOT_DELIVERED.entries],
    ["no rows", []],
  ])(
    "draws neither the paused-mail card nor the empty sentence while the failed deliveries fail to load again over %s",
    async (_kept, entries) => {
      const { el, client, liveData } = await mountLive({ entries, olderCount: 0, pause: PAUSE });
      const empties = entries.length === 0 ? 1 : 0;
      const drawn = () => ({
        cards: el.shadowRoot!.querySelectorAll(".pause").length,
        empties: el.shadowRoot!.querySelectorAll("[data-test=failures-empty]").length,
        rows: el.shadowRoot!.querySelectorAll(".failure-row").length,
      });
      expect(drawn()).toEqual({ cards: 1, empties, rows: entries.length });

      vi.mocked(client.getEmailFailures).mockRejectedValueOnce({ code: "cloud.unavailable" });
      liveData.refresh();
      await vi.waitFor(() => expect(panelWords(el, "failures-read-error")).toBeTruthy());
      expect(drawn()).toEqual({ cards: 0, empties: 0, rows: entries.length });

      liveData.refresh();
      await vi.waitFor(() => expect(panels(el)).toHaveLength(0));
      expect(drawn()).toEqual({ cards: 1, empties, rows: entries.length });
    },
  );

  it.each([
    ["the box keeps no such list", null],
    ["the list was empty", FEED],
    ["only paused mail was shown", { ...FEED, pause: PAUSE }],
  ])(
    "does not draw Couldn't deliver beside the kept messages once neither read can reach the box and %s",
    async (_before, failures) => {
      const { el, client, liveData } = await mountLive(failures);
      vi.mocked(client.getEmailInbox).mockRejectedValue(UNREACHABLE);
      vi.mocked(client.getEmailFailures).mockRejectedValue(UNREACHABLE);
      liveData.refresh();
      await bothUnreachable(el, client);
      expect(q(el, "[data-test=message-mail-1]")).not.toBeNull();
    },
  );

  it.each([
    ["resumed", "Waitron Cloud resumed sending."],
    ["failed", "Waitron Cloud could not resume sending."],
  ])(
    "keeps Couldn't deliver for the Resume sending result (%s) when neither read can reach the box",
    async (outcome, words) => {
      const { el, client, liveData } = await mountLive({ ...FEED, pause: PAUSE });
      client.resumePaidMail =
        outcome === "failed"
          ? vi.fn().mockRejectedValue(UNREACHABLE)
          : vi.fn().mockResolvedValue({ status: "resumed" });
      await page.getByRole("button", { name: "Resume sending" }).click();
      await expect.element(page.getByText(words)).toBeVisible();

      vi.mocked(client.getEmailInbox).mockRejectedValue(UNREACHABLE);
      vi.mocked(client.getEmailFailures).mockRejectedValue(UNREACHABLE);
      liveData.refresh();
      await bothUnreachable(el, client, `Couldn't deliver ${words}`);
    },
  );

  it("draws a captured message's words in the page's own typeface and size", async () => {
    const el = await mountApi(api());
    await vi.waitFor(() => expect(q(el, "[data-test=message-mail-1]")).not.toBeNull());
    const font = (selector: string) => {
      const { fontFamily, fontSize, lineHeight } = getComputedStyle(q(el, selector)!);
      return { fontFamily, fontSize, lineHeight };
    };
    expect(font("[data-test=message-mail-1] strong")).toEqual(font("[data-test=local-capture]"));
    expect(font("[data-test=message-mail-1] span")).toEqual(font("[data-test=local-capture]"));
  });

  it("shows a message that fails to open where the message goes, and Try again opens that message", async () => {
    const client = api(TWO);
    vi.mocked(client.getTestEmail)
      .mockResolvedValueOnce(opened("mail-1", "First body"))
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValueOnce(opened("mail-2", "Second body"));
    const el = await mountApi(client);
    await vi.waitFor(() => expect(q(el, "[data-test=message-mail-1]")).not.toBeNull());
    q(el, "[data-test=message-mail-1]")!.click();
    await vi.waitFor(() =>
      expect(q(el, "[data-test=message-body]")?.textContent).toBe("First body"),
    );

    q(el, "[data-test=message-mail-2]")!.click();
    await vi.waitFor(() =>
      expect(panelWords(el, "message-read-error")).toBe("The message could not be loaded."),
    );
    expect(q(el, "[data-test=message-body]")).toBeNull();
    below(q(el, ".message-list")!, q(el, "[data-test=message-read-error]")!);

    await pressTryAgain(el, "message-read-error");
    await vi.waitFor(() =>
      expect(q(el, "[data-test=message-body]")?.textContent).toBe("Second body"),
    );
    expect(vi.mocked(client.getTestEmail).mock.calls).toEqual([["mail-1"], ["mail-2"], ["mail-2"]]);
    expect(panels(el)).toHaveLength(0);
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(heading(el)));
  });

  it("clears a message's failure as soon as another message is opened, without the message shown before it", async () => {
    const client = api(TWO);
    let answer!: (message: ReturnType<typeof opened>) => void;
    vi.mocked(client.getTestEmail)
      .mockResolvedValueOnce(opened("mail-1", "First body"))
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockReturnValueOnce(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
    const el = await mountApi(client);
    await vi.waitFor(() => expect(q(el, "[data-test=message-mail-1]")).not.toBeNull());
    q(el, "[data-test=message-mail-1]")!.click();
    await vi.waitFor(() => expect(q(el, "[data-test=message-body]")).not.toBeNull());
    q(el, "[data-test=message-mail-2]")!.click();
    await vi.waitFor(() => expect(panels(el)).toHaveLength(1));

    q(el, "[data-test=message-mail-1]")!.click();
    await el.updateComplete;
    expect(panels(el)).toHaveLength(0);
    expect(q(el, "[data-test=message-body]")).toBeNull();
    answer(opened("mail-1", "First body again"));
    await vi.waitFor(() =>
      expect(q(el, "[data-test=message-body]")?.textContent).toBe("First body again"),
    );
  });

  it("draws each empty sentence unboxed inside its list's frame", async () => {
    const client = api({ ...LOCAL, count: 0, messages: [] });
    vi.mocked(client.getEmailFailures).mockResolvedValue(FEED);
    const el = await mountApi(client);
    for (const [list, words] of [
      ["inbox-empty", "No captured messages yet."],
      ["failures-empty", "No delivery failures in the last 31 days."],
    ]) {
      await vi.waitFor(() => expect(q(el, `[data-test=${list}]`)).not.toBeNull());
      const frame = q(el, `[data-test=${list}]`)!;
      const sentence = frame.querySelector(".empty-read-message")!;
      expect(sentence.textContent).toBe(words);
      expect(getComputedStyle(frame).borderTopWidth).toBe("1px");
      expect(getComputedStyle(sentence).borderTopWidth).toBe("0px");
    }
  });

  it.each(["answer", "failure"] as const)(
    "never replaces a newer message with an older message's late %s",
    async (late) => {
      const client = api(TWO);
      let settle!: () => void;
      vi.mocked(client.getTestEmail)
        .mockReturnValueOnce(
          new Promise((resolve, reject) => {
            settle = () =>
              late === "answer"
                ? resolve(opened("mail-1", "First body"))
                : reject({ code: "server.internal" });
          }),
        )
        .mockResolvedValueOnce(opened("mail-2", "Second body"));
      const el = await mountApi(client);
      await vi.waitFor(() => expect(q(el, "[data-test=message-mail-1]")).not.toBeNull());
      q(el, "[data-test=message-mail-1]")!.click();
      q(el, "[data-test=message-mail-2]")!.click();
      await vi.waitFor(() =>
        expect(q(el, "[data-test=message-body]")?.textContent).toBe("Second body"),
      );

      settle();
      await new Promise((resolve) => setTimeout(resolve, 0));
      await el.updateComplete;
      expect(q(el, "[data-test=message-body]")?.textContent).toBe("Second body");
      expect(panels(el)).toHaveLength(0);
    },
  );

  it("drops a message's failure when the permission to read messages is removed", async () => {
    const client = api();
    vi.mocked(client.getTestEmail).mockRejectedValue({ code: "server.internal" });
    const el = await mountApi(client);
    await vi.waitFor(() => expect(q(el, "[data-test=message-mail-1]")).not.toBeNull());
    q(el, "[data-test=message-mail-1]")!.click();
    await vi.waitFor(() => expect(panels(el)).toHaveLength(1));
    el.canReadCaptured = false;
    await el.updateComplete;
    el.canReadCaptured = true;
    await el.updateComplete;
    expect(q(el, "[data-test=message-mail-1]")).not.toBeNull();
    expect(panels(el)).toHaveLength(0);
  });
});

describe("captured email addresses", () => {
  function visit(pathname: string) {
    const address = location.href;
    const state: unknown = history.state;
    history.replaceState(null, "", pathname);
    onTestFinished(() => history.replaceState(state, "", address));
  }

  it.each([0, 50])(
    "opens an older message outside %i rows with its account link",
    async (length) => {
      visit("/email/message/mail-1");
      const messages = Array.from({ length }, (_, i) => ({
        ...LOCAL.messages[0]!,
        id: "recent-" + i,
      }));
      const { el, api: client } = await mount({ ...LOCAL, count: length + 1, messages });
      await expect
        .poll(() => q(el, "[data-test=message-body]")?.getBoundingClientRect().top)
        .toBeLessThan(innerHeight);
      expect(client.getTestEmail).toHaveBeenCalledWith("mail-1");
      expect(q(el, "[data-test=message-body]")?.textContent).toContain("token=secret");
      expect(q(el, "[data-test=message-link]")).not.toBeNull();
    },
  );

  it("retries the same message link after a temporary failure", async () => {
    visit("/email");
    const { el, api: client } = await mount();
    vi.mocked(client.getTestEmail).mockRejectedValueOnce({ code: "server.internal" });
    q(el, ".message-list a")!.click();
    await expect.poll(() => q(el, "[data-test=message-read-error]")).toBeTruthy();
    q(el, ".message-list a")!.click();
    await expect.poll(() => q(el, "article")).toBeTruthy();
    expect(client.getTestEmail).toHaveBeenCalledTimes(2);
  });
  it("keeps the inbox address without reading the message when the person keeps a draft", async () => {
    visit("/email");
    const request = vi.fn(async () => "kept" as const);
    const guard = new NavigationGuard(window, { isDirty: () => true, request });
    onTestFinished(() => guard.dispose());
    const { el, api: client } = await mount();
    q(el, ".message-list a")!.click();
    await expect.poll(() => request.mock.calls.length).toBe(1);
    expect(location.pathname).toBe("/email");
    expect(client.getTestEmail).not.toHaveBeenCalled();
  });
  it("opens the message link with one history entry", async () => {
    visit("/email");
    const { el } = await mount();
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => {
      push.mockRestore();
    });
    const link = q(el, "a[data-test=message-mail-1]");
    expect(link?.getAttribute("href")).toBe("/email/message/mail-1");
    link!.click();
    await expect.poll(() => q(el, "article")).toBeTruthy();
    expect(location.pathname).toBe("/email/message/mail-1");
    expect(push).toHaveBeenCalledOnce();
  });

  it.each([
    [false, "local_capture"],
    [true, "smtp"],
    [false, "smtp"],
  ] as const)("does not read a message with permission %s in %s", async (allowed, mode) => {
    visit("/email/message/mail-1");
    const client = api({ mode, count: 0, messages: [] });
    const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
      api: client,
      canReadCaptured: allowed,
    });
    await expect.poll(() => q(el, ".status")).toBeTruthy();
    expect(client.getTestEmail).not.toHaveBeenCalled();
    expect(q(el, "article")).toBeNull();
    expect(location.pathname).toBe("/email");
    const button = q(el, "[data-test=message-admin-sign-in]");
    if (mode !== "local_capture") expect(button).toBeNull();
    else {
      expect(button?.textContent?.trim()).toBe(t("staff.sign_in_as_admin"));
      const notice = q(el, ".form-message")!;
      expect(notice?.textContent).toContain(codeMessage("authorization.not_permitted"));
      expect(button!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        notice.getBoundingClientRect().bottom,
      );
      const signIn = vi.fn();
      el.addEventListener("admin-sign-in", signIn);
      button!.click();
      expect(signIn).toHaveBeenCalledOnce();
    }
  });
  it("clears a missing address and keeps the inbox with its reason", async () => {
    visit("/email/message/gone");
    const client = api();
    vi.mocked(client.getTestEmail).mockRejectedValue({ code: "email.message_not_found" });
    const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
      api: client,
      canReadCaptured: true,
    });
    await expect.poll(() => q(el, ".message-list")).toBeTruthy();
    expect(location.pathname).toBe("/email");
    const notice = q(el, ".list-refusal wt-banner")!;
    expect(getComputedStyle(notice).position).toBe("absolute");
    expect(notice.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      q(el, "[data-test=refresh]")!.getBoundingClientRect().bottom,
    );
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(".list-refusal wt-banner")
        ?.message,
    ).toBe(codeMessage("email.message_not_found"));
  });

  it("ignores an addressed message returned after permission loss", async () => {
    visit("/email/message/mail-1");
    const client = api();
    const read = api().getTestEmail("mail-1");
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const reply = pending.then(() => read);
    vi.mocked(client.getTestEmail).mockReturnValue(reply);
    const { el } = await mountWidget<EmailScreen>("dashboard-email-screen", {
      api: client,
      canReadCaptured: true,
    });
    await expect.poll(() => vi.mocked(client.getTestEmail).mock.calls.length).toBe(1);
    el.canReadCaptured = false;
    await el.updateComplete;
    el.canReadCaptured = true;
    await el.updateComplete;
    finish();
    await reply;
    await el.updateComplete;
    expect(q(el, "article")).toBeNull();
    expect(location.pathname).toBe("/email");
  });
});
