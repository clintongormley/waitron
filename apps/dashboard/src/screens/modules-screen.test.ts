import "@waitron/dashboard-kit/src/testing/page-language.js";
import { tableDefaultWords } from "@waitron/ui/src/i18n/table-strings.js";
import { formMessageOf, rowBlankSpot, tableSearchInput } from "@waitron/ui/src/test-helpers.js";
import { page, userEvent } from "vitest/browser";
import { html } from "lit";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { t as text, type CardProviderPanel } from "@waitron/dashboard-kit";
import { NavigationGuard, registerIcons, type NavigationLeave, type WtDialog } from "@waitron/ui";
import { DASHBOARD_ICONS } from "../icons.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { modulesClient } from "./modules-screen.test-support.js";
import type { ModulesScreen } from "./modules-screen.js";
import "./modules-screen.js";
registerIcons(DASHBOARD_ICONS);
beforeEach(() => {
  setLocale("en");
  history.replaceState(null, "", "/modules");
});
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});
async function mount(api = modulesClient()) {
  const { el } = await mountWidget<ModulesScreen>("dashboard-modules-screen", { api });
  await vi.waitFor(() => expect(rows(el).length).toBeGreaterThan(0));
  return el;
}
function rows(el: ModulesScreen) {
  return [
    ...(el
      .shadowRoot!.querySelector("wt-data-table")
      ?.shadowRoot?.querySelectorAll("tbody tr[data-row-key]") ?? []),
  ].map((row) => row.textContent);
}
function change(el: ModulesScreen, name: string, value: string) {
  el.shadowRoot!.querySelector(`[name=${name}]`)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value } }),
  );
}
it.each([
  ["gl-ES", "Pagamentos con tarxeta", "Reservas"],
  ["eu-ES", "Txartel bidezko ordainketak", "Erreserbak"],
] as const)("names enabled and available modules in %s", async (locale, payments, bookings) => {
  setLocale(locale);
  const el = await mount();
  expect(rows(el).join()).toContain(payments);
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=add-module]")!.click();
  await el.updateComplete;
  expect(rows(el).join()).toContain(bookings);
});

it("opens Enabled, and Add discovers Disabled without changing the independent category", async () => {
  const el = await mount();
  expect(rows(el)).toHaveLength(3);
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  expect(table.shadowRoot!.querySelector("[data-test=configure-payments]")).toBeNull();
  expect(table.shadowRoot!.querySelectorAll("wt-row-actions")).toHaveLength(1);
  expect(table.shadowRoot!.querySelectorAll('[part="row-link-chevron"]')).toHaveLength(1);
  expect(rows(el).join()).toContain("Card payments");
  expect(rows(el).join()).not.toContain("Bookings");
  change(el, "category", "card-providers");
  await el.updateComplete;
  expect(rows(el)).toHaveLength(2);
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=add-module]")!.click();
  await el.updateComplete;
  expect(rows(el)).toEqual([]);
  expect(location.pathname).toBe("/modules/view/card-providers/state/disabled");
  change(el, "category", "all");
  await el.updateComplete;
  expect(rows(el).join()).toContain("Bookings");
  expect(rows(el).join()).toContain("Spanish workforce rules");
});
it("honours the direct all-provider link and separates Enabled from Needs setup", async () => {
  history.replaceState(null, "", "/modules/view/card-providers/state/all");
  const el = await mount();
  const text = rows(el).join();
  expect(rows(el)).toHaveLength(2);
  expect(text).toContain("SumUp");
  expect(text).toContain("Stripe");
  expect(text).toContain("Configured");
  expect(text).toContain("Needs setup");
  expect(text).not.toContain("Disabled");
});
it("opens a saved provider from its address even when the list hides it, and clears the address on close", async () => {
  history.replaceState(null, "", "/modules/provider/sumup/view/card-providers/state/enabled");
  const el = await mount(
    modulesClient({
      listModules: vi.fn().mockResolvedValue([
        { id: "sumup", category: "card-provider", enabled: false },
        { id: "stripe", category: "card-provider", enabled: true },
      ]),
    }),
  );
  expect(rows(el).join()).not.toContain("SumUp");
  const dialog = el.shadowRoot!.querySelector<WtDialog>("wt-dialog");
  expect(dialog?.querySelector("sumup-connect-form")).toBeTruthy();
  await dialog!.requestClose("cancel");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("wt-dialog")).toBeNull());
  expect(location.pathname).toBe("/modules/view/card-providers/state/enabled");
});

it("clears an unavailable provider address with the floating refusal over the list", async () => {
  history.replaceState(null, "", "/modules/provider/missing/view/card-providers/state/all");
  const el = await mount();
  expect(location.pathname).toBe("/modules/view/card-providers/state/all");
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
      'wt-banner[variant="floating-dismissible"]',
    )?.message,
  ).toBe("This card provider’s settings are no longer available.");
  expect(el.shadowRoot!.querySelector("wt-dialog")).toBeNull();
  change(el, "category", "all");
  await expect
    .poll(() => el.shadowRoot!.querySelector('wt-banner[variant="floating-dismissible"]'))
    .toBeNull();
});

it("shows module table loading shapes while its controls stay visible", async () => {
  const api = modulesClient({ listModules: vi.fn(() => new Promise<never>(() => {})) });
  const { el } = await mountWidget<ModulesScreen>("dashboard-modules-screen", { api });
  const root = el.shadowRoot!;
  const table = () => root.querySelector("wt-data-table")?.shadowRoot;
  await expect.poll(() => table()?.querySelector("wt-placeholder")).toBeTruthy();
  expect(table()?.querySelector(".empty .message")).toBeNull();
  expect(root.querySelector("[data-test=add-module]")?.checkVisibility()).toBe(true);
  expect(root.querySelector("[name=category]")?.checkVisibility()).toBe(true);
});

it("shows a failed menu read and retries without substituting an empty list", async () => {
  const api = modulesClient({
    listModules: vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue([{ id: "payments", category: "module", enabled: true }]),
  });
  const { el } = await mountWidget<ModulesScreen>("dashboard-modules-screen", { api });
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[role=alert]")).not.toBeNull());
  el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await vi.waitFor(() => expect(rows(el)).toHaveLength(1));
  expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
});

it("shows a pending restart under the module name on a Spanish phone display", async () => {
  await page.viewport(390, 900);
  try {
    setLocale("es-ES");
    expect(text("modules.enabled")).not.toBe("Enabled");
    const el = await mount(
      modulesClient({
        listModules: vi
          .fn()
          .mockResolvedValue([
            { id: "payments", category: "module", enabled: true, applied: false, revision: 1 },
          ]),
      }),
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await expect.poll(() => table.hasAttribute("phone-rows")).toBe(true);
    const row = table.shadowRoot!.querySelector('[data-row-key="module:payments"]')!;
    expect(row.querySelector('[part="phone-row-title"]')?.textContent?.trim()).toBe(
      text("modules.payments"),
    );
    expect(row.querySelector('[part="phone-row-end"]')?.textContent?.trim()).toBe(
      text("modules.enabled"),
    );
    const detail = row.querySelector('[part="phone-row-detail"]')!;
    const reason = detail.querySelector("[part=switch-reason]")!;
    expect(reason.checkVisibility()).toBe(true);
    expect(reason.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
    expect(row.querySelector("a.row-activate")).toBeNull();
  } finally {
    await page.viewport(1280, 900);
  }
});

it("keeps module rows visible while provider configuration shows loading shapes", async () => {
  const api = modulesClient({ listPaymentProviders: vi.fn(() => new Promise<never>(() => {})) });
  const el = await mount(api);
  const table = el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
  await expect
    .poll(() => table.querySelector("tbody tr[data-row-key] wt-placeholder"))
    .toBeTruthy();
  expect(rows(el).join()).toContain("Card payments");
  expect(rows(el).join()).not.toContain("Loading");
});

it("ends the loading indication when provider configuration cannot be read, and recovers on Retry", async () => {
  const api = modulesClient({
    listPaymentProviders: vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue([
        { providerId: "sumup", state: "connected" },
        { providerId: "stripe", state: "not_connected" },
      ]),
  });
  const { el } = await mountWidget<ModulesScreen>("dashboard-modules-screen", { api });
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[role=alert]")).not.toBeNull());
  await vi.waitFor(() => expect(rows(el).join()).toContain("Configuration unavailable"));
  expect(rows(el).join()).not.toContain("Loading");
  el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await vi.waitFor(() => expect(rows(el).join()).toContain("Needs setup"));
  expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
});

it("confirms provider Off separately from configuration and keeps attached-reader refusals visible", async () => {
  const api = modulesClient({
    setPaymentProviderState: vi.fn().mockRejectedValue({
      code: "payment.provider_in_use",
      params: { readerNames: ["Front reader"] },
    }),
  });
  const el = await mount(api);
  el.canManageProviders = true;
  await el.updateComplete;
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  const off = table.shadowRoot!.querySelector<HTMLElement>("[data-test=switch-sumup]");
  expect(off).not.toBeNull();
  off!.click();
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("sumup-connect-form")).toBeNull();
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-provider-state]")!.click();
  const message = () => formMessageOf(el.shadowRoot!.querySelector("wt-form-actions")!);
  await vi.waitFor(async () => expect((await message())?.textContent).toContain("Front reader"));
  expect((await message())!.querySelector("a")).toBeNull();
  const link = el.shadowRoot!.querySelector<HTMLAnchorElement>("[data-test=remove-readers]")!;
  expect(link.getAttribute("href")).toBe("/payments");
  expect(link.textContent?.trim()).toBe("Open Card readers");
  expect(api.setPaymentProviderState).toHaveBeenCalledWith("sumup", false, 0);
  await el.updateComplete;
  expect((await message())?.textContent).toContain("Front reader.");
});
it.each([390, 1280])(
  "shows a linked chevron when Configure is the provider's only action (%i px)",
  async (width) => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(width, 900);
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    const el = await mount(
      modulesClient({
        listModules: vi
          .fn()
          .mockResolvedValue([{ id: "sumup", category: "card-provider", enabled: true }]),
        listPaymentProviders: vi
          .fn()
          .mockResolvedValue([{ providerId: "sumup", state: "not_connected" }]),
      }),
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await expect.poll(() => table.hasAttribute("phone-rows")).toBe(width === 390);
    expect(
      table.shadowRoot!.querySelector('thead [data-actions] wt-icon[name="kebab"]'),
    ).toBeNull();
    const row = table.shadowRoot!.querySelector('tr[data-row-key="card-provider:sumup"]')!;
    if (width === 390) {
      expect(row.querySelector('[part="phone-row-title"]')?.textContent?.trim()).toBe("SumUp");
      expect(row.querySelector('[part="phone-row-end"]')?.textContent?.trim()).toBe("Enabled");
      expect(row.querySelector('[part="phone-row-detail"]')?.textContent?.trim()).toBe(
        "Needs setup",
      );
    }
    expect(row.querySelector("wt-row-actions")).toBeNull();
    const marker = row.querySelector('td:last-child wt-icon[name="chevron-right"]');
    expect(marker?.closest("td")?.querySelector("a")?.getAttribute("href")).toBe(
      "/modules/provider/sumup",
    );
  },
);

it.each([true, false])(
  "switches a provider from enabled=%s and refreshes its state without changing configuration",
  async (enabled) => {
    history.replaceState(null, "", "/modules/view/card-providers/state/all");
    const api = modulesClient({
      listModules: vi
        .fn()
        .mockResolvedValueOnce([{ id: "sumup", category: "card-provider", enabled, revision: 4 }])
        .mockResolvedValue([
          { id: "sumup", category: "card-provider", enabled: !enabled, revision: 5 },
        ]),
      setPaymentProviderState: vi.fn().mockResolvedValue({ enabled: !enabled, revision: 5 }),
    });
    const el = await mount(api);
    el.canManageProviders = true;
    await el.updateComplete;
    el.shadowRoot!.querySelector("wt-data-table")!
      .shadowRoot!.querySelector<HTMLElement>("[data-test=switch-sumup]")!
      .click();
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-provider-state]")!.click();
    await vi.waitFor(() => expect(rows(el).join()).toContain(enabled ? "Disabled" : "Enabled"));
    expect(api.setPaymentProviderState).toHaveBeenCalledWith("sumup", !enabled, 4);
    expect(rows(el).join()).toContain("Configured");
    expect(el.shadowRoot!.querySelector("wt-dialog")).toBeNull();
  },
);

it("offers no provider switch while the Payments module is disabled", async () => {
  history.replaceState(null, "", "/modules/view/card-providers/state/all");
  const el = await mount(
    modulesClient({
      listModules: vi.fn().mockResolvedValue([
        { id: "payments", category: "module", enabled: false },
        { id: "sumup", category: "card-provider", enabled: false, revision: 0 },
      ]),
    }),
  );
  el.canManageProviders = true;
  await el.updateComplete;
  expect(
    el
      .shadowRoot!.querySelector("wt-data-table")!
      .shadowRoot!.querySelector("[data-test=switch-sumup]"),
  ).toBeNull();
});

it("refreshes a stale provider revision so the open confirmation can be retried", async () => {
  const api = modulesClient({
    listModules: vi
      .fn()
      .mockResolvedValueOnce([
        { id: "sumup", category: "card-provider", enabled: true, revision: 0 },
      ])
      .mockResolvedValue([{ id: "sumup", category: "card-provider", enabled: true, revision: 1 }]),
    setPaymentProviderState: vi
      .fn()
      .mockRejectedValueOnce({ code: "settings.out_of_date" })
      .mockResolvedValue({ enabled: false, revision: 2 }),
  });
  const el = await mount(api);
  el.canManageProviders = true;
  await el.updateComplete;
  el.shadowRoot!.querySelector("wt-data-table")!
    .shadowRoot!.querySelector<HTMLElement>("[data-test=switch-sumup]")!
    .click();
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-provider-state]")!.click();
  await vi.waitFor(() => expect(api.listModules).toHaveBeenCalledTimes(2));
  await vi.waitFor(() =>
    expect(
      el
        .shadowRoot!.querySelector("[data-test=confirm-provider-state]")!
        .shadowRoot!.querySelector<HTMLButtonElement>("button")!.disabled,
    ).toBe(false),
  );
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-provider-state]")!.click();
  await vi.waitFor(() =>
    expect(api.setPaymentProviderState).toHaveBeenLastCalledWith("sumup", false, 1),
  );
});

it.each(
  ["bookings", "payments", "workforce-es"].flatMap((id) =>
    ["/modules/state/all", "/modules"].map((path) => ({ id, path })),
  ),
)("confirms $id and keeps its pending state visible at $path", async ({ id, path }) => {
  history.replaceState(null, "", path);
  const api = modulesClient({
    listModules: vi
      .fn()
      .mockResolvedValueOnce([
        { id, category: "module", enabled: true, applied: true, revision: 2 },
      ])
      .mockResolvedValue([{ id, category: "module", enabled: false, applied: true, revision: 3 }]),
    setModuleState: vi.fn().mockResolvedValue({ enabled: false, applied: true, revision: 3 }),
  });
  const el = await mount(api);
  expect(
    el
      .shadowRoot!.querySelector("wt-data-table")!
      .shadowRoot!.querySelector(`[data-test="switch-${id}"]`),
  ).toBeNull();
  el.canManageModules = true;
  await el.updateComplete;
  el.shadowRoot!.querySelector("wt-data-table")!
    .shadowRoot!.querySelector<HTMLElement>(`[data-test="switch-${id}"]`)!
    .click();
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-dialog")!.textContent).toContain("tills reconnect");
  expect(el.shadowRoot!.querySelector("wt-dialog")!.textContent).toContain("station");
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-provider-state]")!.click();
  await vi.waitFor(() => expect(rows(el).join()).toContain("Waiting for restart"));
  expect(rows(el).join()).toContain("Disabled");
  expect(api.setModuleState).toHaveBeenCalledWith(id, false, 2);
  expect(el.shadowRoot!.querySelector("wt-dialog")).toBeNull();
});
it("keeps a refused Bookings confirmation available and refreshes a stale revision", async () => {
  const api = modulesClient({
    listModules: vi
      .fn()
      .mockResolvedValueOnce([
        { id: "bookings", category: "module", enabled: true, applied: true, revision: 0 },
      ])
      .mockResolvedValue([
        { id: "bookings", category: "module", enabled: true, applied: true, revision: 1 },
      ]),
    setModuleState: vi
      .fn()
      .mockRejectedValueOnce({ code: "settings.out_of_date" })
      .mockResolvedValue({ enabled: false, applied: true, revision: 2 }),
  });
  const el = await mount(api);
  el.canManageModules = true;
  await el.updateComplete;
  el.shadowRoot!.querySelector("wt-data-table")!
    .shadowRoot!.querySelector<HTMLElement>("[data-test=switch-bookings]")!
    .click();
  await el.updateComplete;
  const confirm = () =>
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-provider-state]")!;
  confirm().click();
  await vi.waitFor(() => expect(api.listModules).toHaveBeenCalledTimes(2));
  await vi.waitFor(() =>
    expect(confirm().shadowRoot!.querySelector<HTMLButtonElement>("button")!.disabled).toBe(false),
  );
  expect(
    (await formMessageOf(el.shadowRoot!.querySelector("wt-form-actions")!))?.textContent,
  ).toContain("Someone else saved these settings");
  confirm().click();
  await vi.waitFor(() => expect(api.setModuleState).toHaveBeenLastCalledWith("bookings", false, 1));
});

it("keeps the Payments provider prerequisite refusal beside the confirmation", async () => {
  const el = await mount(
    modulesClient({
      setModuleState: vi.fn().mockRejectedValue({ code: "module.providers_enabled" }),
    }),
  );
  el.canManageModules = true;
  await el.updateComplete;
  el.shadowRoot!.querySelector("wt-data-table")!
    .shadowRoot!.querySelector<HTMLElement>("[data-test=switch-payments]")!
    .click();
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm-provider-state]")!.click();
  await vi.waitFor(async () =>
    expect(
      (await formMessageOf(el.shadowRoot!.querySelector("wt-form-actions")!))?.textContent,
    ).toContain("a card provider is on"),
  );
  expect(el.shadowRoot!.querySelector("wt-dialog")).not.toBeNull();
});
it("narrows the modules to those whose shown name or configuration matches the search, beside the Category and State choices", async () => {
  history.replaceState(null, "", "/modules/view/all/state/all");
  const el = await mount();
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  const rowKeys = () =>
    [...table.shadowRoot!.querySelectorAll("tr[data-row-key]")].map((row) =>
      row.getAttribute("data-row-key"),
    );
  const search = async (value: string) => {
    const box = tableSearchInput(table.shadowRoot!);
    box.value = value;
    box.dispatchEvent(new Event("input"));
    await table.updateComplete;
  };
  expect(tableSearchInput(table.shadowRoot!).getAttribute("aria-label")).toBe("Search modules");
  await search("spanish workforce");
  expect(rowKeys()).toEqual(["module:workforce-es"]);
  await search("needs setup");
  expect(rowKeys()).toEqual(["card-provider:stripe"]);
  expect(el.shadowRoot!.querySelector("[name=category]")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("[name=state]")).not.toBeNull();
});
it("keeps the Category and State choices on screen when no module matches them", async () => {
  const el = await mount();
  change(el, "category", "card-providers");
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=add-module]")!.click();
  await el.updateComplete;
  await el.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
  expect(rows(el)).toEqual([]);
  for (const name of ["category", "state"]) {
    const choice = el.shadowRoot!.querySelector<HTMLElement>(`[name=${name}]`);
    expect(choice).not.toBeNull();
    expect(choice!.checkVisibility()).toBe(true);
    const box = choice!.getBoundingClientRect();
    expect(box.width).toBeGreaterThan(0);
    expect(box.height).toBeGreaterThan(0);
  }
});

it.each([390, 1280])(
  "keeps Disconnect reachable without a provider panel or provider-switch permission (%i px)",
  async (width) => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(width, 900);
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    const { el } = await mountWidget<ModulesScreen>("dashboard-modules-screen", {
      api: modulesClient(),
      panels: [],
    });
    await vi.waitFor(() => expect(rows(el).join()).toContain("Configured"));
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await expect.poll(() => table.hasAttribute("phone-rows")).toBe(width === 390);
    const root = table.shadowRoot!;
    expect(root.querySelector("[data-test=disconnect-sumup]")).not.toBeNull();
    expect(root.querySelector("[data-test=configure-sumup]")).toBeNull();
    expect(root.querySelector("[data-test=switch-sumup]")).toBeNull();
    expect(root.querySelector("[data-test=disconnect-stripe]")).toBeNull();
  },
);

it("offers localized column choices and restores a hidden module state", async () => {
  setLocale("es-ES");
  localStorage.setItem("waitron.modules.table:columns", '{"state":false}');
  try {
    const el = await mount();
    const root = el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
    const heading = root.querySelector('thead th[data-pinned="end"]')!;
    await expect.element(page.elementLocator(heading)).toHaveAccessibleName("Acciones");
    const chooser = root.querySelector<HTMLElement>(".columns-trigger");
    expect(chooser?.getAttribute("aria-label")).toBe(tableDefaultWords("es-ES").customiseColumns);
    await userEvent.click(chooser!);
    expect(root.querySelector('input[data-column="state"]')).toHaveProperty("checked", false);
    expect(root.querySelector("wt-dialog")).toHaveProperty(
      "heading",
      tableDefaultWords("es-ES").customise,
    );
  } finally {
    localStorage.removeItem("waitron.modules.table:columns");
  }
});

const FAKE_SUMUP = {
  providerId: "sumup",
  displayNameKey: "modules.providers",
  strings: { en: {}, es: {} },
  renderConnectForm: ({ onConnected }: { onConnected: () => void }) =>
    html`<button data-test="fake-connect" @click=${onConnected}>Connect</button>`,
} as unknown as CardProviderPanel;

function openFakeSumup(el: ModulesScreen): void {
  el.shadowRoot!.querySelector("wt-data-table")!
    .shadowRoot!.querySelector<HTMLElement>("[data-test=configure-sumup]")!
    .click();
}

async function saveFakeSumup(el: ModulesScreen): Promise<void> {
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("wt-dialog [data-test=fake-connect]")!.click();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("wt-dialog")).toBeNull());
}

it("returns to Card readers after a provider connects, when Card readers sent the person here", async () => {
  history.replaceState(null, "", "/modules/view/card-providers/state/all/return-to/card-readers");
  const { el } = await mountWidget<ModulesScreen>("dashboard-modules-screen", {
    api: modulesClient(),
    panels: [FAKE_SUMUP],
  });
  await vi.waitFor(() => expect(rows(el)).toHaveLength(2));
  change(el, "state", "enabled");
  await el.updateComplete;
  expect(location.pathname).toBe(
    "/modules/view/card-providers/state/enabled/return-to/card-readers",
  );
  openFakeSumup(el);
  await saveFakeSumup(el);
  await vi.waitFor(() => expect(location.pathname).toBe("/payments"));
  history.back();
  await vi.waitFor(() =>
    expect(location.pathname).toBe("/modules/view/card-providers/state/enabled"),
  );
  expect(el.shadowRoot!.querySelector("wt-dialog")).toBeNull();
});

async function connectWithUnsavedInput(outcome: "kept" | "proceeded") {
  history.replaceState(
    null,
    "",
    "/modules/provider/sumup/view/card-providers/state/all/return-to/card-readers",
  );
  const api = modulesClient();
  const { el } = await mountWidget<ModulesScreen>("dashboard-modules-screen", {
    api,
    panels: [FAKE_SUMUP],
  });
  await vi.waitFor(() => expect(rows(el)).toHaveLength(2));
  const request = vi.fn<NavigationLeave["request"]>(async (proceed) => {
    if (outcome === "proceeded") await proceed();
    return outcome;
  });
  const guard = new NavigationGuard(window, { isDirty: () => true, request });
  onTestFinished(() => guard.dispose());
  const reads = vi.mocked(api.listModules).mock.calls.length;
  await saveFakeSumup(el);
  await vi.waitFor(() => expect(request).toHaveBeenCalled());
  return { api, request, reads };
}

it("clears the return without asking, then stays on Modules and reloads when leaving for Card readers is refused", async () => {
  const { api, request, reads } = await connectWithUnsavedInput("kept");
  await vi.waitFor(() =>
    expect(vi.mocked(api.listModules).mock.calls.length).toBeGreaterThan(reads),
  );
  expect(request).toHaveBeenCalledOnce();
  expect(new URL(request.mock.calls[0]![2]).pathname).toBe("/payments");
  expect(location.pathname).toBe("/modules/view/card-providers/state/all");
});

it("asks the leave question once, for the move to Card readers, when unsaved input is held", async () => {
  const { request } = await connectWithUnsavedInput("proceeded");
  await vi.waitFor(() => expect(location.pathname).toBe("/payments"));
  expect(request).toHaveBeenCalledOnce();
  expect(new URL(request.mock.calls[0]![2]).pathname).toBe("/payments");
});

it("stays on Modules after a provider connects when nothing sent the person here", async () => {
  history.replaceState(null, "", "/modules/view/card-providers/state/all");
  const api = modulesClient();
  const { el } = await mountWidget<ModulesScreen>("dashboard-modules-screen", {
    api,
    panels: [FAKE_SUMUP],
  });
  await vi.waitFor(() => expect(rows(el)).toHaveLength(2));
  const reads = vi.mocked(api.listModules).mock.calls.length;
  openFakeSumup(el);
  await saveFakeSumup(el);
  await vi.waitFor(() =>
    expect(vi.mocked(api.listModules).mock.calls.length).toBeGreaterThan(reads),
  );
  expect(location.pathname).toBe("/modules/view/card-providers/state/all");
});

describe("a provider row's row click", () => {
  async function mountWithPanel() {
    const { el } = await mountWidget<ModulesScreen>("dashboard-modules-screen", {
      api: modulesClient(),
      panels: [FAKE_SUMUP],
    });
    await vi.waitFor(() => expect(rows(el)).toHaveLength(3));
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    return { el, table };
  }
  function rowOf(table: HTMLElement, key: string) {
    return table.shadowRoot!.querySelector<HTMLElement>(`tbody tr[data-row-key="${key}"]`)!;
  }
  function laterCellSpot(table: HTMLElement) {
    const cell = rowOf(table, "card-provider:sumup").querySelector<HTMLElement>("td:nth-child(2)")!;
    return rowBlankSpot(cell, (box) => ({ x: box.width - 6, y: 2 }));
  }

  it("opens Configure from a later cell's blank space", async () => {
    const { el, table } = await mountWithPanel();
    const { button, click } = await laterCellSpot(table);
    expect(button).toBeInstanceOf(HTMLAnchorElement);
    expect(button.getAttribute("href")).toBe("/modules/provider/sumup");
    const configure = table.shadowRoot!.querySelector("[data-test=configure-sumup]");
    expect(configure).toBeInstanceOf(HTMLAnchorElement);
    expect(configure?.getAttribute("href")).toBe("/modules/provider/sumup");
    expect(button.getAttribute("aria-label")).toBe(
      `${text("modules.configure")}: ${text("modules.providers")}`,
    );
    await click();
    await el.updateComplete;
    expect(location.pathname).toBe("/modules/provider/sumup");
    expect(el.shadowRoot!.querySelectorAll("wt-dialog")).toHaveLength(1);
    expect(el.shadowRoot!.querySelector("wt-dialog [data-test=fake-connect]")).not.toBeNull();
  });

  it("draws no row link on a module row or a provider row without settings", async () => {
    const { table } = await mountWithPanel();
    expect(rowOf(table, "module:payments").querySelector(".row-activate")).toBeNull();
    expect(rowOf(table, "card-provider:stripe").querySelector(".row-activate")).toBeNull();
    expect(rowOf(table, "card-provider:sumup").querySelector(".row-activate")).not.toBeNull();
  });

  it("leaves Disconnect to do only its own action", async () => {
    const { el, table } = await mountWithPanel();
    await laterCellSpot(table);
    const actions = rowOf(table, "card-provider:sumup").querySelector("wt-row-actions")!;
    actions.shadowRoot!.querySelector<HTMLButtonElement>("button")!.click();
    await el.updateComplete;
    const disconnect = table.shadowRoot!.querySelector<HTMLElement>(
      "[data-test=disconnect-sumup]",
    )!;
    disconnect.click();
    await el.updateComplete;
    expect(disconnect.getAttribute("data-armed")).toBe("true");
    expect(el.shadowRoot!.querySelector("wt-dialog")).toBeNull();
  });

  it("hands focus back to the clicked row's link when Configure closes, in a browser that does not focus a clicked link", async () => {
    const { el, table } = await mountWithPanel();
    const { button, click } = await laterCellSpot(table);
    // Stands in for a browser that does not focus a clicked link: the dialog then has nothing of its own to return to.
    table.shadowRoot!.addEventListener("mousedown", (event) => event.preventDefault(), {
      capture: true,
    });
    await click();
    await el.updateComplete;
    expect(table.shadowRoot!.activeElement).not.toBe(button);
    await el.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.requestClose("cancel");
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("wt-dialog")).toBeNull());
    await vi.waitFor(() => expect(location.pathname).toBe("/modules"));
    expect(table.shadowRoot!.activeElement).toBe(button);
  });
});
