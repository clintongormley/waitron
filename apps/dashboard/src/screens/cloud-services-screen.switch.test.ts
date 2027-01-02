import { afterEach, beforeEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  openDisclosure,
  expectNoA11yViolations,
  mountWidget,
} from "../widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { DashboardApi } from "../api/client.js";
import type { CloudConnectionStatus } from "../api/cloud-api.js";
import type { CloudServicesScreen } from "./cloud-services-screen.js";
import "./cloud-services-screen.js";

const opening = currentLocale();
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale(opening);
});

const choice = {
  requestId: "11111111-1111-4111-8111-111111111111",
  organisationId: "22222222-2222-4222-8222-222222222222",
  legalBusinessId: "33333333-3333-4333-8333-333333333333",
};
const waiting: CloudConnectionStatus = {
  ...choice,
  state: "awaiting_local",
  configured: true,
  isPrimary: true,
  code: "",
  expiresAt: "2099-01-01T12:00:00Z",
  legalBusinessName: "Sun SL",
};
const refusal = (code: string, params = {}) =>
  Response.json({ error: { code, params } }, { status: 409 });

async function fixture(status: Partial<CloudConnectionStatus> = { replacesPreparation: true }) {
  let current: CloudConnectionStatus = { ...waiting, ...status };
  const completions: unknown[] = [];
  const connect = async () => {
    current = { ...current, replacesPreparation: undefined, state: "complete" };
    return Response.json(current);
  };
  let complete: () => Promise<Response> = connect;
  let check = async () => Response.json(current);
  let failRead = false;
  let service = async () => refusal("cloud.unavailable");
  const api = new DashboardApi("", async (url, init) => {
    if (failRead || String(url).endsWith("/start")) return refusal("cloud.unavailable");
    if (String(url).endsWith("/complete")) {
      completions.push(JSON.parse(String(init!.body)));
      return complete();
    }
    if (/billing|emergency/.test(String(url))) return refusal("cloud.unavailable");
    if (String(url).endsWith("/check")) return check();
    if (/\/(refresh|error-reports|remote-access)$/.test(String(url))) return service();
    return Response.json(current);
  });
  const { el, host } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
    api,
  });
  const find = <T extends HTMLElement = HTMLElement>(selector: string) =>
    el.shadowRoot!.querySelector<T>(selector);
  await expect.poll(() => find("#check")).not.toBeNull();
  return {
    el,
    host,
    api,
    completions,
    failRead: () => {
      failRead = true;
      api.liveData.refresh();
    },
    find,
    show: (next: Partial<CloudConnectionStatus>) => {
      current = { ...current, ...next };
      api.liveData.refresh();
    },
    pageError: () => find("[data-test=cloud-error]")?.textContent?.trim(),
    answer: (next: (connectBox: typeof connect) => Promise<Response>) => {
      complete = () => next(connect);
    },
    answerService: (next: () => Promise<Response>) => {
      service = next;
    },
    answerCheck: (next: () => Promise<Response>) => {
      check = next;
    },
    button: (id: "confirm" | "check") => find<HTMLElementTagNameMap["wt-button"]>(`#${id}`)!,
    idle: () =>
      expect.poll(() => find<HTMLElementTagNameMap["wt-button"]>("#confirm")!.loading).toBe(false),
    press: () => userEvent.click(find("#confirm")!),
  };
}

it("says, between the business and the buttons, what the press that takes over ends", async () => {
  const f = await fixture();
  const [names, line, irreversible, buttons] = [
    ...f.find("#confirm")!.parentElement!.parentElement!.children,
  ].filter((node) => node.matches("dl, dl ~ p, wt-form-actions"));
  expect(names?.localName).toBe("dl");
  expect(line?.textContent).toBe(t("cloud.switch_ends"));
  expect(irreversible?.querySelector("strong")?.textContent).toBe(
    t("printers.delete_irreversible"),
  );
  expect(buttons).toBe(f.find("#confirm")!.parentElement);
  await expectNoA11yViolations(f.host);
});

it.each([
  ["an ordinary first connection", {}],
  ["a box that is not the primary", { replacesPreparation: true, isPrimary: false }],
] as const)("says none of it on %s", async (_, status) => {
  const f = await fixture(status);
  expect(f.el.shadowRoot!.textContent).toContain("Sun SL");
  expect(f.el.shadowRoot!.textContent).not.toContain(t("cloud.switch_ends"));
  expect(f.el.shadowRoot!.textContent).not.toContain(t("printers.delete_irreversible"));
});

it("one press sends one request", async () => {
  const f = await fixture();
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  f.answer(async () => {
    await held;
    return Response.json({ ...waiting, state: "complete" });
  });
  await f.press();
  try {
    await expect.poll(() => f.button("confirm").loading).toBe(true);
    expect(f.button("confirm").disabled).toBe(false);
    expect(f.el.shadowRoot!.activeElement).toBe(f.button("confirm"));
    expect(f.button("check").disabled).toBe(true);
    await userEvent.keyboard("{Enter}");
    await f.press();
    expect(f.completions).toEqual([choice]);
  } finally {
    release();
  }
  await expect.poll(() => f.el.shadowRoot!.textContent).toContain(t("cloud.access_pending"));
  expect(f.completions).toEqual([choice]);
});

it("greys the connecting button, without a spinner, while the connection is checked", async () => {
  const f = await fixture();
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  f.answerCheck(async () => {
    await held;
    return Response.json(waiting);
  });
  await userEvent.click(f.button("check"));
  try {
    await expect.poll(() => f.button("confirm").disabled).toBe(true);
    expect(f.button("confirm").loading).toBe(false);
  } finally {
    release();
  }
  await expect.poll(() => f.button("confirm").disabled).toBe(false);
  expect(f.completions).toEqual([]);
});

it("sends the request the page shows, not one that arrives with the press", async () => {
  const f = await fixture();
  const next = { ...choice, requestId: "44444444-4444-4444-8444-444444444444" };
  const screen = f.el as unknown as { status: CloudConnectionStatus };
  screen.status = { ...screen.status, ...next };
  f.find("#confirm")!.click();
  await expect.poll(() => f.completions).toEqual([choice]);
});

it("keeps the words beside a refusal, and the next press sends again", async () => {
  const f = await fixture();
  f.answer(async () => refusal("cloud.unavailable"));
  await f.press();
  await expect.poll(f.pageError).toBe(codeMessage("cloud.unavailable"));
  expect(f.el.shadowRoot!.textContent).toContain(t("cloud.switch_ends"));
  await f.idle();
  await expect
    .poll(() => (f.el.shadowRoot!.activeElement as HTMLElement | null)?.dataset.test)
    .toBe("cloud-error");
  await f.press();
  await expect.poll(() => f.completions).toEqual([choice, choice]);
});

const connected = { state: "complete", replacesPreparation: undefined } as const;
const lost = async () =>
  Response.json({ error: { code: "cloud.unavailable", params: {} } }, { status: 503 });

async function showsOnlyConnected(f: Awaited<ReturnType<typeof fixture>>) {
  await expect.poll(() => f.el.shadowRoot!.textContent).toContain(t("cloud.access_pending"));
  expect(f.pageError()).toBeUndefined();
  expect(f.find("#refresh")).not.toBeNull();
}

it("asks Cloud after a lost answer, and shows the connection alone", async () => {
  const f = await fixture({ replacesPreparation: true, errorReportsEnabled: false });
  f.answer(lost);
  f.answerCheck(async () => Response.json({ ...waiting, ...connected }));
  await f.press();
  await showsOnlyConnected(f);
  expect(f.find("#error-reports-toggle")).not.toBeNull();
  expect(f.completions).toEqual([choice]);
});

it("shows the connection the box made when its reply is lost and Cloud cannot be asked", async () => {
  const f = await fixture();
  f.answer(async (connectBox) => {
    await connectBox();
    throw new TypeError("Failed to fetch");
  });
  f.answerCheck(lost);
  await f.press();
  await showsOnlyConnected(f);
  expect(f.completions).toEqual([choice]);
});

it("keeps the failure while Cloud cannot be asked, until a later read says the request connected", async () => {
  const f = await fixture();
  f.answer(lost);
  f.answerCheck(lost);
  await f.press();
  await expect.poll(f.pageError).toBe(codeMessage("cloud.unavailable"));
  await f.idle();
  f.show(connected);
  await showsOnlyConnected(f);
  expect(f.completions).toEqual([choice]);
});

it("keeps the refusal when a different request connected", async () => {
  const f = await fixture();
  f.answer(async () => refusal("cloud.binding_conflict"));
  f.answerCheck(async () =>
    Response.json({
      ...waiting,
      ...connected,
      requestId: "44444444-4444-4444-8444-444444444444",
    }),
  );
  await f.press();
  await expect.poll(() => f.el.shadowRoot!.textContent).toContain(t("cloud.access_pending"));
  expect(f.pageError()).toBe(codeMessage("cloud.binding_conflict"));
});

it.each([
  ["made while connected", "#refresh", { state: "complete" }],
  ["of another action before connecting", "#error-reports-toggle", {}],
] as const)("keeps a failure %s when a later read says connected", async (_, button, status) => {
  const f = await fixture({ errorReportsEnabled: false });
  f.show(status);
  await expect.poll(() => f.find(button)).not.toBeNull();
  await userEvent.click(f.find(button)!);
  await expect.poll(f.pageError).toBe(codeMessage("cloud.unavailable"));
  f.show({
    state: "complete",
    legalBusinessName: "Moon SL",
    installation: {
      state: "active",
      revision: 1,
      services: [],
      lastContactAt: null,
      leaseExpiresAt: null,
    },
  });
  await expect.poll(() => f.el.shadowRoot!.textContent).toContain(t("cloud.access_active"));
  expect(f.el.shadowRoot!.textContent).not.toContain("Moon SL");
  expect(f.el.shadowRoot!.textContent).toContain(t("cloud.never_contacted"));
  expect(f.pageError()).toBe(codeMessage("cloud.unavailable"));
});

it.each(["refresh", "error-reports-toggle", "remote-access"])(
  "shows progress only on %s and its refusal just below the action",
  async (id) => {
    const f = await fixture({ errorReportsEnabled: false });
    f.show({ state: "complete", remoteAccessEnabled: false });
    const control = (name: string) => f.find<HTMLElementTagNameMap["wt-button"]>(`#${name}`)!;
    const loading = (name: string) =>
      name === "refresh" ? control(name).loading : control(name).ariaBusy === "true";
    await expect.poll(() => control("refresh")).not.toBeNull();
    let respond!: (answer: Response) => void;
    f.answerService(
      () =>
        new Promise<Response>((resolve) => {
          respond = resolve;
        }),
    );
    const more = f.el.shadowRoot!.querySelector("wt-disclosure")!;
    expect(more.contains(control("error-reports-toggle"))).toBe(true);
    await openDisclosure(more);
    expect(f.find("#error-reports-toggle")!.getBoundingClientRect().left).toBeCloseTo(
      f.find("#remote-access")!.getBoundingClientRect().left,
      0,
    );
    await userEvent.click(control(id));
    await f.el.updateComplete;
    for (const name of ["refresh", "error-reports-toggle", "remote-access"]) {
      expect(loading(name), name).toBe(name === id);
      if (name !== id) expect(control(name).disabled, name).toBe(true);
    }
    if (id !== "refresh") {
      expect(control(id).hasAttribute("checked")).toBe(true);
      expect(control(id).disabled).toBe(true);
      expect(control(id).parentElement!.querySelector("wt-spinner[decorative]")).not.toBeNull();
    }
    if (id === "error-reports-toggle") more.open = false;
    respond(refusal("cloud.unavailable"));
    await expect.poll(() => more.open).toBe(true);
    await expect.poll(f.pageError).toBe(codeMessage("cloud.unavailable"));
    const line = f.find("[data-test=cloud-error]")!;
    expect(line.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      control(id).getBoundingClientRect().bottom,
    );
    expect(f.el.shadowRoot!.querySelectorAll("[data-test=cloud-error]")).toHaveLength(1);
    await expect.poll(() => loading(id)).toBe(false);
    expect(control(id).disabled).toBe(false);
    if (id !== "refresh") expect(control(id).hasAttribute("checked")).toBe(false);
    if (id !== "refresh") await expect.poll(() => f.el.shadowRoot!.activeElement).toBe(control(id));
  },
);

it("closes What is sent when connection moves reports under More", async () => {
  const f = await fixture({ errorReportsEnabled: true });
  await userEvent.click(f.find("#what-is-sent")!);
  await expect
    .poll(() => f.find("#report-dialog")?.shadowRoot?.querySelector("dialog")?.open)
    .toBe(true);
  f.show(connected);
  await showsOnlyConnected(f);
  expect(f.find("#report-dialog")!.hasAttribute("open")).toBe(false);
});

it("clears the remote question when the saved choice becomes off", async () => {
  const f = await fixture();
  f.show({ ...connected, remoteAccessEnabled: true });
  await expect.poll(() => f.find("#remote-access")).toBeTruthy();
  await userEvent.click(f.find("#remote-access")!);
  await expect.poll(() => f.find("#remote-off-dialog[open]")).toBeTruthy();
  f.show({ remoteAccessEnabled: false });
  await expect.poll(() => f.find("#remote-access")?.hasAttribute("checked")).toBe(false);
  expect(f.find("#remote-off-dialog[open]")).toBeNull();
});
it("does not reopen Stop under closed More when the venue reconnects", async () => {
  const f = await fixture();
  f.show(connected);
  await showsOnlyConnected(f);
  await openDisclosure(f.el.shadowRoot!.querySelector("wt-disclosure")!);
  await userEvent.click(f.find("#stop-access")!.shadowRoot!.querySelector("button")!);
  await expect.poll(() => f.find("#stop-dialog")).toBeTruthy();
  f.show({ state: "not_connected" });
  await expect.poll(() => f.find("#connect")).toBeTruthy();
  f.show(connected);
  await showsOnlyConnected(f);
  expect(f.find("#stop-dialog")).toBeNull();
});

it("shows progress during automatic Go live and Start again only on refusal", async () => {
  const f = await fixture();
  f.show({ automaticGoLive: "waiting", expiresAt: "2000-01-01T00:00:00Z" });
  await expect.poll(() => f.el.shadowRoot?.textContent).toContain("Connecting to Waitron Cloud");
  expect(f.el.shadowRoot?.textContent).toContain(t("cloud.sales_continue"));
  expect(f.find("#restart, #check, #confirm")).toBeNull();
  f.show({ automaticGoLive: "refused", expiresAt: waiting.expiresAt });
  await expect.poll(() => f.find("#restart")?.textContent).toContain(t("cloud.restart"));
  expect(f.el.shadowRoot?.textContent).toContain(t("cloud.sign_in_retry"));
  expect(f.find("#confirm")).toBeNull();
  f.show({ automaticGoLive: undefined, state: "complete" });
  await expect.poll(() => f.find("#restart")).toBeNull();
  expect(f.el.shadowRoot?.textContent).not.toContain(t("cloud.access_disconnected"));
});

it.each([
  "transfer_pending",
  "billing_business_change",
  "permission_denied",
  "backup_settings_missing",
] as const)(
  "keeps sales open and retries %s without changing business",
  async (automaticGoLive) => {
    const f = await fixture();
    const accountUrl = "https://cloud.example.test/account";
    f.show({ automaticGoLive, accountUrl });
    const message =
      automaticGoLive === "transfer_pending"
        ? "This business has a pending transfer offer."
        : t(`cloud.${automaticGoLive}`);
    await expect.poll(() => f.el.shadowRoot?.textContent).toContain(message);
    const account = f.find("#cloud-account");
    if (automaticGoLive === "backup_settings_missing") {
      expect(account).toBeNull();
    } else {
      expect(account?.getAttribute("href")).toBe(accountUrl);
      expect(account?.localName).toBe("wt-button");
      f.el.style.width = "704px";
      await expect
        .poll(
          () =>
            account!.getBoundingClientRect().left -
            f.find("#retry-switch")!.getBoundingClientRect().right,
        )
        .toBe(8);
      expect(account!.getBoundingClientRect().right).toBe(
        account!.parentElement!.getBoundingClientRect().right,
      );
      expect(account?.getAttribute("target")).toBe("_blank");
    }
    expect(f.el.shadowRoot?.textContent).toContain(t("cloud.sales_continue"));
    expect(f.find("#restart, #confirm")).toBeNull();
    f.answerService(async () => Response.json({ ...waiting, state: "complete" }));
    await userEvent.click(f.find("#retry-switch")!);
    await expect.poll(() => f.find("#retry-switch")).toBeNull();
  },
);

it("reports a failed background read while automatic completion waits", async () => {
  const f = await fixture();
  f.show({ automaticGoLive: "waiting" });
  await expect.poll(() => f.find("#check")).toBeNull();
  f.failRead();
  await expect.poll(() => f.el.shadowRoot!.textContent).toContain(t("cloud.status_load_error"));
});

it("shows a failed reports switch once on the pending card", async () => {
  const f = await fixture();
  f.show({ automaticGoLive: "waiting", errorReportsEnabled: false });
  await expect.poll(() => f.find("#error-reports-toggle")).not.toBeNull();
  await userEvent.click(f.find("#error-reports-toggle")!);
  await expect.poll(f.pageError).toBe(codeMessage("cloud.unavailable"));
  expect(f.el.shadowRoot!.querySelectorAll("[data-test=cloud-error]")).toHaveLength(1);
});

it("clears a failed restart when automatic completion succeeds", async () => {
  const f = await fixture();
  f.show({ automaticGoLive: "refused" });
  await expect.poll(() => f.find("#restart")).not.toBeNull();
  await userEvent.click(f.find("#restart")!);
  await expect.poll(f.pageError).toBe(codeMessage("cloud.unavailable"));
  f.show({ automaticGoLive: undefined, state: "complete" });
  await expect.poll(() => f.find("#restart")).toBeNull();
  expect(f.pageError()).toBeUndefined();
});

it("offers no switch or selling assurance on another box", async () => {
  const f = await fixture();
  f.show({ automaticGoLive: "billing_business_change", isPrimary: false });
  await expect.poll(() => f.el.shadowRoot?.textContent).toContain(t("cloud.not_primary"));
  expect(f.el.shadowRoot?.textContent).not.toContain(t("cloud.sales_continue"));
  expect(f.find("#retry-switch, #restart")).toBeNull();
});
