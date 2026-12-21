import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seated } from "../../test/party-app-fixture.js";
import { cleanupWidgets, pageAt, resetPage, resizeTestWindow } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import type { PrintProblem } from "../api/kitchen-api.js";
import { mount, resized } from "./till-table-order-screen.test-helpers.js";
import { openPartyMenu } from "./till-table-order-screen.bill-switcher.test-helpers.js";

beforeEach(() => setLocale("en"));
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
});

const shown = (el: TillTableOrderScreen, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector);

describe("till-table-order-screen while loading", () => {
  it.each([
    [390, 844],
    [700, 390],
  ] as const)("reserves no space for a second Menu on a %i × %i phone", async (width, height) => {
    await pageAt(width, height);
    try {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const { el, host } = await mount({ loading: true });
      host.id = "app";
      await vi.advanceTimersByTimeAsync(300);
      const foot = shown(el, "footer")!.getBoundingClientRect();
      expect(shown(el, "footer wt-button")).toBeNull();
      expect(foot.height).toBe(0);
      expect(foot.bottom).toBeCloseTo(el.getBoundingClientRect().bottom, 0);
    } finally {
      vi.useRealTimers();
      await resetPage();
    }
  });

  it("while loading it draws quiet rows after a short wait", async () => {
    const problems: PrintProblem[] = [
      {
        workingOrderId: "wo-4",
        stationId: "st-1",
        stationName: "Cocina",
        printerIds: ["p-kitchen"],
        lineIds: [],
        since: "2026-09-27T10:00:00Z",
      },
    ];
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { el, host } = await mount({ loading: true, printProblems: problems });
    host.style.width = "390px";
    expect(shown(el, "[data-loading]")?.textContent?.trim()).toBe("");
    expect(shown(el, "wt-placeholder")).toBeNull();
    await vi.advanceTimersByTimeAsync(300);
    const root = el.shadowRoot!;
    const widths = [...root.querySelectorAll(".loading-order-row wt-placeholder:nth-child(2)")].map(
      (bar) => bar.getBoundingClientRect().width,
    );
    expect(widths).toEqual([170, 120, 200, 140]);
    const row = root.querySelector(".loading-order-row")!;
    const quantity = row.querySelector("wt-placeholder")!;
    expect(quantity.getBoundingClientRect().left - row.getBoundingClientRect().left).toBe(16);
    expect(shown(el, "footer wt-button")).toBeNull();
    expect(shown(el, "section.screen")?.getAttribute("aria-busy")).toBe("true");
    expect(shown(el, "wt-top-bar[data-order-top-bar]")).not.toBeNull();
    expect(shown(el, "[data-draft-pane]")).toBeNull();
    expect(shown(el, "[data-party-menu]")).toBeNull();
    expect(shown(el, "[data-table-menu]")).toBeNull();
    expect(shown(el, "till-order-kitchen-note")).toBeNull();
    expect(shown(el, "wt-toast[open]")).toBeNull();
    expect(shown(el, "[data-print-problem]")).toBeNull();
  });

  it("keeps the order notice when the menu answers but the order is still loading", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { el } = await mount({ loading: true, menuFirstRead: "waiting" });
    await vi.advanceTimersByTimeAsync(6_000);
    el.menuFirstRead = undefined;
    await el.updateComplete;
    expect(shown(el, "[data-first-read-status]")?.textContent?.trim()).toBe(
      "Still waiting for the box…",
    );
  });

  it.each(["same table", "another table"] as const)(
    "waits for the order after a menu retry and respects navigation to %s",
    async (destination) => {
      const { el, host } = await mount({
        loading: true,
        menuFirstRead: "unreachable",
        retryMenuRead: () => {
          el.menuFirstRead = "quiet";
        },
      });
      await resizeTestWindow(1280);
      host.style.width = "1280px";
      await resized(el);
      expect(el.wide).toBe(true);
      const menu = shown(el, "till-menu-browser")!;
      const retry = () => menu.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!;
      retry().focus();
      expect(menu.shadowRoot!.activeElement).toBe(retry());
      retry().click();
      await el.updateComplete;
      el.menuFirstRead = "unreachable";
      await el.updateComplete;
      await vi.waitFor(() => expect(menu.shadowRoot!.activeElement).toBe(retry()));
      retry().click();
      el.menuFirstRead = undefined;
      await el.updateComplete;
      if (destination === "another table") {
        el.serviceVisit++;
        await resized(el);
        expect(el.shadowRoot!.activeElement?.localName).toBeUndefined();
      }
      el.loading = false;
      await el.updateComplete;
      const bar = shown(el, "wt-top-bar")!;
      if (destination === "same table")
        await vi.waitFor(() => expect(bar.shadowRoot!.activeElement?.localName).toBe("h2"));
      else {
        await resized(el);
        expect(el.shadowRoot!.activeElement).toBeNull();
      }
    },
  );

  it("a table menu step left open is not shown while loading", async () => {
    const { el } = await mount();
    await openPartyMenu(el);
    shown(el, '[data-party-menu] [data-action="move"]')!.click();
    await el.updateComplete;
    expect(shown(el, "[data-action-panel]")).not.toBeNull();
    el.loading = true;
    await el.updateComplete;
    expect(shown(el, "[data-action-panel]")).toBeNull();
    expect(shown(el, "[data-loading]")).not.toBeNull();
  });

  it("follows the window width after loading ends", async () => {
    const { el, host } = await mount({ loading: true });
    await resizeTestWindow(1280);
    host.style.width = "1280px";
    await resized(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    el.serviceVisit++;
    await el.updateComplete;
    await vi.advanceTimersByTimeAsync(300);
    const menu = shown(el, ".first-menu-read")?.getBoundingClientRect();
    const order = shown(el, ".loading-order-row")?.getBoundingClientRect();
    expect(menu?.width ?? 0).toBeGreaterThan(0);
    expect(menu!.right).toBeLessThanOrEqual(order!.left);
    vi.useRealTimers();
    el.loading = false;
    await resized(el);
    const sideBySide = () => shown(el, "[data-draft-pane]")?.checkVisibility() ?? false;
    expect(sideBySide()).toBe(true);
    host.style.width = "400px";
    await resizeTestWindow(400);
    await resized(el);
    expect(sideBySide()).toBe(false);
    await resizeTestWindow(1280);
    host.style.width = "1280px";
    await resized(el);
    expect(sideBySide()).toBe(true);
  });

  it.each([
    [true, 1, "1 guest"],
    [false, 2, "2 guests"],
  ] as const)(
    "while loading (embedded %s), keeps the table and guests without Back",
    async (embedded, guestCount, subtitle) => {
      const { el } = await mount({
        loading: true,
        embedded,
        openingTable: seated({}, { guestCount }),
      });
      const bar = el.shadowRoot!.querySelector("wt-top-bar");
      expect(bar?.shadowRoot?.querySelector(".title")?.textContent).toBe("4");
      expect(bar?.shadowRoot?.querySelector('[part="subtitle"]')?.textContent).toBe(subtitle);
      expect(shown(el, "[data-party-menu]")).toBeNull();
      expect(bar!.shadowRoot!.querySelector("wt-button")).toBeNull();
    },
  );

  it("the order replaces the loading line once loading ends", async () => {
    const { el } = await mount({ loading: true });
    el.loading = false;
    await el.updateComplete;
    expect(shown(el, "[data-loading]")).toBeNull();
    expect(shown(el, "section.screen")?.hasAttribute("aria-busy")).toBe(false);
    expect(shown(el, "[data-draft-pane]")).not.toBeNull();
    expect(shown(el, "[data-party-menu]")).not.toBeNull();
    expect(
      el.shadowRoot!.querySelector('[data-party-menu] [data-action="kitchen-note"]'),
    ).not.toBeNull();
  });
});
