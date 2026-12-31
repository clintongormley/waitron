import { cloudOwnerRecoveryRequest as request } from "../testing/cloud-owner-recovery-request.js";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  openDisclosure,
  mountWidget,
  expectNoA11yViolations,
} from "../widgets/test-helpers.js";
import { DashboardApi } from "../api/client.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { CloudServicesScreen } from "./cloud-services-screen.js";
const previousLocale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(previousLocale);
});

async function fixture(
  locale: "en" | "es" = "en",
  theme: "light" | "dark" = "light",
  named = true,
) {
  setLocale(locale);
  const calls: { action: string; method: string | undefined; body: unknown }[] = [];
  const status = {
    state: "complete",
    configured: true,
    isPrimary: true,
    isRemote: false,
    environment: "test",
    code: "",
    requestId: "pairing",
    ...(named
      ? {
          organisationName: "Sun Group",
          legalBusinessName: "Sun Hospitality",
          venueName: "Bar Sol",
        }
      : {}),
    registration: {
      organisationId: request.organisationId,
      legalBusinessId: request.legalBusinessId,
      venueId: request.venueId,
      installationId: request.installationId as string,
    },
  };
  let answer = async (action: string) =>
    Response.json(
      action === "read"
        ? { requests: [request] }
        : { requestId: request.requestId, state: action === "approve" ? "approved" : "refused" },
    );
  const api = new DashboardApi("", async (url, init) => {
    if (String(url).includes("/owner-recovery/")) {
      const action = String(url).split("/").at(-1)!;
      calls.push({ action, method: init?.method, body: JSON.parse(String(init?.body)) });
      return answer(action);
    }
    if (String(url).endsWith("/status") || String(url).endsWith("/refresh"))
      return Response.json(status);
    return Response.json({ error: { code: "cloud.unavailable", params: {} } }, { status: 503 });
  });
  const mounted = await mountWidget<CloudServicesScreen>(
    "dashboard-cloud-services-screen",
    {
      api,
    },
    theme,
  );
  const find = (id: string) =>
    mounted.el.shadowRoot!.querySelector<HTMLElement>(`#${id}, [id^="${id}-"]`)!;
  const panel = () =>
    mounted.el.shadowRoot!.querySelector<HTMLElement>("[data-test=cloud-recovery]")!;
  const close = async () => {
    const modal = panel().closest("wt-modal")!;
    const closed = new Promise((resolve) =>
      modal.addEventListener("wt-close", resolve, { once: true }),
    );
    await userEvent.click(modal.querySelector<HTMLElement>("wt-button[slot=footer]")!);
    await closed;
  };
  const recover = async () => {
    const more = mounted.el.shadowRoot!.querySelector("wt-disclosure")!;
    expect(more).not.toBeNull();
    if (panel().closest("wt-modal")!.open) await close();
    await openDisclosure(more);
    await userEvent.click(find("recovery-row").shadowRoot!.querySelector("button")!);
    await expect.poll(() => panel().closest("wt-modal")!.open).toBe(true);
  };
  return {
    ...mounted,
    panel,
    recover,
    close,
    calls,
    status,
    find,
    answer: (next: typeof answer) => {
      answer = next;
    },
  };
}
it.each([
  ["en", "light"],
  ["en", "dark"],
  ["es", "light"],
  ["es", "dark"],
] as const)("loads and cancels with accessible identities in %s/%s", async (locale, theme) => {
  const f = await fixture(locale, theme);
  await expect.poll(() => f.find("recovery-row")).not.toBeNull();
  expect(f.calls).toEqual([]);
  await f.recover();
  await expect.poll(() => f.find("recovery-approve")).not.toBeNull();
  expect(f.calls).toEqual([{ action: "read", method: "POST", body: {} }]);
  if (locale === "en")
    expect(f.panel().querySelector("p")!.textContent).toBe(
      "Check the account and venue before deciding.",
    );
  for (const value of [
    request.email,
    request.accountId,
    request.venueId,
    request.legalBusinessId,
    "Bar Sol",
    "Sun Hospitality",
  ])
    expect(f.el.shadowRoot!.textContent).toContain(value);
  for (const absent of ["Sun Group", request.organisationId])
    expect(f.el.shadowRoot!.textContent).not.toContain(absent);
  expect(f.find("recovery-refuse").getBoundingClientRect().top).toBeGreaterThanOrEqual(
    f.el.shadowRoot!.querySelector("time")!.getBoundingClientRect().bottom,
  );
  await expectNoA11yViolations(f.host);
  await userEvent.click(f.find("recovery-approve"));
  const dialog = f.find("recovery-dialog");
  await expect.poll(() => dialog.shadowRoot!.querySelector("dialog")?.open).toBe(true);
  expect(dialog.textContent).toContain(request.email);
  expect(dialog.textContent).toContain(request.venueId);
  const lines = [...dialog.querySelectorAll("dt, dd")].map((line) =>
    [...line.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent!.trim())
      .filter(Boolean),
  );
  const [business, venue] = locale === "en" ? ["Business", "Venue"] : ["Negocio", "Local"];
  expect(lines.slice(2, 6)).toEqual([
    [business],
    ["Sun Hospitality", request.legalBusinessId],
    [venue],
    ["Bar Sol", request.venueId],
  ]);
  expect(dialog.textContent).toContain(
    locale === "en"
      ? "Approve lets this account recover its access to Waitron Cloud."
      : "Aprobar permite a esta cuenta recuperar su acceso a Waitron Cloud.",
  );
  await expectNoA11yViolations(f.host);
  const closed = new Promise((resolve) =>
    dialog.addEventListener("wt-close", resolve, { once: true }),
  );
  await userEvent.click(f.find("recovery-cancel"));
  await closed;
  expect(f.calls).toHaveLength(1);
  await expectNoA11yViolations(f.host);
  await f.close();
  expect(f.panel().textContent).not.toContain(request.email);
});

it("shows recovery IDs without blank lines when Cloud supplies no names", async () => {
  const f = await fixture("en", "light", false);
  await expect.poll(() => f.find("recovery-row")).not.toBeNull();
  await f.recover();
  await expect.poll(() => f.find("recovery-approve")).not.toBeNull();
  const details = [...f.el.shadowRoot!.querySelectorAll("dd")];
  for (const id of [request.legalBusinessId, request.venueId]) {
    const row = details.find((detail) => detail.textContent?.trim() === id);
    expect(row).toBeDefined();
    expect(row!.querySelector("br")).toBeNull();
  }
});

it.each(["approve", "refuse"] as const)(
  "reports recorded %s and closes before a failed refresh",
  async (action) => {
    const f = await fixture();
    await expect.poll(() => f.find("recovery-row")).not.toBeNull();
    await f.recover();
    await expect.poll(() => f.find(`recovery-${action}`)).not.toBeNull();
    f.answer(async (name) =>
      name === "read"
        ? Response.json({ error: { code: "cloud.unavailable", params: {} } }, { status: 503 })
        : Response.json({
            requestId: request.requestId,
            state: action === "approve" ? "approved" : "refused",
          }),
    );
    await userEvent.click(f.find(`recovery-${action}`));
    await expect
      .poll(() => f.find("recovery-dialog").shadowRoot!.querySelector("dialog")?.open)
      .toBe(true);
    expect(f.find("recovery-dialog").getAttribute("size")).toBe("compact");
    expect(f.find("recovery-cancel").parentElement?.localName).toBe("wt-form-actions");
    expect(f.find("recovery-cancel").slot).toBe("cancel");
    expect(f.find("recovery-confirm").getAttribute("variant")).toBe(
      action === "refuse" ? "danger" : "primary",
    );
    await userEvent.click(f.find("recovery-confirm"));
    await expect.poll(() => f.calls.length).toBe(3);
    expect(f.calls).toEqual([
      { action: "read", method: "POST", body: {} },
      { action, method: "POST", body: { request } },
      { action: "read", method: "POST", body: {} },
    ]);
    await expect
      .poll(() => f.find("recovery-dialog").shadowRoot!.querySelector("dialog")?.open)
      .toBe(false);
    expect(f.el.shadowRoot!.textContent).toContain(
      action === "approve" ? "Cloud recorded the approval" : "Cloud recorded the refusal",
    );
    await expect
      .poll(() =>
        f.el
          .shadowRoot!.querySelector(
            '[data-test=cloud-recovery] [data-first-read-failed] [role="alert"]',
          )
          ?.textContent?.trim(),
      )
      .toBe(
        "Recovery requests could not be loaded. Waitron could not reach Cloud or verify its reply.",
      );
    f.answer(async () => Response.json({ requests: [] }));
    await userEvent.click(f.panel().querySelector<HTMLElement>("[data-first-read-retry]")!);
    await expect.poll(() => f.el.shadowRoot!.textContent).toContain("no pending recovery requests");
    expect(f.calls.map((call) => call.action)).toEqual(["read", action, "read", "read"]);
    expect(f.el.shadowRoot!.textContent).toContain(
      action === "approve" ? "Cloud recorded the approval" : "Cloud recorded the refusal",
    );
  },
);

it("offers administrator sign-in and an actionable retry for Cloud not ready yet", async () => {
  const f = await fixture("es");
  f.answer(async () =>
    Response.json(
      { error: { code: "cloud.owner_recovery_admin_required", params: {} } },
      { status: 403 },
    ),
  );
  await expect.poll(() => f.find("recovery-row")).not.toBeNull();
  await f.recover();
  await expect.poll(() => f.find("recovery-sign-in")).not.toBeNull();
  let signIn = 0;
  f.el.addEventListener("admin-sign-in", () => {
    signIn++;
  });
  await userEvent.click(f.find("recovery-sign-in"));
  expect(signIn).toBe(1);
  expect(f.el.shadowRoot!.textContent).toContain(
    codeMessage("cloud.owner_recovery_admin_required"),
  );
  f.answer(async () =>
    Response.json(
      { error: { code: "cloud.owner_recovery_not_available", params: {} } },
      { status: 409 },
    ),
  );
  await f.recover();
  await expect
    .poll(() => f.el.shadowRoot!.textContent)
    .toContain(codeMessage("cloud.owner_recovery_not_available"));
  expect((f.find("recovery-row") as unknown as { disabled: boolean }).disabled).toBe(false);
});

it.each(["departure", "connection change"] as const)(
  "clears sensitive replies after %s and permits a new load",
  async (change) => {
    const f = await fixture();
    const reads = vi.spyOn(f.el.api, "readCloudOwnerRecovery");
    let release!: (response: Response) => void;
    f.answer(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    );
    await expect.poll(() => f.find("recovery-row")).not.toBeNull();
    await f.recover();
    await expect.poll(() => f.calls.length).toBe(1);
    f.answer(async () => Response.json({ requests: [] }));
    await expect.poll(() => f.panel().querySelector("wt-placeholder")).not.toBeNull();
    if (change === "departure") {
      f.el.remove();
      f.host.append(f.el);
    } else {
      f.status.registration.installationId = "77777777-7777-4777-8777-777777777777";
      f.find("refresh").click();
    }
    await expect
      .poll(() => (f.find("recovery-row") as unknown as { disabled: boolean }).disabled)
      .toBe(false);
    await f.recover();
    await expect.poll(() => f.el.shadowRoot!.textContent).toContain("no pending recovery requests");
    release(Response.json({ requests: [request] }));
    await reads.mock.results[0]!.value;
    await f.el.updateComplete;
    await expect.poll(() => f.el.shadowRoot!.textContent).not.toContain(request.email);
    expect(f.calls.map((v) => v.action)).toEqual(["read", "read"]);
  },
);

it("keeps administrator sign-in inside a refused decision's modal", async () => {
  const f = await fixture();
  await expect.poll(() => f.find("recovery-row")).not.toBeNull();
  await f.recover();
  await expect.poll(() => f.find("recovery-approve")).not.toBeNull();
  await userEvent.click(f.find("recovery-approve"));
  await expect
    .poll(() => f.find("recovery-dialog").shadowRoot!.querySelector("dialog")?.open)
    .toBe(true);
  f.answer(async () =>
    Response.json(
      { error: { code: "cloud.owner_recovery_admin_required", params: {} } },
      { status: 403 },
    ),
  );
  await userEvent.click(f.find("recovery-confirm"));
  const dialog = f.find("recovery-dialog");
  await expect
    .poll(() => dialog.shadowRoot!.querySelector("[role=alert]")?.textContent)
    .toContain("Loading or deciding a recovery request requires a signed-in box administrator.");
  await expect.poll(() => dialog.querySelector("#recovery-sign-in")).not.toBeNull();
  let signIn = 0;
  f.el.addEventListener("admin-sign-in", () => {
    signIn++;
  });
  await userEvent.click(dialog.querySelector<HTMLElement>("#recovery-sign-in")!);
  expect(signIn).toBe(1);
});

it("refuses foreign request details before showing saved organisation labels", async () => {
  const f = await fixture();
  f.answer(async () =>
    Response.json({
      requests: [
        {
          ...request,
          email: "foreign@example.test",
          organisationId: "88888888-8888-4888-8888-888888888888",
        },
      ],
    }),
  );
  await expect.poll(() => f.find("recovery-row")).not.toBeNull();
  await f.recover();
  await expect.poll(() => f.el.shadowRoot!.textContent).toContain("connection details changed");
  expect(f.el.shadowRoot!.textContent).not.toContain("foreign@example.test");
  expect(f.find("recovery-approve")).toBeNull();
});

it("keeps Cancel, Escape and a second press from acting while a decision sends", async () => {
  const f = await fixture();
  await expect.poll(() => f.find("recovery-row")).not.toBeNull();
  await f.recover();
  await expect.poll(() => f.find("recovery-approve")).not.toBeNull();
  let release!: (response: Response) => void;
  f.answer(async (action) =>
    action === "read"
      ? Response.json({ requests: [] })
      : new Promise<Response>((resolve) => {
          release = resolve;
        }),
  );
  await userEvent.click(f.find("recovery-approve"));
  await userEvent.click(f.find("recovery-confirm"));
  await expect.poll(() => f.calls.length).toBe(2);
  try {
    const confirm = f.find("recovery-confirm") as HTMLElementTagNameMap["wt-button"];
    expect(confirm.loading).toBe(true);
    expect(f.el.shadowRoot!.activeElement).toBe(confirm);
    await userEvent.keyboard("{Enter}");
    expect(f.calls).toHaveLength(2);
    expect((f.find("recovery-cancel") as unknown as { disabled: boolean }).disabled).toBe(true);
    await userEvent.keyboard("{Escape}{Escape}");
    expect(f.find("recovery-dialog").shadowRoot!.querySelector("dialog")?.open).toBe(true);
  } finally {
    release(Response.json({ requestId: request.requestId, state: "approved" }));
  }
  await expect.poll(() => f.el.shadowRoot!.textContent).toContain("Cloud recorded the approval");
});

it("clears a decision failure on a fresh load and offers administrator sign-in", async () => {
  const f = await fixture();
  await expect.poll(() => f.find("recovery-row")).not.toBeNull();
  await f.recover();
  await expect.poll(() => f.find("recovery-approve")).not.toBeNull();
  f.answer(async (action) =>
    Response.json(
      {
        error: {
          code: action === "read" ? "cloud.owner_recovery_admin_required" : "cloud.unavailable",
          params: {},
        },
      },
      { status: action === "read" ? 403 : 503 },
    ),
  );
  await userEvent.click(f.find("recovery-approve"));
  await userEvent.click(f.find("recovery-confirm"));
  await expect
    .poll(() => f.find("recovery-dialog").shadowRoot!.querySelector("[role=alert]")?.textContent)
    .toContain(codeMessage("cloud.unavailable"));
  const closed = new Promise((resolve) =>
    f.find("recovery-dialog").addEventListener("wt-close", resolve, { once: true }),
  );
  await userEvent.click(f.find("recovery-cancel"));
  await closed;
  const section = f.panel();
  const decision = () => section.querySelector(".form-message[role=alert]")?.textContent?.trim();
  expect(decision()).toBe(codeMessage("cloud.unavailable"));
  await f.recover();
  await expect
    .poll(() => f.el.shadowRoot!.textContent)
    .toContain(codeMessage("cloud.owner_recovery_admin_required"));
  expect
    .soft(f.el.shadowRoot!.activeElement)
    .toBe(section.querySelector("[data-first-read-retry]"));
  expect.soft(decision()).toBeUndefined();
  expect(f.find("recovery-sign-in")).not.toBeNull();
  f.answer(async () =>
    Response.json({ error: { code: "cloud.unavailable", params: {} } }, { status: 503 }),
  );
  await f.recover();
  await expect
    .poll(() => section.querySelector("[data-first-read-failed]")?.textContent)
    .toContain(codeMessage("cloud.unavailable"));
  expect(decision()).toBeUndefined();
});

it("says when no recovery request is waiting with the shared empty sentence", async () => {
  const f = await fixture();
  f.answer(async () => Response.json({ requests: [] }));
  await expect.poll(() => f.find("recovery-row")).not.toBeNull();
  await f.recover();
  await expect
    .poll(() => f.el.shadowRoot!.querySelector(".empty-read-message")?.textContent?.trim())
    .toBe("There are no pending recovery requests for this box.");
  expect(f.panel().textContent).not.toContain(t("cloud.recovery_help"));
});

it("closes and removes a request Cloud says is no longer available", async () => {
  const f = await fixture();
  await expect.poll(() => f.find("recovery-row")).not.toBeNull();
  await f.recover();
  await expect.poll(() => f.find("recovery-approve")).not.toBeNull();
  f.answer(async () =>
    Response.json({ error: { code: "cloud.request_unavailable", params: {} } }, { status: 409 }),
  );
  await userEvent.click(f.find("recovery-approve"));
  await userEvent.click(f.find("recovery-confirm"));
  await expect
    .poll(() => f.find("recovery-dialog").shadowRoot!.querySelector("dialog")?.open)
    .toBe(false);
  expect(f.find("recovery-approve")).toBeNull();
  expect(f.el.shadowRoot!.textContent).toContain(t("cloud.recovery_changed"));
  expect(f.el.shadowRoot!.textContent).not.toContain(t("cloud.recovery_empty"));
});

it.each(["load", "decision"] as const)(
  "clears an old approval notice on a new explicit %s",
  async (next) => {
    const f = await fixture();
    await expect.poll(() => f.find("recovery-row")).not.toBeNull();
    await f.recover();
    await expect.poll(() => f.find("recovery-approve")).not.toBeNull();
    await userEvent.click(f.find("recovery-approve"));
    await userEvent.click(f.find("recovery-confirm"));
    await expect.poll(() => f.el.shadowRoot!.textContent).toContain(t("cloud.recovery_approved"));
    await expect
      .poll(() => (f.find("recovery-row") as unknown as { disabled: boolean }).disabled)
      .toBe(false);
    f.answer(async () =>
      Response.json({ error: { code: "cloud.unavailable", params: {} } }, { status: 503 }),
    );
    if (next === "load") await f.recover();
    else {
      await userEvent.click(f.find("recovery-approve"));
      await userEvent.click(f.find("recovery-confirm"));
    }
    await expect
      .poll(() => f.el.shadowRoot!.textContent)
      .toContain(codeMessage("cloud.unavailable"));
    expect(f.el.shadowRoot!.textContent).not.toContain(t("cloud.recovery_approved"));
  },
);

it("offers only venue instructions through remote staff access", async () => {
  const f = await fixture();
  await expect.poll(() => f.find("recovery-row")).not.toBeNull();
  f.status.isRemote = true;
  f.find("refresh").click();
  await expect.poll(() => f.el.shadowRoot!.textContent).toContain(t("cloud.recovery_local"));
  await f.recover();
  expect(f.panel().textContent).toContain(t("cloud.recovery_local"));
  expect(f.calls).toEqual([]);
});

it("brings the window retry into focus when opening recovery loses the box", async () => {
  const f = await fixture();
  f.answer(async () => {
    throw new TypeError("offline");
  });
  await expect.poll(() => f.find("recovery-row")).not.toBeNull();
  await f.recover();
  await expect
    .poll(() =>
      f.el.shadowRoot!.activeElement?.matches(
        "[data-test=cloud-recovery] [data-first-read-failed] [data-first-read-retry]",
      ),
    )
    .toBe(true);
});

it("keeps focus on another control when a slow recovery read fails", async () => {
  const f = await fixture();
  let reject!: () => void;
  f.answer(
    () =>
      new Promise<Response>((_, fail) => {
        reject = () => fail(new TypeError("offline"));
      }),
  );
  await expect.poll(() => f.find("recovery-row")).not.toBeNull();
  await f.recover();
  const other = f
    .panel()
    .closest("wt-modal")!
    .querySelector<HTMLElement>("wt-button[slot=footer]")!;
  other.focus();
  expect(f.el.shadowRoot!.activeElement).toBe(other);
  reject();
  await expect
    .poll(() =>
      f.el.shadowRoot!.querySelector("[data-test=cloud-recovery] [data-first-read-failed]"),
    )
    .not.toBeNull();
  expect(f.el.shadowRoot!.activeElement).toBe(other);
});
