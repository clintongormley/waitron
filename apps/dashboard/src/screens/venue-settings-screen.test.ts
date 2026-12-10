import { LiveData } from "@waitron/dashboard-kit";
import type { DashboardApi } from "../api/client.js";
import { venueDetailsFixture } from "../testing/venue-details-fixture.js";
import { CORE_SETTINGS_PANELS } from "./venue-settings-panels.js";
import { es } from "../i18n/strings.js";
import { html } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { WtTabs } from "@waitron/ui";
import { cleanupWidgets, closeReportsDelivered, mountWidget } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { VENUE_SETTINGS_TABS, isVenueSettingsTab } from "./venue-settings-screen.js";
import type { VenueSettingsPanel, VenueSettingsScreen } from "./venue-settings-screen.js";

const initialUrl = location.href;
afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
  history.replaceState(null, "", initialUrl);
  setLocale("es-ES");
});

function panel(key: string, tab: VenueSettingsPanel["tab"]): VenueSettingsPanel {
  return { key, tab, render: () => html`<p data-test=${`panel-${key}`}>${key}</p>` };
}

function navigate(path: string): void {
  const url = new URL(location.href);
  url.pathname = path;
  url.searchParams.set("source", "saved link");
  history.replaceState(null, "", url);
}

async function mount(panels: VenueSettingsPanel[]): Promise<VenueSettingsScreen> {
  const { el } = await mountWidget<VenueSettingsScreen>("dashboard-venue-settings-screen", {
    panels,
  });
  await el.updateComplete;
  const strip = tabs(el);
  if (strip) await strip.updateComplete;
  return el;
}

const tabs = (el: VenueSettingsScreen) => el.shadowRoot!.querySelector<WtTabs>("wt-tabs");
const tabKeys = (el: VenueSettingsScreen) =>
  [...tabs(el)!.shadowRoot!.querySelectorAll('[role="tab"]')].map((tab) =>
    tab.getAttribute("data-key"),
  );
const selected = (el: VenueSettingsScreen) =>
  tabs(el)!
    .shadowRoot!.querySelector('[role="tab"][aria-selected="true"]')
    ?.getAttribute("data-key");

async function select(el: VenueSettingsScreen, key: string): Promise<void> {
  tabs(el)!
    .shadowRoot!.querySelector<HTMLButtonElement>(`[role="tab"][data-key="${key}"]`)!
    .click();
  await el.updateComplete;
  await tabs(el)!.updateComplete;
}

it("moves an open dialog between its panel parents without closing it or losing modality", async () => {
  const dialog = document.createElement("wt-dialog");
  dialog.innerHTML = '<input aria-label="Kept field" />';
  const retained = {
    key: "retained",
    tab: "business",
    render: () => html`${dialog}`,
  } as VenueSettingsPanel;
  const el = await mount([retained, panel("k", "venue")]);
  await dialog.updateComplete;
  dialog.open = true;
  await dialog.updateComplete;
  const closes = vi.fn();
  dialog.addEventListener("wt-close", closes);
  el.panels = [{ ...retained, tab: "venue" }, panel("r", "business")];
  await el.updateComplete;
  await dialog.updateComplete;
  expect(el.shadowRoot!.querySelector('[data-test="venue-settings-venue"]')!.contains(dialog)).toBe(
    true,
  );
  expect(dialog.shadowRoot!.querySelector("dialog")!.matches(":modal")).toBe(true);
  await closeReportsDelivered();
  expect(closes).not.toHaveBeenCalled();
});

it("moving an editor between its panel parents leaves the question over it answerable", async () => {
  const editor = document.createElement("wt-dialog");
  editor.innerHTML = '<input aria-label="Editor field" />';
  const retained = {
    key: "retained",
    tab: "business",
    render: () => html`${editor}`,
  } as VenueSettingsPanel;
  const el = await mount([retained, panel("k", "venue")]);
  await editor.updateComplete;
  editor.open = true;
  await editor.updateComplete;
  const question = document.createElement("wt-modal");
  question.innerHTML = '<button data-choice="keep">Keep</button>';
  el.parentNode!.appendChild(question);
  await question.updateComplete;
  question.open = true;
  await question.updateComplete;
  let answer!: (allow: boolean) => void;
  editor.beforeClose = () => new Promise<boolean>((resolve) => (answer = resolve));
  const pending = editor.requestClose("cancel");
  const keep = question.querySelector("button")!;
  keep.focus();
  el.panels = [{ ...retained, tab: "venue" }, panel("r", "business")];
  await el.updateComplete;
  await editor.updateComplete;
  expect(keep.matches(":focus"), "the question keeps its focused button").toBe(true);
  expect(editor.shadowRoot!.querySelector("dialog")!.matches(":modal")).toBe(true);
  const field = editor.querySelector("input")!;
  field.focus();
  expect(field.matches(":focus"), "the editor under the question is inert").toBe(false);
  expect(question.open).toBe(true);
  answer(false);
  expect(await pending).toBe(false);
  question.remove();
});

describe("the Venue settings page", () => {
  it("has no Tables tab and no Adjustment reasons tab: Cancellations and discounts is a page of its own", () => {
    expect(isVenueSettingsTab("tables")).toBe(false);
    expect(VENUE_SETTINGS_TABS).toEqual(["business", "venue", "languages"]);
  });

  it("owns the one h1 and shows only the tabs that have a panel, in core's order", async () => {
    setLocale("en-GB");
    navigate("/venue-settings/view/venue");
    const el = await mount([panel("k", "venue"), panel("l", "languages"), panel("r", "business")]);
    const h1s = el.shadowRoot!.querySelectorAll("h1");
    expect(h1s).toHaveLength(1);
    expect(h1s[0]!.textContent!.trim()).toBe("Venue settings");
    expect(tabKeys(el)).toEqual(["business", "venue", "languages"]);
    expect(tabs(el)!.label).toBe("Venue settings");
  });

  it("restores the tab its address names without writing history", async () => {
    navigate("/venue-settings/view/venue");
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    const el = await mount([panel("r", "business"), panel("k", "venue")]);
    expect(selected(el)).toBe("venue");
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it.each([
    "/venue-settings",
    "/venue-settings/view/nowhere",
    "/venue-settings/view/venue-details",
    "/venue-settings/view/kitchen",
    // The retired Floor tab: an unknown key like any other.
    "/venue-settings/view/floor",
    // The retired Adjustment reasons tab: an unknown key like any other.
    "/venue-settings/view/adjustment-reasons",
  ])("replaces %s with the first visible tab, keeping the query", async (path) => {
    navigate(path);
    const query = location.search;
    const push = vi.spyOn(history, "pushState");
    const replace = vi.spyOn(history, "replaceState");
    const el = await mount([panel("r", "business"), panel("k", "venue")]);
    expect(selected(el)).toBe("business");
    expect(location.pathname).toBe("/venue-settings/view/business");
    expect(location.search).toBe(query);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
  });

  it("restores the first visible tab when the requested Business tab has no panels", async () => {
    navigate("/venue-settings/view/business");
    const el = await mount([panel("language", "languages"), panel("venue", "venue")]);
    expect(tabKeys(el)).toEqual(["venue", "languages"]);
    expect(selected(el)).toBe("venue");
    expect(location.pathname).toBe("/venue-settings/view/venue");
  });

  it("pushes one history entry per new tab and follows Back", async () => {
    navigate("/venue-settings/view/business");
    const el = await mount([panel("r", "business"), panel("k", "venue")]);
    const push = vi.spyOn(history, "pushState");
    await select(el, "venue");
    expect(location.pathname).toBe("/venue-settings/view/venue");
    await select(el, "venue");
    expect(push).toHaveBeenCalledTimes(1);
    const back = new Promise<void>((resolve) =>
      window.addEventListener("popstate", () => resolve(), { once: true }),
    );
    history.back();
    await back;
    await el.updateComplete;
    await tabs(el)!.updateComplete;
    expect(selected(el)).toBe("business");
  });

  it("shows a tab's panels in the order given, and keeps every tab's panels mounted", async () => {
    navigate("/venue-settings/view/business");
    const el = await mount([
      panel("r", "business"),
      panel("first", "venue"),
      panel("second", "venue"),
    ]);
    const venue = el.shadowRoot!.querySelector('[slot="venue"]')!;
    expect(
      [...venue.querySelectorAll<HTMLElement>("[data-test]")].map((p) => p.dataset.test),
    ).toEqual(["panel-first", "panel-second"]);
    expect(el.shadowRoot!.querySelector("[data-test=panel-r]")).not.toBeNull();
    expect(venue.querySelector("[data-test=panel-first]")!.checkVisibility()).toBe(false);
  });

  it("tells the panels of the tab it left, and only after a switch goes through", async () => {
    navigate("/venue-settings/view/business");
    const heard: string[] = [];
    const record = (event: Event) => {
      expect(event.bubbles).toBe(false);
      heard.push(`${(event.target as HTMLElement).dataset.test}`);
    };
    const el = await mount([panel("r", "business"), panel("r2", "business"), panel("k", "venue")]);
    const listen = () => {
      for (const node of el.shadowRoot!.querySelectorAll("[data-test^=panel-]"))
        node.addEventListener("venue-settings-hidden", record);
    };
    listen();
    expect(heard).toEqual([]);
    await select(el, "business");
    expect(heard).toEqual([]);
    el.panels = [...el.panels];
    await el.updateComplete;
    listen();
    expect(heard).toEqual([]);
    await select(el, "venue");
    expect(heard).toEqual(["panel-r", "panel-r2"]);
    heard.length = 0;
    const back = new Promise<void>((resolve) =>
      window.addEventListener("popstate", () => resolve(), { once: true }),
    );
    history.back();
    await back;
    await el.updateComplete;
    expect(selected(el)).toBe("business");
    expect(heard).toEqual(["panel-k"]);
  });

  it("draws only its heading when no panel is visible", async () => {
    navigate("/venue-settings");
    const el = await mount([]);
    expect(el.shadowRoot!.querySelectorAll("h1")).toHaveLength(1);
    expect(tabs(el)).toBeNull();
  });

  it("ignores a tab change sent from a strip inside a panel", async () => {
    navigate("/venue-settings/view/business");
    const el = await mount([panel("r", "business"), panel("k", "venue")]);
    const inner = el.shadowRoot!.querySelector("[data-test=panel-r]")!;
    inner.dispatchEvent(
      new CustomEvent("wt-tab-change", {
        detail: { value: "venue" },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    expect(location.pathname).toBe("/venue-settings/view/business");
  });

  it("names its tabs in Spanish", async () => {
    setLocale("es-ES");
    navigate("/venue-settings");
    const el = await mount([panel("r", "business"), panel("k", "venue"), panel("l", "languages")]);
    expect(el.shadowRoot!.querySelector("h1")!.textContent!.trim()).toBe("Ajustes del local");
    const strip = [...tabs(el)!.shadowRoot!.querySelectorAll('[role="tab"]')];
    expect(strip).toHaveLength(3);
    await expect
      .element(page.elementLocator(strip[0]!))
      .toHaveAccessibleName(es["venue_settings.card.business"]);
    await expect
      .element(page.elementLocator(strip[1]!))
      .toHaveAccessibleName(es["venue_settings.card.venue"]);
    await expect
      .element(page.elementLocator(strip[2]!))
      .toHaveAccessibleName(es["venue_languages.title"]);
  });
});

it.each([
  ["en-GB", "Business"],
  ["es-ES", es["venue_settings.card.business"]],
  ["ca-ES", "Negoci"],
  ["ca-ES-valencia", "Negoci"],
])("opens Business first in %s while preserving explicit Venue links", async (locale, label) => {
  setLocale(locale);
  navigate("/venue-settings");
  const el = await mount([panel("r", "venue"), panel("v", "business")]);
  expect(tabKeys(el)).toEqual(["business", "venue"]);
  expect(selected(el)).toBe("business");
  expect(location.pathname).toBe("/venue-settings/view/business");
  await expect
    .element(page.elementLocator(tabs(el)!.shadowRoot!.querySelector('[data-key="business"]')!))
    .toHaveAccessibleName(label);
  await select(el, "venue");
  expect(location.pathname).toBe("/venue-settings/view/venue");
  expect(selected(el)).toBe("venue");
});

it("uses one Venue connection retry for the four failed settings reads", async () => {
  setLocale("en-GB");
  navigate("/venue-settings/view/venue");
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
    getPaymentSettings: vi.fn().mockRejectedValueOnce(timeout).mockResolvedValue({
      tipsEnabled: true,
      testProviders: false,
      testProvidersAvailable: false,
      revision: 1,
    }),
    getVenuePrivacy: vi.fn().mockRejectedValueOnce(timeout).mockResolvedValue({
      privacyNoticeUrl: null,
      privacyEmail: "privacy@example.com",
    }),
  } satisfies Partial<DashboardApi>;
  const el = await mount(
    CORE_SETTINGS_PANELS.map((panel) => ({
      ...panel,
      render: (report) =>
        panel.render(api as unknown as DashboardApi, true, () => () => {}, false, report),
    })),
  );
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
  const venuePanels = el.shadowRoot!.querySelector('[slot="venue"]')!;
  await expect
    .poll(() =>
      Array.from(venuePanels.children).filter((panel) =>
        panel.shadowRoot?.querySelector(".settings-card"),
      ),
    )
    .toHaveLength(4);
  expect(connection()).toHaveLength(0);
});
