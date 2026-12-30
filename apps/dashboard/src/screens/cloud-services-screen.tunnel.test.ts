import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import { cleanupWidgets, mountWidget, expectNoA11yViolations } from "../widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { DashboardApi } from "../api/client.js";
import { CloudServicesScreen } from "./cloud-services-screen.js";

afterEach(cleanupWidgets);

for (const [locale, on, off, theme] of [
  ["en", "On", "Off", "light"],
  ["es", "Activado", "Desactivado", "dark"],
] as const)
  it(`${locale} toggles remote access without stopping Cloud and keeps a refused action retryable`, async () => {
    const previous = currentLocale();
    try {
      setLocale(locale);
      let enabled = true,
        outsideDashboardEnabled = true,
        refuse = true;
      let finish!: (response: Response) => void;
      const writes: unknown[] = [];
      const status = () => ({
        state: "complete",
        configured: true,
        isPrimary: true,
        code: "",
        environment: "production",
        remoteAccessEnabled: enabled,
        outsideDashboardEnabled,
        installation: { state: "active", revision: 1, services: [] },
      });
      const api = new DashboardApi("", async (url, options) => {
        if (String(url).endsWith("/remote-access")) {
          writes.push(JSON.parse(String(options?.body)));
          if (refuse)
            return Response.json({ error: { code: "cloud.busy", params: {} } }, { status: 409 });
          enabled = !enabled;
          outsideDashboardEnabled = false;
          return new Promise<Response>((resolve) => {
            finish = resolve;
          });
        }
        if (String(url).endsWith("/billing"))
          return Response.json(
            { error: { code: "cloud.unavailable", params: {} } },
            { status: 503 },
          );
        return Response.json(status());
      });
      const { el, host } = await mountWidget<CloudServicesScreen>(
        "dashboard-cloud-services-screen",
        { api },
        theme,
      );
      const button = () =>
        el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("#remote-access");
      const confirmationOpen = () =>
        el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>("#remote-off-dialog")?.open;
      await expect.poll(() => button()).not.toBeNull();
      const input = () => button()!.shadowRoot!.querySelector<HTMLInputElement>('[role="switch"]')!;
      expect(input()?.ariaLabel).toBe(t("cloud.remote"));
      expect(input().checked).toBe(true);
      expect(button()!.shadowRoot!.querySelector("label")?.textContent).toBe(t("cloud.remote"));
      expect(button()!.closest("section")!.textContent).not.toContain(on);
      input().click();
      await el.updateComplete;
      expect(confirmationOpen()).toBe(true);
      expect(input().checked).toBe(true);
      const dialog = el.shadowRoot!.querySelector("#remote-off-dialog")!;
      expect(dialog.getAttribute("heading")).toBe(
        locale === "en" ? "Turn off remote access?" : "¿Desactivar el acceso remoto?",
      );
      const warning = dialog.shadowRoot!.querySelector(".description")!.textContent;
      expect(warning).toContain(locale === "en" ? "printed QR codes" : "códigos QR impresos");
      expect(warning).toContain(
        locale === "en"
          ? "can no longer open the menu on their phones or place orders through it"
          : "ya no podrán abrir la carta desde el móvil ni hacer pedidos a través de ella",
      );
      expect(warning).not.toContain(t("cloud.remote_help"));
      const dashboardWarning =
        locale === "en"
          ? "The Dashboard closes outside the restaurant too."
          : t("cloud.dashboard_closes");
      expect(warning).toContain(dashboardWarning);
      expect(dialog.querySelector("#remote-off-confirm")?.textContent?.trim()).toBe(
        t("cloud.turn_off"),
      );
      expect(writes).toEqual([]);
      el.shadowRoot!.querySelector<HTMLElement>("#remote-off-confirm")!.click();
      await expect
        .poll(() => el.shadowRoot!.querySelector("[data-test=cloud-error]")?.textContent)
        .toContain(codeMessage("cloud.busy"));
      await expect.poll(() => button()!.disabled).toBe(false);
      expect(input().checked).toBe(true);
      const line = el.shadowRoot!.querySelector("[data-test=cloud-error] .form-message")!;
      expect(getComputedStyle(line).marginTop).toBe("0px");
      refuse = false;
      input().click();
      await el.updateComplete;
      expect(confirmationOpen()).toBe(true);
      el.shadowRoot!.querySelector<HTMLElement>("#remote-off-confirm")!.click();
      input().click();
      await expect.poll(() => writes.length).toBe(2);
      await el.updateComplete;
      expect(button()!.disabled).toBe(true);
      expect(confirmationOpen()).toBe(false);
      finish(Response.json(status()));
      await expect.poll(() => input().checked).toBe(false);
      expect(button()!.closest("section")!.textContent).not.toContain(off);
      expect(el.shadowRoot!.activeElement).toBe(button());
      expect(input().checked).toBe(false);
      expect(input().ariaLabel).toBe(t("cloud.remote"));
      expect(el.shadowRoot!.querySelector(".service-switch")!.textContent).not.toContain(
        t("cloud.remote_menu_help"),
      );
      expect(el.shadowRoot!.querySelector("#stop-access")).not.toBeNull();
      el.shadowRoot!.getElementById("outside-dashboard")!.click();
      await el.updateComplete;
      expect(el.shadowRoot!.textContent).toContain(t("cloud.outside_unavailable"));
      input().click();
      await expect.poll(() => writes.length).toBe(3);
      finish(Response.json(status()));
      await expect.poll(() => input().checked && !input().disabled).toBe(true);
      expect(el.shadowRoot!.textContent).not.toContain(t("cloud.outside_unavailable"));
      expect(writes).toEqual([{ enabled: false }, { enabled: false }, { enabled: true }]);
      await expectNoA11yViolations(host);
      input().click();
      await el.updateComplete;
      expect(confirmationOpen()).toBe(true);
      expect(
        el.shadowRoot!.querySelector("#remote-off-dialog")!.getAttribute("description"),
      ).not.toContain(dashboardWarning);
    } finally {
      setLocale(previous);
    }
  });

for (const locale of ["en", "es"] as const)
  for (const [code, status] of [
    ["cloud.tunnel_unavailable", 422],
    ["cloud.tunnel_conflict", 409],
    ["cloud.tunnel_plan_required", 403],
    ["cloud.tunnel_refused", 403],
  ] as const)
    it(`${locale} explains ${code} and keeps the stop confirmation available`, async () => {
      const previous = currentLocale();
      try {
        setLocale(locale);
        const message = codeMessage(code);
        expect(message).not.toContain("cloud.");
        expect(message).not.toBe(codeMessage("unrecognised", locale));
        if (code === "cloud.tunnel_plan_required" && locale === "en")
          expect(message).toBe("Remote access needs a Cloud plan that includes it.");
        expect(message).not.toBe(
          codeMessage(
            code === "cloud.tunnel_conflict" ? "cloud.tunnel_unavailable" : "cloud.tunnel_conflict",
          ),
        );
        const api = new DashboardApi("", async (url) => {
          if (String(url).endsWith("/refresh"))
            return Response.json({ error: { code, params: {} } }, { status });
          if (String(url).endsWith("/billing"))
            return Response.json(
              { error: { code: "cloud.unavailable", params: {} } },
              { status: code === "cloud.tunnel_conflict" ? 409 : 422 },
            );
          return Response.json({
            state: "complete",
            configured: true,
            isPrimary: true,
            code: "",
            remoteAccessEnabled: code === "cloud.tunnel_plan_required",
            legalBusinessName: "Test venue",
            installation: { state: "active", revision: 1, services: [] },
          });
        });
        const { el, host } = await mountWidget<CloudServicesScreen>(
          "dashboard-cloud-services-screen",
          { api },
        );
        await expect.poll(() => el.shadowRoot!.querySelector("#refresh")).not.toBeNull();
        el.shadowRoot!.querySelector<HTMLElement>("#refresh")!.click();
        await expect
          .poll(() => el.shadowRoot!.querySelector("[data-test=cloud-error]")?.textContent?.trim())
          .toBe(message);
        expect(el.shadowRoot!.querySelector("[data-test=remote-access-status]")).toBeNull();
        expect(el.shadowRoot!.querySelector("wt-form-error-summary")).toBeNull();
        el.shadowRoot!.querySelector<HTMLElement>("#stop-access")!
          .shadowRoot!.querySelector("button")!
          .click();
        await expect.poll(() => el.shadowRoot!.querySelector("#confirm-stop")).not.toBeNull();
        expect(el.shadowRoot!.querySelector("#cancel-stop")).not.toBeNull();
        await expectNoA11yViolations(host);
      } finally {
        setLocale(previous);
      }
    });

it("shows the free-trial reason on opening Cloud services and clears it after refresh", async () => {
  const status = {
    state: "complete",
    configured: true,
    isPrimary: true,
    remoteAccessEnabled: true,
    accountUrl: "https://cloud.test/account",
    installation: { state: "active", revision: 1, services: [] },
  };
  const api = new DashboardApi("", async (url) => {
    if (String(url).endsWith("/refresh")) return Response.json(status);
    if (String(url).endsWith("/billing")) return new Response(null, { status: 503 });
    return Response.json({ ...status, remoteAccessPlanRequired: true });
  });
  const { el, host } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
    api,
  });
  const root = el.shadowRoot!;
  const reason = () => root.querySelector(".service-switch + [role=alert]");
  const remote = () => root.querySelector<HTMLElementTagNameMap["wt-switch"]>("#remote-access");
  await expect.poll(() => remote()?.checked).toBe(true);
  expect(reason()?.textContent?.trim()).toBe(codeMessage("cloud.tunnel_plan_required"));
  expect(remote()?.description).toBe("");
  expect(reason()?.querySelector("a")?.href).toBe(status.accountUrl);
  const box = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();
  expect(reason()!.getBoundingClientRect().left).toBeCloseTo(
    remote()!.shadowRoot!.querySelector("label")!.getBoundingClientRect().left,
    0,
  );
  expect(reason()!.getBoundingClientRect().right).toBeLessThan(box(".switches").right);
  await expectNoA11yViolations(host);
  root.querySelector<HTMLElement>("#refresh")!.click();
  await expect.poll(reason).toBeNull();
  expect(remote()?.description).toBe(t("cloud.health_failed"));
  expect(remote()?.checked).toBe(true);
});

for (const enabled of [false, true])
  it(`reads the saved ${enabled} choice after a failed reply and preserves the refusal`, async () => {
    let saved = !enabled;
    const api = new DashboardApi("", async (url) => {
      if (String(url).endsWith("/remote-access")) {
        saved = enabled;
        if (enabled) throw new TypeError("Lost reply after saving");
        return Response.json(
          { error: { code: "cloud.tunnel_unavailable", params: {} } },
          { status: 422 },
        );
      }
      if (String(url).endsWith("/billing"))
        return Response.json({ error: { code: "cloud.unavailable" } }, { status: 503 });
      return Response.json({
        state: "complete",
        configured: true,
        isPrimary: true,
        code: "",
        remoteAccessEnabled: saved,
        installation: { state: "active", revision: 1, services: [] },
      });
    });
    const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
      api,
    });
    await expect.poll(() => el.shadowRoot!.querySelector("#remote-access")).not.toBeNull();
    el.shadowRoot!.querySelector("#remote-access")!.shadowRoot!.querySelector("input")!.click();
    if (!enabled) {
      await el.updateComplete;
      el.shadowRoot!.querySelector<HTMLElement>("#remote-off-confirm")!.click();
    }
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-test=cloud-error]")?.textContent)
      .toContain(codeMessage(enabled ? "connection.failed" : "cloud.tunnel_unavailable"));
    expect(el.shadowRoot!.querySelector("#remote-access")?.hasAttribute("checked")).toBe(enabled);
  });

it("gives a newly enabled service a minute to report before showing trouble", async () => {
  const now = Date.now();
  vi.setSystemTime(now);
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const api = new DashboardApi("", async (url) =>
    Response.json({
      state: "complete",
      configured: true,
      isPrimary: true,
      remoteAccessEnabled: String(url).endsWith("/remote-access"),
      installation: {
        state: "active",
        revision: 1,
        services: [
          {
            service: "remote_access",
            state: "unconfigured",
            health: "unknown",
            observedAt: new Date(now - 1000).toISOString(),
          },
        ],
      },
    }),
  );
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  const control = () =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>("#remote-access");
  await expect.poll(control).not.toBeNull();
  control()!.shadowRoot!.querySelector("input")!.click();
  await expect.poll(() => control()!.checked && !control()!.disabled).toBe(true);
  expect(control()!.description).toBe("");
  vi.setSystemTime(now + 60000);
  await expect.poll(() => control()!.description, { timeout: 2500 }).toBe(t("cloud.health_failed"));
});

it.each([
  ["active", false, "ready", "healthy", undefined],
  ["active", false, "failed", "failed", undefined],
  ["pending", true, "unconfigured", "unknown", undefined],
  ["unavailable", true, "ready", "failed", "Not working"],
  ["active", true, "ready", "healthy", undefined],
  ["active", true, "unconfigured", "unknown", "Not working"],
  ["active", true, "ready", "unknown", "Not working"],
  ["active", true, "ready", "failed", "Not working"],
  ["active", true, "failed", "failed", "Setup failed"],
  ["active", true, "provisioning", "unknown", "Setting up"],
  ["active", true, "provisioning", "unknown", "Setting up", null],
  ["active", true, "failed", "unknown", "Setup failed", null],
  ["unavailable", true, "ready", "healthy", undefined],
] as const)(
  "shows %s remote access enabled=%s with %s and %s",
  async (
    state,
    remoteAccessEnabled,
    setup,
    health,
    expected,
    observedAt: string | null = new Date().toISOString(),
  ) => {
    setLocale("en");
    const api = new DashboardApi("", async () =>
      Response.json({
        state: "complete",
        configured: true,
        isPrimary: true,
        code: "",
        remoteAccessEnabled,
        installation: {
          state,
          revision: 1,
          services: [
            {
              service: "remote_access",
              state: setup,
              health,
              failure: null,
              observedAt,
            },
          ],
        },
      }),
    );
    const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
      api,
    });
    await expect.poll(() => el.shadowRoot!.querySelector("#remote-access")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("#remote-access")?.hasAttribute("checked")).toBe(
      remoteAccessEnabled,
    );
    expect(
      el.shadowRoot!.querySelector("[data-test=remote-access-status]")?.textContent?.trim(),
    ).toBe(expected);
    expect(el.shadowRoot!.querySelector(".page")!.textContent).not.toContain("Working");
  },
);
for (const [isPrimary, state] of [
  [false, "active"],
  [true, "revoked"],
] as const)
  it(`offers no remote access action on ${state} primary=${isPrimary}`, async () => {
    const api = new DashboardApi("", async () =>
      Response.json({
        state: "complete",
        configured: true,
        isPrimary,
        code: "",
        remoteAccessEnabled: true,
        installation: { state, revision: 1, services: [] },
      }),
    );
    const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
      api,
    });
    await expect
      .poll(() => el.shadowRoot!.querySelector(state === "revoked" ? "#connect-again" : ".first"))
      .not.toBeNull();
    const remote =
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-switch"]>("#remote-access");
    if (state === "revoked") expect(remote).toBeNull();
    else expect(remote?.disabled).toBe(true);
    expect(el.shadowRoot!.querySelector("[data-test=remote-access-status]")).toBeNull();
    expect(el.shadowRoot!.textContent!.includes(t("cloud.ended"))).toBe(state === "revoked");
  });

it("asks before turning remote access off, and Cancel keeps it on, while turning it on stays direct", async () => {
  let enabled = true;
  const writes: unknown[] = [];
  const status = () => ({
    state: "complete",
    code: "",
    configured: true,
    isPrimary: true,
    isRemote: true,
    remoteAccessEnabled: enabled,
    installation: { state: "active", revision: 1, services: [] },
  });
  const api = new DashboardApi("", async (url, options) => {
    if (String(url).endsWith("/remote-access")) {
      writes.push(JSON.parse(String(options?.body)));
      enabled = !enabled;
    }
    if (String(url).endsWith("/billing"))
      return Response.json({ error: { code: "cloud.unavailable" } }, { status: 503 });
    return Response.json(status());
  });
  const { el, host } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
    api,
  });
  await expect.poll(() => el.shadowRoot!.querySelector("#remote-access")).not.toBeNull();
  const dialog = () =>
    el.shadowRoot!.querySelector<HTMLElement & { open: boolean }>("#remote-off-dialog");
  el.shadowRoot!.querySelector("#remote-access")!.shadowRoot!.querySelector("input")!.click();
  await expect.poll(() => dialog()?.open).toBe(true);
  expect(writes).toEqual([]);
  expect(dialog()!.getAttribute("description")).toContain(t("cloud.remote_menu_help"));
  expect(dialog()!.getAttribute("description")).toContain(t("cloud.remote_help"));
  expect(dialog()!.getAttribute("size")).toBe("compact");
  const cancel = dialog()!.querySelector("wt-form-actions[slot=footer] > [slot=cancel]");
  expect(cancel?.id).toBe("remote-off-cancel");
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(cancel);
  expect(cancel?.textContent).toBe(t("action.cancel"));
  await expectNoA11yViolations(host);
  const stopped = new Promise((resolve) =>
    dialog()!.addEventListener("wt-close", resolve, { once: true }),
  );
  el.shadowRoot!.querySelector<HTMLElement>("#remote-off-cancel")!.click();
  await stopped;
  expect(writes).toEqual([]);
  el.shadowRoot!.querySelector("#remote-access")!.shadowRoot!.querySelector("input")!.click();
  await expect.poll(() => dialog()?.open).toBe(true);
  const confirmedClose = new Promise((resolve) =>
    dialog()!.addEventListener("wt-close", resolve, { once: true }),
  );
  el.shadowRoot!.querySelector<HTMLElement>("#remote-off-confirm")!.click();
  await confirmedClose;
  await expect.poll(() => writes).toEqual([{ enabled: false }]);
  await expect
    .poll(() => el.shadowRoot!.querySelector("#remote-access")?.hasAttribute("checked"))
    .toBe(false);
  el.shadowRoot!.querySelector("#remote-access")!.shadowRoot!.querySelector("input")!.click();
  await expect.poll(() => writes).toEqual([{ enabled: false }, { enabled: true }]);
  expect(dialog()!.open).toBe(false);
});

it.each([
  ["en", 390],
  ["es", 390],
  ["en", 1280],
] as const)("keeps the connected page's buttons apart (%s, %i px)", async (locale, width) => {
  const previous = [window.innerWidth, window.innerHeight] as const;
  const previousLocale = currentLocale();
  onTestFinished(async () => {
    setLocale(previousLocale);
    await page.viewport(...previous);
  });
  setLocale(locale);
  await page.viewport(width, 800);
  const api = new DashboardApi("", async (url) =>
    String(url).endsWith("/status")
      ? Response.json({
          state: "complete",
          code: "",
          configured: true,
          isPrimary: true,
          remoteAccessEnabled: true,
          installation: { state: "active", revision: 1, services: [] },
        })
      : Response.json({ error: { code: "cloud.unavailable", params: {} } }, { status: 503 }),
  );
  const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", { api });
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("#refresh")).not.toBeNull();
  const probe = document.createElement("div");
  probe.style.width = "var(--wt-space-3)";
  const first = root.querySelector(".first")!.closest(".card");
  expect(first?.contains(root.querySelector("#refresh"))).toBe(true);
  if (width === 1280) expect(first!.getBoundingClientRect().width).toBe(704);
  expect(first!.querySelector("wt-menu-row")?.getAttribute("label")).toBe(t("cloud.last_contact"));
  expect(first!.textContent).toContain(t("cloud.never_contacted"));
  const contact = first!.querySelector("wt-menu-row span")!;
  probe.style.fontWeight = "var(--wt-font-weight-bold)";
  const switches = root.querySelector("#remote-access")!.closest(".card");
  expect(switches).not.toBeNull();
  expect(switches).not.toBe(first);
  expect(switches!.querySelector('wt-menu-row[href="/backup"]')).toBeNull();
  first!.append(probe);
  expect(getComputedStyle(contact).fontWeight).toBe(getComputedStyle(probe).fontWeight);
  const space = probe.getBoundingClientRect().width;
  probe.style.width = "var(--wt-space-5)";
  const cardGap = probe.getBoundingClientRect().width;
  probe.remove();
  expect(space).toBeGreaterThan(0);
  const [remote, refresh, stop] = ["#remote-access", "#refresh", ".more"].map((id) =>
    root.querySelector(id)!.getBoundingClientRect(),
  );
  const backup = root
    .querySelector('wt-menu-row[href="/backup"]')!
    .closest(".card")!
    .getBoundingClientRect();
  expect(backup.top - remote!.bottom).toBeGreaterThanOrEqual(space - 0.5);
  expect(remote!.top - refresh!.bottom).toBeGreaterThanOrEqual(space - 0.5);
  expect(
    first!.getBoundingClientRect().top - root.querySelector("h1")!.getBoundingClientRect().bottom,
  ).toBeCloseTo(cardGap, 0);
  expect(stop!.top - backup.bottom).toBeCloseTo(cardGap, 0);
  expect(root.querySelector("#refresh")!.getAttribute("variant")).toBe("ghost");
});

it.each([
  [true, 390],
  [true, 1280],
  [false, 390],
  [false, 1280],
] as const)(
  "centres the Stop Cloud access window (primary %s, %i px)",
  async (isPrimary, width) => {
    const previous = [window.innerWidth, window.innerHeight] as const;
    const previousLocale = currentLocale();
    onTestFinished(async () => {
      setLocale(previousLocale);
      await page.viewport(...previous);
    });
    setLocale("en");
    await page.viewport(width, 800);
    const api = new DashboardApi("", async (url) =>
      String(url).endsWith("/status")
        ? Response.json({
            state: "complete",
            code: "",
            configured: true,
            isPrimary,
            demo: true,
            remoteAccessEnabled: true,
            installation: { state: "active", revision: 1, services: [] },
          })
        : Response.json({ error: { code: "cloud.unavailable", params: {} } }, { status: 503 }),
    );
    const { el } = await mountWidget<CloudServicesScreen>("dashboard-cloud-services-screen", {
      api,
    });
    const root = el.shadowRoot!;
    const box = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();
    await expect.poll(() => root.querySelector("#stop-access")).not.toBeNull();
    const more = root.querySelector("wt-disclosure")!;
    expect(more.open).toBe(false);
    expect(more.querySelector("wt-menu-row#stop-access")).not.toBeNull();
    more.open = true;
    await more.updateComplete;
    const remote = box(".service-switch");
    expect(root.querySelector("#refresh") !== null).toBe(isPrimary);
    expect(box("#stop-access").top).toBeGreaterThan(remote.bottom);
    if (!isPrimary) expect(box(".more").left).toBeCloseTo(box(".switches").left, 0);
    root.querySelector<HTMLElement>("#stop-access")!.shadowRoot!.querySelector("button")!.click();
    await expect.poll(() => root.querySelector("#confirm-stop")).not.toBeNull();
    const question = root
      .querySelector("#stop-dialog")!
      .shadowRoot!.querySelector("dialog")!
      .getBoundingClientRect();
    expect(question.left + question.width / 2).toBeCloseTo(window.innerWidth / 2, 0);
    expect(question.width).toBeLessThan(window.innerWidth);
    expect(question.top).toBeGreaterThan(0);
    expect(question.bottom).toBeLessThan(window.innerHeight);
  },
);
