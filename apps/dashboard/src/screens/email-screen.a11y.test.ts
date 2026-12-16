import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DashboardApi } from "../api/client.js";
import type { EmailInbox } from "../api/email-theme-api.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import "./email-screen.js";
import type { EmailScreen } from "./email-screen.js";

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

function stubApi(inbox: EmailInbox): DashboardApi {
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

async function flush(el: EmailScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("email-screen a11y (%s theme)", (theme) => {
  it.each([
    LOCAL,
    { mode: "smtp", count: 0, messages: [] } as EmailInbox,
    { mode: "unconfigured", count: 0, messages: [] } as EmailInbox,
  ])("renders the $mode state accessibly", async (inbox) => {
    const { el, host } = await mountWidget<EmailScreen>(
      "dashboard-email-screen",
      { api: stubApi(inbox), canReadCaptured: true },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("renders the failed loads accessibly", async () => {
    const api = stubApi(LOCAL);
    const refused = { code: "server.internal" };
    vi.mocked(api.getEmailInbox).mockResolvedValueOnce(LOCAL).mockRejectedValue(refused);
    vi.mocked(api.getEmailFailures).mockRejectedValue(refused);
    vi.mocked(api.getTestEmail).mockRejectedValue(refused);
    const { el, host } = await mountWidget<EmailScreen>(
      "dashboard-email-screen",
      { api, canReadCaptured: true },
      theme,
    );
    await flush(el);
    for (const button of ["refresh", "message-mail-1"])
      el.shadowRoot!.querySelector<HTMLElement>(`[data-test=${button}]`)!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelectorAll("[data-first-read-failed]")).toHaveLength(3);
    await expectNoA11yViolations(host);
  });

  it("renders failed deliveries kept under a failed load's panel, with Retry email open, accessibly", async () => {
    const api = Object.assign(stubApi(LOCAL), { liveData: new LiveData() });
    vi.mocked(api.getEmailFailures)
      .mockResolvedValueOnce({
        entries: [
          {
            messageId: "failure-1",
            recipient: "buyer@example.test",
            class: "invoice",
            failedAt: "2026-12-01T10:15:00.000Z",
            reason: "hard_bounce",
            retry: "available",
          },
        ],
        olderCount: 2,
      })
      .mockRejectedValue({ code: "server.internal" });
    const { el, host } = await mountWidget<EmailScreen>(
      "dashboard-email-screen",
      { api, canReadCaptured: true },
      theme,
    );
    const find = (selector: string) => el.shadowRoot!.querySelector<HTMLElement>(selector);
    await vi.waitFor(() => expect(find(".retry-action wt-button")).not.toBeNull());
    find(".retry-action wt-button")!.click();
    api.liveData.refresh();
    await vi.waitFor(() => expect(find("[data-first-read-failed]")).not.toBeNull());
    expect(find(".failure-row .retry-form")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("renders an opened captured message accessibly", async () => {
    const { el, host } = await mountWidget<EmailScreen>(
      "dashboard-email-screen",
      { api: stubApi(LOCAL), canReadCaptured: true },
      theme,
    );
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=message-mail-1]")!.click();
    await flush(el);
    await expectNoA11yViolations(host);
  });
});
