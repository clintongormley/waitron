import { SUPPORTED_LOCALES } from "@waitron/shared";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import {
  leaveCoordinatorFor,
  registerIcons,
  type WtFormActions,
  type WtInput,
  type WtTabs,
} from "@waitron/ui";
import { DASHBOARD_ICONS } from "./icons.js";
import { createRequest, LiveData } from "@waitron/dashboard-kit";
import type { DashboardApi } from "./api/client.js";
import type { BusinessDayStartPreview, VenueDefaults } from "./api/venue-api.js";
import { venueDetailsFixture } from "./testing/venue-details-fixture.js";
import { DashboardApp } from "./dashboard-app.js";
import { setLocale, t } from "./i18n/t.js";
import {
  mountReceiptEditor,
  receiptApi,
  receiptField,
  editReceipt,
  preview,
  receiptRoot,
} from "./testing/department-receipt-editor-fixture.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./widgets/test-helpers.js";
import {
  departmentDialog,
  mountReceiptTab,
  venueServiceModel,
} from "./testing/department-receipt-app-fixture.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});
async function venueServiceReads(path: string) {
  if (path.startsWith("/management-api/venue-service/opening-hours/year?")) {
    return new Promise<Response>(() => {});
  }
  const model = venueServiceModel();
  const answers: Record<string, unknown> = {
    "/management-api/venue-service": model,
  };
  return Response.json(answers[path] ?? []);
}
async function mount(
  path = "/venue-settings/view/languages",
  locale = "en-GB",
  theme: "light" | "dark" = "light",
  apiOverrides: Partial<DashboardApi> = {},
  permissions = ["venue.view", "venue.configure"],
) {
  history.replaceState(null, "", path);
  let logouts = 0;
  const locales: string[] = [];
  const { el: app, host } = await mountWidget<DashboardApp>(
    "dashboard-app",
    {
      api: {
        liveData: new LiveData(),
        getVenueDetails: async () => venueDetailsFixture(),
        getVenueLanguages: async () => ({
          content: { defaultLanguage: "es", languages: ["es", "en"] },
          contentSaved: true,
          receiptLanguage: {
            language: "es-ES",
            choices: ["es-ES", "ca-ES"],
            fixed: null,
            copies: [],
          },
          contentRules: { required: ["es"], official: ["es"] },
          requiredNote: null,
          kitchenLanguage: "es",
          kitchenLanguages: ["en", "es"],
        }),
        getContentTranslationGaps: async () => [],
        listStations: async () => [],
        listCourses: async () => [],
        getDepartmentReceipt: async () => ({
          receipt: {},
          venueDefaults: {},
          languages: ["es-ES"],
          warningLanguages: [],
          venueAddress: [],
          receiptPrinter: { id: null, choices: [], venue: null },
        }),
        getVenueDefaults: async () => ({
          defaultTakeawayVatRate: "10.00",
          takeawayVat: false,
          vatRates: ["0.00", "4.00", "10.00", "21.00"],
        }),
        getVenuePrivacy: async () => ({ privacyNoticeUrl: null, privacyEmail: null }),
        getVenueDepartments: async () => [],
        getMe: async () => ({
          personId: "p1",
          displayName: "Ada",
          email: "ada@example.com",
          roleIds: ["manager"],
          locale,
          venueLocale: locale,
          sessionDefault: locale,
          venueName: "Venue",
          permissions,
          modules: ["venue-service"],
        }),
        forgetLocales: () => {},
        getLocales: async () => ({
          locales: [
            { code: "en-GB", label: "English" },
            { code: "es-ES", label: SUPPORTED_LOCALES[0].label },
          ],
          venueDefault: "en-GB",
          loginDefault: "en-GB",
          venueName: "Venue",
          onboardingIntent: "prepare",
        }),
        getGoogleConfig: async () => ({ configured: false }),
        getVenueTheme: vi.fn().mockResolvedValue({ hash: "waitron", css: "", logo: null }),
        getLegalAbout: vi.fn().mockResolvedValue({ release: null, build: "test" }),
        getContentLanguages: async () => ({ defaultLanguage: "en", languages: ["en"] }),
        getStaffRoster: async () => [{ personId: "p1", displayName: "Ada" }],
        listMyShifts: async () => [],
        listMySwaps: async () => [],
        listMyAbsences: async () => [],
        listOrderStaff: async () => ({ staff: [] }),
        listOrdersPage: async () => ({
          rows: [],
          total: 0,
          page: 0,
          pageSize: 50,
          from: null,
          to: null,
        }),
        listAlerts: async () => ({ visible: false, alerts: [] }),
        getDiskStop: async () => ({ stopped: false, deleted: null }),
        passkeySignals: async () => ({
          rpId: "localhost",
          userId: "cDE",
          credentialIds: [],
          name: "ada@example.com",
          displayName: "Ada",
        }),
        logout: async () => {
          logouts++;
        },
        putLocale: async (code: string) => {
          locales.push(code);
        },
        ...apiOverrides,
      } as unknown as DashboardApi,
      request: createRequest({ fetchImpl: venueServiceReads }),
    },
    theme,
  );
  if (!permissions.includes("venue.view")) {
    await expect
      .poll(() => app.shadowRoot!.querySelector("[data-test=account-menu]"))
      .not.toBeNull();
    expect(app.shadowRoot!.querySelector("dashboard-venue-settings-screen")).toBeNull();
    return { app, host, logouts: () => logouts, locales };
  }
  if (!permissions.includes("venue.configure")) {
    await expect
      .poll(() => app.shadowRoot!.querySelector("dashboard-venue-settings-screen"))
      .toBeTruthy();
    return { app, host, logouts: () => logouts, locales };
  }
  await expect
    .poll(() =>
      app
        .shadowRoot!.querySelector("dashboard-venue-settings-screen")
        ?.shadowRoot?.querySelector('[slot="venue"] dashboard-venue-details-panel')
        ?.shadowRoot?.querySelector("[data-test=edit]"),
    )
    .toBeTruthy();
  return { app, host, logouts: () => logouts, locales };
}

async function draftVenueDetails(app: DashboardApp) {
  const { panel, street } = await editVenueDetails(app);
  await userEvent.fill(
    page.elementLocator(street.shadowRoot!.querySelector("input")!),
    "Different street",
  );
  return { panel, input: street };
}
function savedStreet(panel: HTMLElementTagNameMap["dashboard-venue-details-panel"]) {
  return panel.shadowRoot!.querySelector("[data-test=saved-addressLine1]")!.textContent!.trim();
}

it("the actual Venue details tab keeps a Venue details draft through Keep and restores it only after Discard", async () => {
  const { app } = await mount("/venue-settings/view/venue");
  const { panel, input } = await draftVenueDetails(app);
  await select(app, "languages");
  await expect.poll(() => app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(true);
  expect(selected(app)).toBe("venue");
  expect(input.checkVisibility()).toBe(true);
  expect(location.pathname).toBe("/venue-settings/view/venue");
  await choose(app, "keep");
  expect(input.value).toBe("Different street");
  await select(app, "languages");
  await choose(app, "discard");
  await expect.poll(() => selected(app)).toBe("languages");
  expect(location.pathname).toBe("/venue-settings/view/languages");
  await panel.updateComplete;
  expect(inViewMode(panel)).toBe(true);
  expect(savedStreet(panel)).toBe("Calle Mayor 1");
  expect(input.checkVisibility()).toBe(false);
});

it("real history Back waits for a Venue details draft decision and Forward restores its accepted baseline", async () => {
  const { app } = await mount("/venue-settings/view/languages");
  await select(app, "venue");
  const { panel, input } = await draftVenueDetails(app);
  history.back();
  await choose(app, "keep");
  expect(selected(app)).toBe("venue");
  expect(input.value).toBe("Different street");
  expect(location.pathname).toBe("/venue-settings/view/venue");
  history.back();
  await choose(app, "discard");
  await expect.poll(() => selected(app)).toBe("languages");
  history.forward();
  await expect.poll(() => selected(app)).toBe("venue");
  await panel.updateComplete;
  expect(inViewMode(panel)).toBe(true);
  expect(savedStreet(panel)).toBe("Calle Mayor 1");
  expect(app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
});

it("a Venue details draft protects sidebar, voluntary logout and language replacement before their actions", async () => {
  const { app, logouts, locales } = await mount("/venue-settings/view/venue");
  const { input } = await draftVenueDetails(app);
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-overview]")!.click();
  await choose(app, "keep");
  expect(location.pathname).toBe("/venue-settings/view/venue");
  expect(input.value).toBe("Different street");
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=logout]")!.click();
  await choose(app, "keep");
  expect(logouts()).toBe(0);
  app.shadowRoot!.querySelector("wt-language-chooser")!.dispatchEvent(
    new CustomEvent("wt-locale-selected", {
      detail: { code: "es-ES" },
      bubbles: true,
      composed: true,
    }),
  );
  await choose(app, "keep");
  expect(locales).toEqual([]);
  expect(input.value).toBe("Different street");
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-overview]")!.click();
  await choose(app, "discard");
  await expect.poll(() => location.pathname).toBe("/overview");
  expect(input.isConnected).toBe(false);
});

it("forced expiry clears a Venue details draft and makes its unanswered Discard inert", async () => {
  const { app, logouts } = await mount("/venue-settings/view/venue");
  const { panel, input } = await draftVenueDetails(app);
  await select(app, "languages");
  const warning = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => warning.open).toBe(true);
  await warning.updateComplete;
  const discard = warning.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!;
  window.dispatchEvent(
    new CustomEvent("waitron-session-invalid", { detail: { code: "management_session.expired" } }),
  );
  await expect.poll(() => panel.isConnected).toBe(false);
  discard.click();
  expect(logouts()).toBe(0);
  expect(input.isConnected).toBe(false);
  expect(location.pathname).toBe("/");
  const unload = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(false);
});

function settings(app: DashboardApp) {
  return app.shadowRoot!.querySelector("dashboard-venue-settings-screen")!;
}
function detailsPanel(app: DashboardApp, section: "venue" | "business" = "venue") {
  return settings(app).shadowRoot!.querySelector<
    HTMLElementTagNameMap["dashboard-venue-details-panel"]
  >(`[slot="${section}"] dashboard-venue-details-panel`)!;
}
function tabs(app: DashboardApp) {
  return settings(app).shadowRoot!.querySelector<WtTabs>("wt-tabs")!;
}
function selected(app: DashboardApp) {
  return tabs(app)
    .shadowRoot!.querySelector("[role=tab][aria-selected=true]")
    ?.getAttribute("data-key");
}
async function select(app: DashboardApp, key: string) {
  await userEvent.click(
    page.elementLocator(tabs(app).shadowRoot!.querySelector(`[role=tab][data-key=${key}]`)!),
  );
}
async function choose(app: DashboardApp, decision: "keep" | "discard") {
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => question.open).toBe(true);
  await question.updateComplete;
  await userEvent.click(
    page.elementLocator(question.shadowRoot!.querySelector(`[data-choice=${decision}]`)!),
  );
  await expect.poll(() => question.open).toBe(false);
}

it("ignores a repeated tab target and another leave target while deciding and changes only to the accepted target", async () => {
  const { app } = await mount("/venue-settings/view/venue");
  await draftVenueDetails(app);
  await select(app, "languages");
  await expect.poll(() => app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(true);
  tabs(app).shadowRoot!.querySelector<HTMLButtonElement>("[data-key=languages]")!.click();
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-overview]")!.click();
  await tabs(app).updateComplete;
  expect(selected(app)).toBe("venue");
  await choose(app, "discard");
  await expect.poll(() => selected(app)).toBe("languages");
  expect(location.pathname).toBe("/venue-settings/view/languages");
});

it("asks before leaving the business-day draft through its opening-hours link", async () => {
  const preview: BusinessDayStartPreview = {
    revision: 0,
    previousDay: {
      businessDay: "2026-10-06",
      dayCutover: "06:00",
      startAt: "2026-10-06T04:00:00.000Z",
      endAt: "2026-10-07T01:00:00.000Z",
    },
    effectiveDay: {
      businessDay: "2026-10-07",
      dayCutover: "03:00",
      startAt: "2026-10-07T01:00:00.000Z",
      endAt: "2026-10-08T01:00:00.000Z",
    },
    conflicts: [{ departmentId: "restaurant", weekday: 1, rangeIndex: 0, reason: "range" }],
    conflictCount: 1,
    unlistedCount: 0,
    backupDeadlines: { archive: null, cloud: null },
  };
  const { app } = await mount("/venue-settings/view/venue", "en-GB", "light", {
    previewBusinessDayStart: async () => preview,
  });
  const day = detailsPanel(app).shadowRoot!.querySelector("dashboard-business-day-start-editor")!;
  await expect.poll(() => day.shadowRoot?.querySelector("[data-test=change]")).toBeTruthy();
  await userEvent.click(page.elementLocator(day.shadowRoot!.querySelector("[data-test=change]")!));
  const field = day.shadowRoot!.querySelector<WtInput>("wt-input[name=dayCutover]")!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  await userEvent.fill(page.elementLocator(input), "03:00");
  const link = page.elementLocator(day).getByRole("link", { name: "Review opening hours" });
  await userEvent.click(link);
  await choose(app, "keep");
  expect(location.pathname).toBe("/venue-settings/view/venue");
  expect(input.value).toBe("03:00");
  await userEvent.click(link);
  await choose(app, "discard");
  await expect.poll(() => location.pathname).toMatch(/^\/opening-hours(?:\/|$)/);
});

it("a reverted Venue details draft lets the real container tab switch without warning", async () => {
  const { app } = await mount("/venue-settings/view/venue");
  const { input } = await draftVenueDetails(app);
  await userEvent.fill(
    page.elementLocator(input.shadowRoot!.querySelector("input")!),
    "Calle Mayor 1",
  );
  await select(app, "languages");
  await expect.poll(() => selected(app)).toBe("languages");
  expect(app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  expect(location.pathname).toBe("/venue-settings/view/languages");
});

it("a real Venue details draft stays visible through its container tab warning", async () => {
  const { app } = await mount("/venue-settings/view/venue");
  const panel = detailsPanel(app);
  await expect.poll(() => panel.shadowRoot?.querySelector("[data-test=edit]")).toBeTruthy();
  panel.shadowRoot!.querySelector<HTMLElement>("[data-test=edit]")!.click();
  await panel.updateComplete;
  const street = panel.shadowRoot!.querySelector<WtInput>("[name=addressLine1]")!;
  await street.updateComplete;
  await userEvent.fill(
    page.elementLocator(street.shadowRoot!.querySelector("input")!),
    "Different street",
  );
  await select(app, "languages");
  await expect.poll(() => app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(true);
  expect(selected(app)).toBe("venue");
  expect(street.checkVisibility()).toBe(true);
  await choose(app, "keep");
  expect(street.value).toBe("Different street");
  expect(selected(app)).toBe("venue");
  await select(app, "languages");
  await choose(app, "discard");
  await expect.poll(() => selected(app)).toBe("languages");
  await panel.updateComplete;
  expect(street.isConnected).toBe(false);
  expect(panel.shadowRoot!.querySelector("wt-input")).toBeNull();
  expect(inViewMode(panel)).toBe(true);
  expect(
    panel.shadowRoot!.querySelector("[data-test=saved-addressLine1]")!.textContent!.trim(),
  ).toBe("Calle Mayor 1");
});

async function editVenueDetails(app: DashboardApp) {
  const panel = detailsPanel(app);
  await expect.poll(() => panel.shadowRoot?.querySelector("[data-test=edit]")).toBeTruthy();
  panel.shadowRoot!.querySelector<HTMLElement>("[data-test=edit]")!.click();
  await panel.updateComplete;
  const street = panel.shadowRoot!.querySelector<WtInput>("[name=addressLine1]")!;
  await street.updateComplete;
  return { panel, street };
}
function inViewMode(panel: HTMLElementTagNameMap["dashboard-venue-details-panel"]) {
  return (
    panel.shadowRoot!.querySelector("[data-test=edit]") !== null &&
    panel.shadowRoot!.querySelector("wt-input") === null
  );
}

it("a Venue details edit with nothing changed ends when its tab is left", async () => {
  const { app } = await mount("/venue-settings/view/venue");
  const { panel } = await editVenueDetails(app);
  await select(app, "languages");
  await expect.poll(() => selected(app)).toBe("languages");
  expect(app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  await select(app, "venue");
  await expect.poll(() => selected(app)).toBe("venue");
  expect(inViewMode(panel)).toBe(true);
});

it("a changed Venue details edit survives Keep and ends in view mode after Discard", async () => {
  const { app } = await mount("/venue-settings/view/venue");
  const { panel, street } = await editVenueDetails(app);
  await userEvent.fill(
    page.elementLocator(street.shadowRoot!.querySelector("input")!),
    "Different street",
  );
  await select(app, "languages");
  await choose(app, "keep");
  expect(selected(app)).toBe("venue");
  expect(inViewMode(panel)).toBe(false);
  expect(panel.shadowRoot!.querySelector<WtInput>("[name=addressLine1]")!.value).toBe(
    "Different street",
  );
  await select(app, "languages");
  await choose(app, "discard");
  await expect.poll(() => selected(app)).toBe("languages");
  await select(app, "venue");
  await expect.poll(() => selected(app)).toBe("venue");
  await panel.updateComplete;
  expect(inViewMode(panel)).toBe(true);
  expect(
    panel.shadowRoot!.querySelector("[data-test=saved-addressLine1]")!.textContent!.trim(),
  ).toBe("Calle Mayor 1");
});

it("keyboard tab navigation holds the edited panel until Discard", async () => {
  const { app } = await mount("/venue-settings/view/venue");
  const { input } = await draftVenueDetails(app);
  tabs(app).shadowRoot!.querySelector<HTMLButtonElement>("[data-key=venue]")!.focus();
  await userEvent.keyboard("{End}");
  expect(app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(true);
  expect(selected(app)).toBe("venue");
  expect(input.checkVisibility()).toBe(true);
  await choose(app, "discard");
  await expect.poll(() => selected(app)).toBe("languages");
});

for (const locale of ["en-GB", "es-ES"]) {
  for (const theme of ["light", "dark"] as const) {
    for (const width of [390, 1280]) {
      it(`renders the real Venue details tab warning in ${locale}/${theme}/${width}`, async () => {
        await page.viewport(width, 900);
        expect(window.innerWidth).toBe(width);
        const { app, host } = await mount("/venue-settings/view/venue", locale, theme);
        expect(host.dataset.theme).toBe(theme);
        const panel = detailsPanel(app);
        await expect.poll(() => panel.shadowRoot?.querySelector("[data-test=edit]")).toBeTruthy();
        panel.shadowRoot!.querySelector<HTMLElement>("[data-test=edit]")!.click();
        await panel.updateComplete;
        const street = panel.shadowRoot!.querySelector<WtInput>("[name=addressLine1]")!;
        await street.updateComplete;
        await userEvent.fill(
          page.elementLocator(street.shadowRoot!.querySelector("input")!),
          "Different street",
        );
        await select(app, "languages");
        const warning = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
        await expect.poll(() => warning.open).toBe(true);
        expect(selected(app)).toBe("venue");
        await warning.updateComplete;
        await commands.parkPointer();
        await expectNoA11yViolations(warning);
        await page.screenshot({
          path: `node_modules/.cache/w69-venue-look/${locale}-${theme}-${width}-warning.png`,
        });
        await choose(app, "keep");
        expect(street.value).toBe("Different street");
        expect(street.checkVisibility()).toBe(true);
        await page.screenshot({
          path: `node_modules/.cache/w69-venue-look/${locale}-${theme}-${width}-kept.png`,
        });
        await select(app, "languages");
        await choose(app, "discard");
        await expect.poll(() => selected(app)).toBe("languages");
      });
    }
  }
}

for (const locale of ["en-GB", "es-ES"]) {
  for (const theme of ["light", "dark"] as const) {
    for (const width of [390, 1280]) {
      it(`department receipt preview retains edited appearance in ${locale}/${theme}/${width}`, async () => {
        const viewport = { width: innerWidth, height: innerHeight };
        await page.viewport(width, 900);
        setLocale(locale);
        registerIcons(DASHBOARD_ICONS);
        try {
          const api = receiptApi();
          api.previewReceiptDraft.mockImplementation(async (draft) =>
            preview(draft.receipt.headerSubtitle?.["es-ES"] ?? "Bar"),
          );
          const { app, host, el } = await mountReceiptEditor(api, theme);
          const input = receiptField(el, "headerSubtitle-es-ES");
          await editReceipt(el, "headerSubtitle-es-ES", "Edited heading");
          expect(input.value).toBe("Edited heading");
          const event = new Event("beforeunload", { cancelable: true });
          window.dispatchEvent(event);
          expect(event.defaultPrevented).toBe(true);
          await expect
            .poll(() => api.previewReceiptDraft.mock.lastCall?.[0])
            .toMatchObject({
              departmentId: "bar",
              receipt: { headerSubtitle: { "es-ES": "Edited heading" } },
            });
          await expect
            .poll(() => receiptRoot(el).querySelector(".paper")?.textContent)
            .toContain("Edited heading");
          let left = false;
          for (const decision of ["keep", "discard"] as const) {
            const pending = app.leave.coordinator.request({
              scopes: "all",
              reason: "navigation",
              proceed() {
                left = true;
              },
            });
            const warning = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
            await expect.poll(() => warning.open).toBe(true);
            await warning.updateComplete;
            await commands.parkPointer();
            await expectNoA11yViolations(warning);
            await userEvent.click(
              page.elementLocator(warning.shadowRoot!.querySelector(`[data-choice=${decision}]`)!),
            );
            expect(await pending).toBe(decision === "keep" ? "kept" : "proceeded");
            await el.updateComplete;
            expect(input.value).toBe(decision === "keep" ? "Edited heading" : "Bar");
            expect(left).toBe(decision === "discard");
          }
          expect(innerWidth).toBe(width);
          await expectNoA11yViolations(host);
          expect(api.putDepartmentReceipt).not.toHaveBeenCalled();
        } finally {
          await page.viewport(viewport.width, viewport.height);
        }
      });
    }
  }
}

it("the Receipts tab's Escape protects the appearance before closing", async () => {
  const { app, editor: el } = await mountReceiptTab();
  const dialog = departmentDialog(app)!.shadowRoot!.querySelector("wt-modal")!;
  await editReceipt(el, "headerSubtitle-es-ES", "Edited heading");
  const input = receiptField(el, "headerSubtitle-es-ES");
  for (const decision of ["keep", "discard"] as const) {
    await userEvent.keyboard("{Escape}");
    const warning = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => warning.open).toBe(true);
    await warning.updateComplete;
    const closed =
      decision === "discard"
        ? new Promise((resolve) => dialog.addEventListener("wt-close", resolve, { once: true }))
        : undefined;
    await userEvent.click(
      page.elementLocator(warning.shadowRoot!.querySelector(`[data-choice=${decision}]`)!),
    );
    await closed;
    await expect.poll(() => dialog.open).toBe(decision === "keep");
    if (decision === "keep") expect(input.value).toBe("Edited heading");
  }
  await expect.poll(() => input.isConnected).toBe(false);
  expect(leaveCoordinatorFor(app.shadowRoot!.querySelector("wt-unsaved-changes")!)!.isDirty()).toBe(
    false,
  );
});

it("an obsolete receipt department query cannot bypass a venue draft leave decision", async () => {
  const { app } = await mount("/venue-settings/view/venue?departmentId=bar");
  const details = detailsPanel(app);
  await expect.poll(() => details.shadowRoot?.querySelector("[data-test=edit]")).toBeTruthy();
  await userEvent.click(
    page.elementLocator(details.shadowRoot!.querySelector("[data-test=edit]")!),
  );
  await expect.poll(() => details.shadowRoot?.querySelector("[name=addressLine1]")).toBeTruthy();
  const address = details.shadowRoot!.querySelector<WtInput>("[name=addressLine1]")!;
  await address.updateComplete;
  const saved = address.value;
  await userEvent.fill(
    page.elementLocator(address.shadowRoot!.querySelector("input")!),
    "Draft street",
  );
  await select(app, "languages");
  await choose(app, "keep");
  expect(selected(app)).toBe("venue");
  expect(address.value).toBe("Draft street");
  await select(app, "languages");
  await choose(app, "discard");
  await expect.poll(() => selected(app)).toBe("languages");
  expect(address.isConnected).toBe(false);
  await select(app, "venue");
  await expect.poll(() => selected(app)).toBe("venue");
  await userEvent.click(
    page.elementLocator(details.shadowRoot!.querySelector("[data-test=edit]")!),
  );
  await expect
    .poll(() => details.shadowRoot!.querySelector<WtInput>("[name=addressLine1]")?.value)
    .toBe(saved);
});

it("a legal-name change on Business re-reads the banner's name", async () => {
  let legalName = "Issuer SL";
  const getMe = vi.fn(async () => ({
    personId: "p1",
    displayName: "Ada",
    email: "ada@example.com",
    roleIds: ["manager"],
    locale: "en-GB",
    venueLocale: "en-GB",
    sessionDefault: "en-GB",
    venueName: legalName,
    permissions: ["venue.view", "venue.configure"],
    modules: ["venue-service"],
  }));
  const { app } = await mount("/venue-settings/view/business", "en-GB", "light", {
    getMe,
    renameTaxpayer: async (input: { legalName: string }) => {
      legalName = input.legalName;
      const model = venueDetailsFixture();
      return { model: { ...model, issuer: { ...model.issuer, legalName } } };
    },
  } as Partial<DashboardApi>);
  const banner = () => app.shadowRoot!.querySelector("[data-test=venue-name]")!.textContent!.trim();
  await expect.poll(banner).toBe("Issuer SL");
  const panel = detailsPanel(app, "business");
  await expect
    .poll(() => panel.shadowRoot?.querySelector("[data-test=change-legal-name]"))
    .toBeTruthy();
  panel.shadowRoot!.querySelector<HTMLElement>("[data-test=change-legal-name]")!.click();
  const host = panel.shadowRoot!.querySelector("dashboard-legal-name-dialog")!;
  await host.updateComplete;
  const dialog = host.shadowRoot!.querySelector("wt-dialog")!;
  const input = dialog.querySelector<WtInput>("wt-input[name=legalName]")!;
  await input.updateComplete;
  await userEvent.fill(page.elementLocator(input.shadowRoot!.querySelector("input")!), "New SL");
  const calls = getMe.mock.calls.length;
  dialog.querySelector<HTMLElement>("wt-button[data-test=save-legal-name]")!.click();
  await expect.poll(banner).toBe("New SL");
  expect(getMe.mock.calls.length).toBe(calls + 1);
  expect(location.pathname).toBe("/venue-settings/view/business");
});

it("a legal-name change refused because the name changed elsewhere re-reads the banner's name", async () => {
  let venueName = "Issuer SL";
  const getMe = vi.fn(async () => ({
    personId: "p1",
    displayName: "Ada",
    email: "ada@example.com",
    roleIds: ["manager"],
    locale: "en-GB",
    venueLocale: "en-GB",
    sessionDefault: "en-GB",
    venueName,
    permissions: ["venue.view", "venue.configure"],
    modules: ["venue-service"],
  }));
  const { app } = await mount("/venue-settings/view/business", "en-GB", "light", {
    getMe,
    renameTaxpayer: async () => {
      venueName = "Elsewhere SL";
      throw Object.assign(new Error("changed"), { code: "venue.detail_changed" });
    },
  } as Partial<DashboardApi>);
  const banner = () => app.shadowRoot!.querySelector("[data-test=venue-name]")!.textContent!.trim();
  await expect.poll(banner).toBe("Issuer SL");
  const { dialog } = await openLegalName(app, "New SL");
  dialog.querySelector<HTMLElement>("wt-button[data-test=save-legal-name]")!.click();
  await expect.poll(banner).toBe("Elsewhere SL");
});

async function openLegalName(app: DashboardApp, typed?: string) {
  await select(app, "business");
  await expect.poll(() => selected(app)).toBe("business");
  const panel = detailsPanel(app, "business");
  await expect
    .poll(() => panel.shadowRoot?.querySelector("[data-test=change-legal-name]"))
    .toBeTruthy();
  panel.shadowRoot!.querySelector<HTMLElement>("[data-test=change-legal-name]")!.click();
  const host = panel.shadowRoot!.querySelector("dashboard-legal-name-dialog")!;
  await host.updateComplete;
  const dialog = host.shadowRoot!.querySelector("wt-dialog")!;
  const input = dialog.querySelector<WtInput>("wt-input[name=legalName]")!;
  await input.updateComplete;
  if (typed !== undefined)
    await userEvent.fill(page.elementLocator(input.shadowRoot!.querySelector("input")!), typed);
  const native = dialog.shadowRoot!.querySelector<HTMLDialogElement>("dialog")!;
  return { host, dialog, input, native };
}

async function tabStillClickable(app: DashboardApp, key: string) {
  try {
    await userEvent.click(
      page.elementLocator(tabs(app).shadowRoot!.querySelector(`[role=tab][data-key=${key}]`)!),
      { timeout: 1000 },
    );
    return true;
  } catch {
    return false;
  }
}

it("leaving Business by Back and Discard closes a changed legal-name dialog", async () => {
  const { app } = await mount();
  const { host, dialog, native } = await openLegalName(app, "Proposed SL");
  history.back();
  await choose(app, "discard");
  await expect.poll(() => selected(app)).toBe("languages");
  await host.updateComplete;
  expect(dialog.open).toBe(false);
  expect(native.matches(":modal")).toBe(false);
  expect(await tabStillClickable(app, "languages")).toBe(true);
  await select(app, "languages");
  await expect.poll(() => selected(app)).toBe("languages");
  expect(app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
});

it("a rename answered after Back and Discard closed its dialog still updates the banner", async () => {
  let legalName = "Venue";
  const getMe = vi.fn(async () => ({
    personId: "p1",
    displayName: "Ada",
    email: "ada@example.com",
    roleIds: ["manager"],
    locale: "en-GB",
    venueLocale: "en-GB",
    sessionDefault: "en-GB",
    venueName: legalName,
    permissions: ["venue.view", "venue.configure"],
    modules: ["venue-service"],
  }));
  let answer!: () => void;
  const { app } = await mount(undefined, "en-GB", "light", {
    getMe,
    renameTaxpayer: (input: { legalName: string }) =>
      new Promise((resolve) => {
        answer = () => {
          legalName = input.legalName;
          const model = venueDetailsFixture();
          resolve({ model: { ...model, issuer: { ...model.issuer, legalName } } });
        };
      }),
  } as Partial<DashboardApi>);
  const banner = () => app.shadowRoot!.querySelector("[data-test=venue-name]")!.textContent!.trim();
  await expect.poll(banner).toBe("Venue");
  const { host, dialog, native } = await openLegalName(app, "New SL");
  dialog.querySelector<HTMLElement>("wt-button[data-test=save-legal-name]")!.click();
  await expect.poll(() => answer).toBeTypeOf("function");
  history.back();
  await choose(app, "discard");
  await expect.poll(() => selected(app)).toBe("languages");
  await host.updateComplete;
  expect(dialog.open).toBe(false);
  expect(native.matches(":modal")).toBe(false);
  answer();
  await expect.poll(banner).toBe("New SL");
  expect(app.shadowRoot!.querySelector('[data-test="save-refusal"]')).toBeNull();
  await host.updateComplete;
  expect(dialog.open).toBe(false);
  expect(native.matches(":modal")).toBe(false);
  expect(await tabStillClickable(app, "languages")).toBe(true);
});

it.each([
  ["en-GB", "light", 390],
  ["en-GB", "dark", 390],
  ["es-ES", "light", 390],
  ["es-ES", "dark", 390],
  ["en-GB", "light", 1280],
  ["en-GB", "dark", 1280],
  ["es-ES", "light", 1280],
  ["es-ES", "dark", 1280],
] as const)(
  "a rename refused after Back and Discard closed its dialog says so on the current page (%s, %s, %s)",
  async (locale, theme, width) => {
    const original = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    onTestFinished(() => page.viewport(original.width, original.height));
    let refuse!: () => void;
    const { app } = await mount(undefined, locale, theme, {
      renameTaxpayer: () =>
        new Promise((_, reject) => {
          refuse = () =>
            reject(Object.assign(new Error("changed"), { code: "venue.detail_changed" }));
        }),
    } as Partial<DashboardApi>);
    const { host, dialog, native } = await openLegalName(app, "New SL");
    dialog.querySelector<HTMLElement>("wt-button[data-test=save-legal-name]")!.click();
    await expect.poll(() => refuse).toBeTypeOf("function");
    history.back();
    await choose(app, "discard");
    await expect.poll(() => selected(app)).toBe("languages");
    const alerts =
      app.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-toast"]>("[data-test=alert-toast]")!;
    alerts.message = "Two alerts";
    alerts.open = true;
    await alerts.updateComplete;
    const pageTop = settings(app).getBoundingClientRect().top;
    refuse();
    const notice = () =>
      app.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        '[data-test="save-refusal"]',
      );
    const words =
      locale === "en-GB"
        ? "The legal-name change was not confirmed."
        : t("venue_details.legal_name_not_saved");
    await expect
      .poll(() => notice()?.shadowRoot?.querySelector("p")?.textContent?.trim())
      .toBe(words);
    expect(notice()!.variant).toBe("floating-dismissible");
    expect(notice()!.parentElement!.classList.contains("toast-stack")).toBe(true);
    expect(settings(app).getBoundingClientRect().top).toBe(pageTop);
    const box = notice()!.getBoundingClientRect();
    expect(alerts.getBoundingClientRect().top - box.bottom).toBe(8);
    alerts.open = false;
    await alerts.updateComplete;
    expect(box.width).toBeGreaterThan(0);
    expect(box.right).toBeLessThanOrEqual(width);
    expect(box.top).toBeGreaterThanOrEqual(0);
    await expectNoA11yViolations(notice()!);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await host.updateComplete;
    expect(dialog.open).toBe(false);
    expect(native.matches(":modal")).toBe(false);
    expect(dialog.querySelector<WtFormActions>("wt-form-actions")!.error).toBe("");
    expect(await tabStillClickable(app, "languages")).toBe(true);
    app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-overview]")!.click();
    await expect.poll(() => location.pathname).toBe("/overview");
    expect(notice()?.message).toBe(words);
    history.back();
    await expect.poll(() => settings(app)).toBeTruthy();
    expect(notice()?.message).toBe(words);
    const escaped = vi.fn();
    app.addEventListener("wt-close", escaped);
    notice()!.shadowRoot!.querySelector<HTMLElement>("wt-icon-button")!.click();
    await expect.poll(notice).toBeNull();
    expect(escaped).not.toHaveBeenCalled();
    expect(settings(app).shadowRoot!.activeElement).toBe(
      settings(app).shadowRoot!.querySelector("h1"),
    );
  },
);

for (const ended of ["removed", "expired", "new session"] as const) {
  it(`does not announce a legal-name refusal after the saving session is ${ended}`, async () => {
    let refuse!: () => void;
    const { app } = await mount(undefined, "en-GB", "light", {
      renameTaxpayer: () =>
        new Promise((_, reject) => {
          refuse = () => reject({ code: "connection.failed" });
        }),
    } as Partial<DashboardApi>);
    const { dialog } = await openLegalName(app, "Proposed Ltd");
    dialog.querySelector<HTMLElement>("[data-test=save-legal-name]")!.click();
    await expect.poll(() => refuse).toBeTypeOf("function");
    if (ended === "removed") app.remove();
    else if (ended === "new session") {
      app.sessionEpoch.advance();
      dialog.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
    } else {
      window.dispatchEvent(
        new CustomEvent("waitron-session-invalid", {
          detail: { code: "management_session.expired" },
        }),
      );
      await expect.poll(() => dialog.isConnected).toBe(false);
    }
    refuse();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await app.updateComplete;
    if (ended === "expired") {
      app
        .shadowRoot!.querySelector("dashboard-login-screen")!
        .dispatchEvent(new CustomEvent("logged-in", { bubbles: true, composed: true }));
      await expect
        .poll(() => app.shadowRoot!.querySelector('[data-test="nav-overview"]'))
        .toBeTruthy();
    }
    expect(app.shadowRoot!.querySelector('[data-test="save-refusal"]')).toBeNull();
  });
}

it("signing out clears a late-save notice before the next sign-in", async () => {
  let refuse!: () => void;
  const { app } = await mount(undefined, "en-GB", "light", {
    renameTaxpayer: () =>
      new Promise((_, reject) => {
        refuse = () => reject({ code: "connection.failed" });
      }),
  } as Partial<DashboardApi>);
  const { dialog } = await openLegalName(app, "Proposed Ltd");
  dialog.querySelector<HTMLElement>("[data-test=save-legal-name]")!.click();
  await expect.poll(() => refuse).toBeTypeOf("function");
  history.back();
  await choose(app, "discard");
  await expect.poll(() => selected(app)).toBe("languages");
  refuse();
  await expect.poll(() => app.shadowRoot!.querySelector('[data-test="save-refusal"]')).toBeTruthy();
  window.dispatchEvent(
    new CustomEvent("waitron-session-invalid", { detail: { code: "management_session.expired" } }),
  );
  await expect.poll(() => app.shadowRoot!.querySelector("dashboard-login-screen")).toBeTruthy();
  app
    .shadowRoot!.querySelector("dashboard-login-screen")!
    .dispatchEvent(new CustomEvent("logged-in", { bubbles: true, composed: true }));
  await expect.poll(() => app.shadowRoot!.querySelector('[data-test="nav-overview"]')).toBeTruthy();
  expect(app.shadowRoot!.querySelector('[data-test="save-refusal"]')).toBeNull();
});

it("leaving Business by Back and Keep leaves the legal-name dialog open with its draft", async () => {
  const { app } = await mount();
  const { host, dialog, input, native } = await openLegalName(app, "Proposed SL");
  history.back();
  await choose(app, "keep");
  await host.updateComplete;
  expect(selected(app)).toBe("business");
  expect(dialog.open).toBe(true);
  expect(native.matches(":modal")).toBe(true);
  expect(native.checkVisibility()).toBe(true);
  expect(input.value).toBe("Proposed SL");
});

it("leaving Business by Back closes an unchanged legal-name dialog", async () => {
  const { app } = await mount();
  const { host, dialog, native } = await openLegalName(app);
  history.back();
  await expect.poll(() => selected(app)).toBe("languages");
  expect(app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  await host.updateComplete;
  expect(dialog.open).toBe(false);
  expect(native.matches(":modal")).toBe(false);
  expect(await tabStillClickable(app, "languages")).toBe(true);
});

it("the newest banner read wins when two reads finish in the opposite order", async () => {
  const response = (venueName: string) => ({
    personId: "p1",
    displayName: "Ada",
    email: "ada@example.com",
    roleIds: ["manager"],
    locale: "en-GB",
    venueLocale: "en-GB",
    sessionDefault: "en-GB",
    venueName,
    permissions: ["venue.view", "venue.configure"],
    modules: ["venue-service"],
  });
  const pending: ((value: ReturnType<typeof response>) => void)[] = [];
  const getMe = vi
    .fn()
    .mockResolvedValueOnce(response("Initial SL"))
    .mockImplementation(() => new Promise((resolve) => pending.push(resolve)));
  const { app } = await mount("/venue-settings/view/venue", "en-GB", "light", {
    getMe,
  });
  const banner = () => app.shadowRoot!.querySelector("[data-test=venue-name]")!.textContent!.trim();
  await expect.poll(banner).toBe("Initial SL");
  const changed = () =>
    settings(app).dispatchEvent(
      new CustomEvent("venue-identity-changed", { bubbles: true, composed: true }),
    );
  changed();
  changed();
  await expect.poll(() => pending.length).toBe(2);
  pending[1]!(response("Newer SL"));
  await expect.poll(banner).toBe("Newer SL");
  pending[0]!(response("Older SL"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  await app.updateComplete;
  expect(banner()).toBe("Newer SL");
});

it("a failed banner read keeps the name the banner shows", async () => {
  const getMe = vi
    .fn()
    .mockResolvedValueOnce({
      personId: "p1",
      displayName: "Ada",
      email: "ada@example.com",
      roleIds: ["manager"],
      locale: "en-GB",
      venueLocale: "en-GB",
      sessionDefault: "en-GB",
      venueName: "Initial SL",
      permissions: ["venue.view", "venue.configure"],
      modules: ["venue-service"],
    })
    .mockRejectedValue(new Error("network"));
  const { app } = await mount("/venue-settings/view/venue", "en-GB", "light", {
    getMe,
  });
  const banner = () => app.shadowRoot!.querySelector("[data-test=venue-name]")!.textContent!.trim();
  await expect.poll(banner).toBe("Initial SL");
  settings(app).dispatchEvent(
    new CustomEvent("venue-identity-changed", { bubbles: true, composed: true }),
  );
  await expect.poll(() => getMe.mock.calls.length).toBe(2);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await app.updateComplete;
  expect(banner()).toBe("Initial SL");
  expect(app.shadowRoot!.querySelector("dashboard-venue-settings-screen")).not.toBeNull();
});

type DefaultsPanel = HTMLElementTagNameMap["dashboard-venue-defaults-panel"];
function defaultsPanel(app: DashboardApp) {
  return (
    app
      .shadowRoot!.querySelector("dashboard-venue-settings-screen")
      ?.shadowRoot!.querySelector("dashboard-venue-defaults-panel") ?? null
  );
}
async function readyDefaults(app: DashboardApp) {
  await expect
    .poll(() => defaultsPanel(app)?.shadowRoot?.querySelector("[data-test=edit]"))
    .toBeTruthy();
  return defaultsPanel(app)!;
}
async function editDefaults(panel: DefaultsPanel) {
  panel.shadowRoot!.querySelector<HTMLElement>("[data-test=edit]")!.click();
  await expect
    .poll(() => panel.shadowRoot!.querySelector("[name=defaultTakeawayVatRate]"))
    .toBeTruthy();
}
function vatField(panel: DefaultsPanel) {
  return panel.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
    "[name=defaultTakeawayVatRate]",
  )!;
}
function defaultsSave(panel: DefaultsPanel) {
  return panel.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=save]")!;
}
function savedVat(panel: DefaultsPanel) {
  return panel
    .shadowRoot!.querySelector("[data-test=saved-defaultTakeawayVatRate]")
    ?.textContent?.trim();
}
async function pickVat(panel: DefaultsPanel, value: string) {
  vatField(panel).dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await panel.updateComplete;
}
const defaultsModel: VenueDefaults = {
  defaultTakeawayVatRate: "10.00",
  takeawayVat: true,
  vatRates: ["0.00", "4.00", "10.00", "21.00"],
};
function storedDefaults() {
  let stored = defaultsModel;
  return {
    getVenueDefaults: async () => stored,
    put: vi.fn<DashboardApi["putVenueDefaults"]>(async (changes) => {
      stored = { ...stored, ...changes };
      return stored;
    }),
  };
}

it("Venue details hosts the Defaults card, whose Save stays quiet until the draft changes", async () => {
  const { getVenueDefaults, put } = storedDefaults();
  const { app } = await mount("/venue-settings/view/venue", "en-GB", "light", {
    getVenueDefaults,
    getVenuePrivacy: async () => ({ privacyNoticeUrl: null, privacyEmail: null }),
    putVenueDefaults: put,
  });
  const panel = await readyDefaults(app);
  expect(panel.checkVisibility()).toBe(true);
  await editDefaults(panel);
  const save = defaultsSave(panel);
  expect(save.disabled).toBe(true);
  expect(save.variant).toBe("secondary");
  await pickVat(panel, "4.00");
  expect(save.disabled).toBe(false);
  await save.updateComplete;
  await userEvent.click(page.elementLocator(save.shadowRoot!.querySelector("button")!));
  await expect.poll(() => put.mock.calls).toEqual([[{ defaultTakeawayVatRate: "4.00" }]]);
  await expect.poll(() => savedVat(panel)).toBe("4%");
});

it.each([["venue.view"], ["venue.configure"], ["booking.manage"]])(
  "the hosted Defaults card gate matches the server for %j",
  async (permission) => {
    const { app } = await mount("/venue-settings/view/venue", "en-GB", "light", {}, [permission]);
    expect(defaultsPanel(app) !== null).toBe(permission === "venue.view");
  },
);

it("saving the Defaults card preserves a separate venue-details draft", async () => {
  const { getVenueDefaults, put } = storedDefaults();
  const detailsWrite = vi.fn<DashboardApi["patchVenueDetails"]>();
  const { app } = await mount("/venue-settings/view/venue", "en-GB", "light", {
    getVenueDefaults,
    getVenuePrivacy: async () => ({ privacyNoticeUrl: null, privacyEmail: null }),
    putVenueDefaults: put,
    patchVenueDetails: detailsWrite,
  });
  const panel = await readyDefaults(app);
  const details = detailsPanel(app);
  await expect.poll(() => details.shadowRoot?.querySelector("[data-test=edit]")).toBeTruthy();
  details.shadowRoot!.querySelector<HTMLElement>("[data-test=edit]")!.click();
  await expect.poll(() => details.shadowRoot!.querySelector("[name=venueName]")).toBeTruthy();
  const name = details.shadowRoot!.querySelector<WtInput>("[name=venueName]")!;
  await name.updateComplete;
  await userEvent.fill(
    page.elementLocator(name.shadowRoot!.querySelector("input")!),
    "Draft venue",
  );
  await editDefaults(panel);
  await pickVat(panel, "4.00");
  defaultsSave(panel).click();
  await expect.poll(() => put.mock.calls).toEqual([[{ defaultTakeawayVatRate: "4.00" }]]);
  await expect.poll(() => savedVat(panel)).toBe("4%");
  expect(name.value).toBe("Draft venue");
  expect(detailsWrite).not.toHaveBeenCalled();
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-overview]")!.click();
  await choose(app, "keep");
  expect(location.pathname).toBe("/venue-settings/view/venue");
  expect(name.value).toBe("Draft venue");
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-overview]")!.click();
  await choose(app, "discard");
  await expect.poll(() => location.pathname).toBe("/overview");
});

it("the hosted Defaults card protects sidebar navigation through Keep and Discard", async () => {
  const { app } = await mount("/venue-settings/view/venue", "en-GB", "light", {
    getVenueDefaults: async () => defaultsModel,
    getVenuePrivacy: async () => ({ privacyNoticeUrl: null, privacyEmail: null }),
  });
  const panel = await readyDefaults(app);
  await editDefaults(panel);
  await pickVat(panel, "4.00");
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-overview]")!.click();
  await choose(app, "keep");
  expect(panel.checkVisibility()).toBe(true);
  expect(vatField(panel).value).toBe("4.00");
  expect(location.pathname).toBe("/venue-settings/view/venue");
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-overview]")!.click();
  await choose(app, "discard");
  await expect.poll(() => location.pathname).toBe("/overview");
  expect(panel.isConnected).toBe(false);
  const unload = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(false);
});

it("leaving Venue settings with a changed Privacy draft asks, and Discard leaves without a write", async () => {
  const put = vi.fn<DashboardApi["putVenuePrivacy"]>();
  const { app } = await mount("/venue-settings/view/venue", "en-GB", "light", {
    getVenueDefaults: async () => defaultsModel,
    getVenuePrivacy: async () => ({ privacyNoticeUrl: null, privacyEmail: "privacy@example.com" }),
    putVenuePrivacy: put,
  });
  const privacy = () => settings(app).shadowRoot!.querySelector("dashboard-venue-privacy-panel");
  await expect.poll(() => privacy()?.shadowRoot?.querySelector("[data-test=edit]")).toBeTruthy();
  const panel = privacy()!;
  panel.shadowRoot!.querySelector<HTMLElement>("[data-test=edit]")!.click();
  await expect.poll(() => panel.shadowRoot!.querySelector("[name=privacyEmail]")).toBeTruthy();
  const email = panel.shadowRoot!.querySelector<WtInput>("[name=privacyEmail]")!;
  await email.updateComplete;
  await userEvent.fill(
    page.elementLocator(email.shadowRoot!.querySelector("input")!),
    "typed@example.com",
  );
  app.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-overview]")!.click();
  await choose(app, "discard");
  await expect.poll(() => location.pathname).toBe("/overview");
  expect(put).not.toHaveBeenCalled();
  const unload = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(false);
});

it.each(["main language", "fixed receipt correction"] as const)(
  "keeps a Languages draft for %s through Keep and discards it without a write",
  async (change) => {
    const put = vi.fn<DashboardApi["putVenueLanguages"]>();
    const { app } = await mount("/venue-settings/view/languages", "en-GB", "light", {
      putVenueLanguages: put,
      ...(change === "fixed receipt correction" && {
        getVenueLanguages: async () => ({
          content: { defaultLanguage: "es", languages: ["es", "en"] },
          contentSaved: true,
          contentRules: { required: ["es"], official: ["es"] },
          requiredNote: null,
          kitchenLanguage: "es",
          kitchenLanguages: ["en", "es"],
          receiptLanguage: {
            language: "es-ES",
            choices: ["es-ES", "ca-ES"],
            fixed: { locale: "ca-ES", reason: {} },
            copies: [],
          },
        }),
      }),
    });
    const panel = settings(app).shadowRoot!.querySelector("dashboard-venue-languages-panel")!;
    const editLanguage = () => panel.shadowRoot!.querySelector<HTMLElement>("[data-test=edit]");
    await expect.poll(editLanguage).toBeTruthy();
    const initialMain = panel.shadowRoot!.querySelector("[data-test=main-language]")!.textContent;
    await userEvent.click(page.elementLocator(editLanguage()!));
    const field =
      panel.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
        "[name=defaultLanguage]",
      )!;
    if (change === "main language")
      field.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "en" } }));
    await panel.updateComplete;

    const proceed = vi.fn();
    const leave = () =>
      leaveCoordinatorFor(panel)!.request({ scopes: "all", reason: "navigation", proceed });
    let request = leave();
    await choose(app, "keep");
    expect(await request).toBe("kept");
    if (change === "main language") expect(field.value).toBe("en");
    else
      expect(
        panel.shadowRoot!.querySelector("[data-test=receipt-correction]")?.textContent,
      ).toContain("Undo");
    expect(proceed).not.toHaveBeenCalled();
    request = leave();
    await choose(app, "discard");
    expect(await request).toBe("proceeded");
    expect(proceed).toHaveBeenCalledOnce();
    await expect.poll(() => panel.shadowRoot!.querySelector("wt-modal")).toBeNull();
    await expect
      .poll(() => panel.shadowRoot!.querySelector("[data-test=main-language]")?.textContent)
      .toBe(initialMain);
    expect(put).not.toHaveBeenCalled();
  },
);

it.each([false, true])(
  "places and spaces the Venue cards and keeps Languages on its own tab with edit and menu access %s",
  async (allowed) => {
    const gapsRead = vi.fn(async () => [{ language: "en", count: 3 }]);
    const { app } = await mount(
      "/venue-settings/view/venue",
      "en-GB",
      "light",
      {
        getVenueDefaults: async () => defaultsModel,
        getVenuePrivacy: async () => ({ privacyNoticeUrl: null, privacyEmail: null }),
        getContentTranslationGaps: gapsRead,
      },
      allowed ? ["venue.view", "venue.configure", "menu.manage"] : ["venue.view"],
    );
    await expect
      .poll(() => defaultsPanel(app)?.shadowRoot?.querySelector(".settings-card"))
      .toBeTruthy();
    const panel = defaultsPanel(app)!;
    const details = detailsPanel(app);
    const languagesTab = settings(app).shadowRoot!.querySelector('[slot="languages"]')!;
    const languages = languagesTab.querySelector("dashboard-venue-languages-panel")!;
    expect([...languagesTab.children]).toEqual([languages]);
    expect(languages.checkVisibility()).toBe(false);
    await expect
      .poll(() => languages.shadowRoot?.querySelector("[data-test=main-language]"))
      .toBeTruthy();
    expect(Boolean(languages.shadowRoot!.querySelector("[data-test=edit]"))).toBe(allowed);
    expect(Boolean(languages.shadowRoot!.querySelector("[data-test=translations]"))).toBe(allowed);
    if (!allowed) expect(gapsRead).not.toHaveBeenCalled();
    const day = details.shadowRoot!.querySelector("dashboard-business-day-start-editor")!;
    await expect.poll(() => day.shadowRoot?.querySelector(".settings-card")).toBeTruthy();
    const privacy = settings(app).shadowRoot!.querySelector("dashboard-venue-privacy-panel")!;
    await expect.poll(() => privacy.shadowRoot?.querySelector(".settings-card")).toBeTruthy();
    const cards = [
      ...details.shadowRoot!.querySelectorAll(".settings-card"),
      day.shadowRoot!.querySelector(".settings-card")!,
      panel.shadowRoot!.querySelector(".settings-card")!,
      privacy.shadowRoot!.querySelector(".settings-card")!,
    ];
    expect(cards.map((card) => card.querySelector("header h2")?.textContent?.trim())).toEqual([
      t("venue_settings.card.venue"),
      t("venue_settings.card.business_day"),
      t("venue_settings.card.defaults"),
      t("venue_settings.card.privacy"),
    ]);
    const bounds = cards.map((card) => card.getBoundingClientRect());
    const gaps = bounds.slice(1).map((card, i) => Math.round(card.top - bounds[i]!.bottom));
    expect(gaps[0]).toBeGreaterThan(0);
    expect(gaps).toEqual([gaps[0], gaps[0], gaps[0]]);
  },
);

for (const locale of ["en-GB", "es-ES"]) {
  for (const theme of ["light", "dark"] as const) {
    for (const width of [390, 1280]) {
      it(`hosted Defaults card layout ${locale}/${theme}/${width}`, async () => {
        registerIcons(DASHBOARD_ICONS);
        await page.viewport(width, 900);
        expect(window.innerWidth).toBe(width);
        const { app } = await mount("/venue-settings/view/venue", locale, theme, {
          getVenueDefaults: async () => defaultsModel,
          getVenuePrivacy: async () => ({ privacyNoticeUrl: null, privacyEmail: null }),
        });
        const panel = await readyDefaults(app);
        const screen = settings(app);
        const details = detailsPanel(app);
        expect(panel.getBoundingClientRect().top).toBeGreaterThan(
          details.getBoundingClientRect().bottom,
        );
        panel.scrollIntoView({ block: "center" });
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        await commands.parkPointer();
        await expectNoA11yViolations(screen);
        expect(screen.scrollWidth).toBeLessThanOrEqual(screen.clientWidth);
        expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
        await page.screenshot({
          element: panel,
          path: `__screenshots__/look/a755-defaults-${locale}-${theme}-${width}-saved.png`,
        });
        await editDefaults(panel);
        await pickVat(panel, "4.00");
        await expectNoA11yViolations(screen);
        expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
        await page.screenshot({
          element: panel,
          path: `__screenshots__/look/a755-defaults-${locale}-${theme}-${width}-draft.png`,
        });
      });
    }
  }
}

it("a registered-address change refused after Back and Discard closed its dialog says so in its own words", async () => {
  let refuse!: () => void;
  const { app } = await mount(undefined, "en-GB", "light", {
    changeTaxpayerDomicile: () =>
      new Promise((_, reject) => {
        refuse = () =>
          reject(Object.assign(new Error("changed"), { code: "venue.detail_changed" }));
      }),
  } as Partial<DashboardApi>);
  await select(app, "business");
  await expect.poll(() => selected(app)).toBe("business");
  const panel = detailsPanel(app, "business");
  await expect
    .poll(() => panel.shadowRoot?.querySelector("[data-test=change-taxpayer-domicile]"))
    .toBeTruthy();
  panel.shadowRoot!.querySelector<HTMLElement>("[data-test=change-taxpayer-domicile]")!.click();
  const host = panel.shadowRoot!.querySelector("dashboard-registered-address-dialog")!;
  await host.updateComplete;
  const dialog = host.shadowRoot!.querySelector("wt-dialog")!;
  const input = dialog.querySelector<WtInput>("wt-address-lookup[name=registeredStreet]")!;
  await input.updateComplete;
  await userEvent.fill(
    page.elementLocator(input.shadowRoot!.querySelector("input")!),
    "Carrer de Mallorca 1",
  );
  dialog.querySelector<HTMLElement>("wt-button[data-test=save-taxpayer-domicile]")!.click();
  await expect.poll(() => refuse).toBeTypeOf("function");
  history.back();
  await choose(app, "discard");
  await expect.poll(() => selected(app)).toBe("languages");
  refuse();
  await expect
    .poll(() =>
      app
        .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>('[data-test="save-refusal"]')
        ?.shadowRoot?.querySelector("p")
        ?.textContent?.trim(),
    )
    .toBe("The registered-address change was not confirmed.");
});

it("uses the newly saved Venue address in Business while the live stream is down", async () => {
  let model = venueDetailsFixture();
  const changeTaxpayerDomicile = vi.fn<DashboardApi["changeTaxpayerDomicile"]>(
    async ({ taxpayerDomicile }) => ({ model: { ...model, taxpayerDomicile } }),
  );
  const { app } = await mount("/venue-settings/view/venue", "en-GB", "light", {
    getVenueDetails: async () => model,
    patchVenueDetails: async ({ changes }) => {
      model = venueDetailsFixture(changes);
      return { changed: true, model };
    },
    changeTaxpayerDomicile,
  });
  const { panel } = await draftVenueDetails(app);
  panel.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
  await expect.poll(() => inViewMode(panel)).toBe(true);
  expect(savedStreet(panel)).toBe("Different street");
  await select(app, "business");
  const business = detailsPanel(app, "business");
  business.shadowRoot!.querySelector<HTMLElement>("[data-test=change-taxpayer-domicile]")!.click();
  const host = business.shadowRoot!.querySelector("dashboard-registered-address-dialog")!;
  await host.updateComplete;
  const dialog = host.shadowRoot!.querySelector("wt-dialog")!;
  const same = dialog.querySelector("wt-switch")!;
  await same.updateComplete;
  await userEvent.click(page.elementLocator(same.shadowRoot!.querySelector("[role=switch]")!));
  await host.updateComplete;
  dialog.querySelector<HTMLElement>("[data-test=save-taxpayer-domicile]")!.click();
  await expect
    .poll(() => changeTaxpayerDomicile.mock.calls[0]?.[0].taxpayerDomicile)
    .toBe("Different street, 28001 Madrid");
});

it("shows an accepted Venue address while its follow-up read is still waiting", async () => {
  let saved = false;
  const { app } = await mount("/venue-settings/view/venue", "en-GB", "light", {
    getVenueDetails: async () => {
      if (!saved) return venueDetailsFixture();
      return new Promise<never>(() => {});
    },
    patchVenueDetails: async ({ changes }) => {
      saved = true;
      return { changed: true, model: venueDetailsFixture(changes) };
    },
  });
  const { panel } = await draftVenueDetails(app);
  panel.shadowRoot!.querySelector<HTMLElement>("[data-test=save]")!.click();
  await expect.poll(() => inViewMode(panel)).toBe(true);
  expect(savedStreet(panel)).toBe("Different street");
});

it("uses one Venue connection retry for the four failed settings reads", async () => {
  const timeout = { code: "connection.timed_out" };
  const api = {
    liveData: new LiveData(),
    getVenueDetails: vi
      .fn()
      .mockRejectedValueOnce(timeout)
      .mockResolvedValue(venueDetailsFixture()),
    getVenueDefaults: vi
      .fn()
      .mockRejectedValueOnce(timeout)
      .mockResolvedValue({
        takeawayVat: true,
        defaultTakeawayVatRate: "10.00",
        vatRates: ["10.00"],
      }),
    tipSharing: async () => null,
    getPaymentSettings: vi
      .fn()
      .mockRejectedValueOnce(timeout)
      .mockResolvedValue({
        tipsEnabled: true,
        tipRates: ["5", "10", "15"],
        revision: 1,
      }),
    getVenuePrivacy: vi.fn().mockRejectedValueOnce(timeout).mockResolvedValue({
      privacyNoticeUrl: null,
      privacyEmail: "privacy@example.com",
    }),
  } satisfies Partial<DashboardApi>;
  const { app } = await mount("/venue-settings/view/venue", "en-GB", "light", api, [
    "venue.view",
    "hardware.manage",
  ]);
  const venueSettings = app.shadowRoot!.querySelector("dashboard-venue-settings-screen")!;
  const connection = () =>
    page
      .getByText("Can't reach the box.", { exact: true })
      .elements()
      .filter((element) => element.checkVisibility());
  const retry = page.getByRole("button", { name: "Try again", exact: true });
  await expect.poll(connection).toHaveLength(1);
  expect(retry.elements()).toHaveLength(1);
  await retry.click();
  await expect.element(page.getByText("privacy@example.com")).toBeVisible();
  const venuePanels = venueSettings.shadowRoot!.querySelector('[slot="venue"]')!;
  await expect
    .poll(() =>
      Array.from(venuePanels.children).filter((panel) =>
        panel.shadowRoot?.querySelector(".settings-card"),
      ),
    )
    .toHaveLength(4);
  expect(connection()).toHaveLength(0);
});
