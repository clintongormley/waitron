import { appRefusal } from "../test/order-refusal.js";
import { allZones, navigate } from "../test/floor-navigation.js";
import { deferred } from "../test/clock-app.js";
import { fakeSessionActivity, lock } from "../test/till-app-fixture.js";
import { slidIn } from "@waitron/ui/src/test-helpers.js";
import { navigationGuardFor } from "@waitron/ui";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  mountWidget,
  pageAt,
  resetPage,
  showCounterMenu,
  startCounterBasket,
} from "./widgets/test-helpers.js";
import * as payApp from "../test/bill-pay-app.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import {
  drawn,
  openDialogs,
  openPopovers,
  pressBack,
  pressForward,
  pushedPaths,
  settledAt,
  trackHistory,
  whileStepRemoval,
} from "../test/window-back.js";
import {
  emit,
  floor,
  flush,
  menu,
  mountApp,
  resetAllergyFixture,
  shell,
  signIn,
  table,
  table4,
  table7,
  tableOrder,
  till,
} from "../test/allergy-app-fixture.js";
import type { TillApp } from "./till-app.js";

const locale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetAllergyFixture();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

const guard = () => navigationGuardFor(window)!;
const counter = (el: TillApp) => el.shadowRoot!.querySelector("till-counter-screen");

interface HistoryEntry {
  index: number;
  pathname: string;
}

async function settled(): Promise<HistoryEntry> {
  await expect.poll(() => guard().hasPendingNavigation).toBe(false);
  await new Promise((resolve) => setTimeout(resolve, 20));
  return { index: guard().position.index, pathname: location.pathname };
}

async function show(el: TillApp, screen: "floor" | "counter"): Promise<void> {
  if (screen === "floor") emit(shell(el), "screen-select", { screen });
  else emit(shell(el), "counter-zone-selected", { zoneId: "zone-counter", counterFloor: true });
  await expect.poll(() => (screen === "floor" ? floor(el) : counter(el))).not.toBeNull();
  await flush(el, 6);
}

/** A phone, or a till at `width`, showing `tab` after the other one, so Back from it has somewhere
 * to go: `before` is that other one's entry. */
async function onPhone(
  tab: "floor" | "counter",
  width = 390,
  height = 844,
  overrides: Record<string, unknown> = {},
  extra: string[] = [],
  activity?: TillApp["sessionActivity"],
  simplifiedInvoiceLimit?: string,
): Promise<{ el: TillApp; before: HistoryEntry }> {
  await pageAt(width, height);
  onTestFinished(resetPage);
  const { el } = await mountApp(
    {
      ...overrides,
      getTill: vi.fn().mockResolvedValue({
        ...till("pos"),
        ...(simplifiedInvoiceLimit && { simplifiedInvoiceLimit, fullInvoices: true }),
        capabilities: ["print-receipt", "take-orders", ...extra],
      }),
      getTablesState: vi.fn().mockResolvedValue([table4, table7, table("t9", "9", null)]),
      listZoneOffers: vi.fn(async (zoneId: string) => ({
        ...menu("v1"),
        context: { ...menu("v1").context, zoneId },
      })),
    },
    activity,
    "light",
    width < 600,
  );
  await flush(el);
  await signIn(el);
  await expect.poll(() => floor(el) ?? counter(el)).not.toBeNull();
  await show(el, tab === "floor" ? "counter" : "floor");
  const before = await settled();
  await show(el, tab);
  return { el, before };
}

async function openReport(el: TillApp): Promise<void> {
  emit(shell(el), "open-problem-report", { opener: shell(el) });
  await expect.poll(() => openDialogs()).toHaveLength(1);
  await flush(el, 6);
}

it("Escape closes a report over Find a bill and Forward leaves it closed", async () => {
  const { el } = await onPhone("floor");
  emit(shell(el), "find-bill");
  await expect.poll(() => location.pathname).toMatch(/\/view\/find-bill$/);
  const parent = await settled();
  const { push } = trackHistory();
  await openReport(el);
  await settledAt(parent.index + 1, parent.pathname + "/window/1");
  expect(pushedPaths(push)).toEqual([parent.pathname + "/window/1"]);
  await userEvent.keyboard("{Escape}");
  await settledAt(parent.index, parent.pathname);
  await pressForward(el);
  await settledAt(parent.index + 1, parent.pathname);
  expect(openDialogs()).toEqual([]);
  expect(el.shadowRoot!.querySelector("till-find-bill-screen")).toBeTruthy();
});

it.each(["find-bill", "station", "expo", "schedule"])(
  "Back closes a report over %s before leaving the destination",
  async (view) => {
    const kind = view === "station" ? "station" : view === "expo" ? "pass" : null;
    const { el } = await onPhone(
      "floor",
      390,
      844,
      kind
        ? {
            getDeviceIdentity: vi.fn().mockResolvedValue({
              deviceId: "till-dev",
              name: "Till",
              formFactor: "pos",
              kitchenScreens: [
                { kind, available: true, stations: [], zones: null, showNonPassStations: true },
              ],
            }),
          }
        : {},
      ["show-station", "show-expo", "show-schedule"],
    );
    const before = await settled();
    emit(shell(el), view === "find-bill" ? view : "show-" + view);
    const parent = before.pathname + "/view/" + view;
    await settledAt(before.index + 1, parent);
    await openReport(el);
    await settledAt(before.index + 2, parent + "/window/1");
    await pressBack(el);
    await settledAt(before.index + 1, parent);
    expect(openDialogs()).toEqual([]);
    await pressBack(el);
    await settledAt(before.index, before.pathname);
  },
);

describe.each(["floor", "counter"] as const)(
  "till-app: Back on a phone's %s with a window open",
  (tab) => {
    it("closes the window and stays on the screen at its own address; the next Back does what it did before", async () => {
      const { el, before } = await onPhone(tab);
      const shown = await settled();
      const { push } = trackHistory();
      await openReport(el);
      await expect.poll(() => location.pathname).toBe(`${shown.pathname}/window/1`);
      expect(pushedPaths(push)).toEqual([`${shown.pathname}/window/1`]);

      await pressBack(el);

      await expect.poll(() => openDialogs()).toEqual([]);
      await settledAt(shown.index, shown.pathname);
      expect(tab === "floor" ? floor(el) : counter(el)).not.toBeNull();

      await pressBack(el);
      expect(await settled()).toEqual(before);
    });

    it("closed by Escape, leaves history as it was before the window opened", async () => {
      const { el } = await onPhone(tab);
      const shown = await settled();
      await openReport(el);
      await expect.poll(() => location.pathname).toBe(`${shown.pathname}/window/1`);

      await userEvent.keyboard("{Escape}");
      await flush(el, 6);

      await expect.poll(() => openDialogs()).toEqual([]);
      await settledAt(shown.index, shown.pathname);
    });
  },
);

describe("till-app: Back on a wide till's floor with a window open", () => {
  it("closes it and stays on the floor", async () => {
    const { el } = await onPhone("floor", 1280, 800);
    const shown = await settled();
    await openReport(el);
    await expect.poll(() => location.pathname).toBe(`${shown.pathname}/window/1`);

    await pressBack(el);

    await expect.poll(() => openDialogs()).toEqual([]);
    await settledAt(shown.index, shown.pathname);
    expect(floor(el)).not.toBeNull();
    expect(tableOrder(el)).toBeNull();
    expect(openPopovers()).toEqual([]);
  });
});

describe("till-app: a phone's floor window step reached without its window", () => {
  it("Forward onto a closed window's step shows the floor, and Back then does what it did before", async () => {
    const { el, before } = await onPhone("floor");
    const shown = await settled();
    await openReport(el);
    await pressBack(el);
    await settledAt(shown.index, shown.pathname);

    history.forward();

    await expect.poll(() => guard().position.index).toBe(shown.index + 1);
    expect(await settled()).toEqual({ ...shown, index: shown.index + 1 });
    expect(openDialogs()).toEqual([]);
    await pressBack(el);
    await settledAt(before.index, before.pathname);
  });

  it("Back from a rewritten floor window returns to the preceding Counter", async () => {
    const { el } = await onPhone("counter");
    const counterEntry = await settled();
    await openReport(el);
    await expect.poll(() => location.pathname).toBe(counterEntry.pathname + "/window/1");
    await pressBack(el);
    await settledAt(counterEntry.index, counterEntry.pathname);

    await show(el, "floor");
    const floorEntry = await settled();
    await openReport(el);
    await expect.poll(() => location.pathname).toBe(floorEntry.pathname + "/window/1");
    await pressBack(el);
    await settledAt(floorEntry.index, floorEntry.pathname);
    history.forward();
    await expect.poll(() => guard().position.index).toBe(floorEntry.index + 1);
    await expect.poll(() => location.pathname).toBe(floorEntry.pathname);

    await pressBack(el);

    await settledAt(counterEntry.index, counterEntry.pathname);
    await expect.poll(() => counter(el)).not.toBeNull();
  });

  it("Back from Find a bill onto a window step whose window was closed there shows the floor with no window", async () => {
    const { el, before } = await onPhone("floor");
    const shown = await settled();
    await openReport(el);
    emit(shell(el), "find-bill");
    await expect.poll(() => location.pathname).toContain("/find-bill");
    if (openDialogs().length > 0) {
      await userEvent.keyboard("{Escape}");
      await flush(el, 6);
    }
    await expect.poll(() => openDialogs()).toEqual([]);

    await pressBack(el);

    await expect.poll(() => floor(el)).not.toBeNull();
    await expect.poll(() => location.pathname).toBe(shown.pathname);
    await settled();
    expect(openDialogs()).toEqual([]);
    await pressBack(el);
    await settledAt(before.index, before.pathname);
  });

  it("Back from the floor onto a closed window's step for a Counter zone not shown last shows that zone at that entry", async () => {
    const { el } = await onPhone("counter", 390, 844, {
      getDeviceZones: vi
        .fn()
        .mockResolvedValue(deviceZonesFixture(["zone-counter", "zone-bar"], ["z1"])),
    });
    const first = await settled();
    await openReport(el);
    await expect.poll(() => location.pathname).toBe(`${first.pathname}/window/1`);
    await show(el, "floor");
    await userEvent.keyboard("{Escape}");
    await flush(el, 6);
    await expect.poll(() => openDialogs()).toEqual([]);
    const floorEntry = await settled();
    expect(floorEntry).toEqual({ index: first.index + 2, pathname: "/app/tabs/floor" });
    emit(shell(el), "counter-zone-selected", { zoneId: "zone-bar", counterFloor: true });
    await expect.poll(() => counter(el)?.selectedServiceZoneId).toBe("zone-bar");
    await settled();
    await pressBack(el);
    expect(await settled()).toEqual(floorEntry);

    await pressBack(el);

    await expect.poll(() => counter(el)?.selectedServiceZoneId).toBe("zone-counter");
    expect(await settled()).toEqual({ index: first.index + 1, pathname: first.pathname });
    expect(openDialogs()).toEqual([]);
  });

  it("a reload at a window's step shows the floor and replaces that entry", async () => {
    history.replaceState(null, "", "/app/tabs/floor/window/1");
    await pageAt(390, 844);
    onTestFinished(resetPage);
    const { el } = await mountApp({}, undefined, "light", true);
    const { push } = trackHistory();
    await flush(el);
    await signIn(el);
    await expect.poll(() => floor(el)).not.toBeNull();

    expect(await settled()).toEqual({ index: 0, pathname: "/app/tabs/floor" });
    expect(openDialogs()).toEqual([]);
    expect(pushedPaths(push).filter((url) => url.includes("/window/"))).toEqual([]);
  });
});

const floorBar = (el: TillApp) =>
  shell(el).shadowRoot!.querySelector<HTMLElement>("[data-floor-bar]")!;

async function openBarMenu(el: TillApp, selector: string): Promise<HTMLElement> {
  const menu = floorBar(el).querySelector<HTMLElementTagNameMap["wt-row-actions"]>(selector)!;
  await menu.updateComplete;
  await userEvent.click(menu.shadowRoot!.querySelector("button")!);
  await flush(el, 6);
  return menu;
}

describe("till-app: the till's own moves from a phone's floor with a window", () => {
  it("a table opened while a closed window's step is still being removed is reached once", async () => {
    const { el } = await onPhone("floor");
    const shown = await settled();
    await openReport(el);

    await whileStepRemoval(
      async () => {
        await userEvent.keyboard("{Escape}");
        await flush(el);
      },
      async () => {
        emit(floor(el)!, "open-table", { tableId: "t4", seated: true });
        await flush(el);
      },
    );

    await expect.poll(() => tableOrder(el)).not.toBeNull();
    await expect
      .poll(() => location.pathname)
      .toMatch(/^\/app\/tabs\/floor\/table\/t4\/bill\/wo-4/);
    expect(await settled()).toEqual({
      index: shown.index + 2,
      pathname: "/app/tabs/floor/table/t4/bill/wo-4/pane/menu",
    });
    await pressBack(el);
    expect(await settled()).toEqual({
      index: shown.index + 1,
      pathname: "/app/tabs/floor/table/t4/bill/wo-4",
    });
  });

  it("More, then Find a bill: Back shows the floor, and the next Back does what it did before", async () => {
    const { el, before } = await onPhone("floor");
    const shown = await settled();
    await openBarMenu(el, '[data-test="more-menu"]');
    await expect.poll(() => location.pathname).toBe(`${shown.pathname}/window/1`);
    // A row's press emits before the menu hides, as a row of the More menu does.
    emit(shell(el), "find-bill");
    await expect.poll(() => location.pathname).toContain("/find-bill");
    await settled();

    await pressBack(el);
    await expect.poll(() => floor(el)).not.toBeNull();
    expect((await settled()).pathname).toBe(shown.pathname);
    expect(openPopovers()).toEqual([]);

    await pressBack(el);
    await settledAt(before.index, before.pathname);
  });
});

describe("till-app: All zones on a phone", () => {
  async function twoRooms(overrides: Record<string, unknown> = {}): Promise<TillApp> {
    await pageAt(390, 844);
    onTestFinished(resetPage);
    const { el } = await mountApp(
      {
        getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture(undefined, ["z1", "z2"])),
        listZones: vi.fn().mockResolvedValue([
          {
            id: "z1",
            name: "Dining room",
            displayOrder: 0,
            active: true,
            serviceMode: "table_tab",
          },
          { id: "z2", name: "Terrace", displayOrder: 1, active: true, serviceMode: "table_tab" },
        ]),
        ...overrides,
      },
      undefined,
      "light",
      true,
    );
    await flush(el);
    await signIn(el);
    await show(el, "floor");
    return el;
  }

  it("opens a room in one step and Back returns to All zones", async () => {
    const el = await twoRooms();
    const home = await allZones(el);
    const before = await settled();
    await userEvent.click(home.querySelector<HTMLElement>('[data-floor-overview-zone="z2"]')!);
    await flush(el, 6);

    await expect.poll(() => location.pathname).toBe("/app/tabs/floor/zone/z2");
    expect(await settled()).toEqual({
      index: before.index + 1,
      pathname: "/app/tabs/floor/zone/z2",
    });
    expect(openPopovers()).toEqual([]);
    await expect
      .poll(() => floor(el)?.shadowRoot?.querySelector("h1")?.textContent?.trim())
      .toBe("Terrace");

    await pressBack(el);
    expect(await settled()).toEqual(before);
    await expect
      .poll(() => floor(el)?.shadowRoot?.querySelector('[data-floor-overview-zone="z2"]'))
      .toBeTruthy();

    await pressForward(el);
    await expect
      .poll(() => floor(el)?.shadowRoot?.querySelector("h1")?.textContent?.trim())
      .toBe("Terrace");
  });

  async function counterPickedAwaitingMenu(): Promise<{
    el: TillApp;
    room: HistoryEntry;
    reply: () => void;
  }> {
    let hold = false;
    let reply: (() => void) | undefined;
    const offers = (zoneId: string) => ({
      ...menu("v1"),
      context: { ...menu("v1").context, zoneId },
    });
    const el = await twoRooms({
      getDeviceZones: vi
        .fn()
        .mockResolvedValue(deviceZonesFixture(["zone-counter", "zone-bar"], ["z1", "z2"])),
      listZoneOffers: vi.fn(async (zoneId: string) => {
        if (hold) await new Promise<void>((resolve) => (reply = resolve));
        return offers(zoneId);
      }),
    });
    const home = await allZones(el);
    const room = await settled();
    expect(room.pathname).toBe("/app/tabs/floor");
    hold = true;

    await userEvent.click(
      home.querySelector<HTMLElement>('[data-floor-overview-counter="zone-bar"]')!,
    );
    await expect.poll(openPopovers).toEqual([]);
    await settledAt(room.index, room.pathname);
    expect(reply).toBeDefined();
    return { el, room, reply: reply! };
  }

  it("a second counter picked on All zones opens once its menu arrives", async () => {
    const { el, reply } = await counterPickedAwaitingMenu();

    reply();

    await expect.poll(() => counter(el)).not.toBeNull();
    expect((await settled()).pathname).toBe("/app/tabs/counter/zone/zone-bar");
    expect(floor(el)).toBeNull();
    expect(openPopovers()).toEqual([]);
  });

  it("a counter's menu arriving after All zones was picked leaves All zones showing", async () => {
    const { el, reply } = await counterPickedAwaitingMenu();
    await navigate(el, "Tables");
    await expect.poll(openPopovers).toEqual([]);
    expect(floor(el)!.shadowRoot!.querySelector("[data-floor-overview]")).not.toBeNull();
    const home = await settled();

    reply();

    await flush(el, 6);
    expect(counter(el)).toBeNull();
    expect(floor(el)).not.toBeNull();
    expect(await settled()).toEqual(home);
  });

  it("a counter's menu arriving after the person signed out and back in opens nothing", async () => {
    const { el, reply } = await counterPickedAwaitingMenu();
    shell(el).dispatchEvent(new CustomEvent("logout", { bubbles: true, composed: true }));
    await expect.poll(() => el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull();
    await signIn(el);
    await show(el, "floor");
    const back = await settled();

    reply();

    await flush(el, 6);
    expect(counter(el)).toBeNull();
    expect(floor(el)).not.toBeNull();
    expect(await settled()).toEqual(back);
  });
});

type UnsavedQuestion = HTMLElementTagNameMap["wt-unsaved-changes"];
const unsavedQuestion = () =>
  (drawn(document, "wt-unsaved-changes") as UnsavedQuestion[]).find((each) => each.open);

describe("till-app: Back over the Counter's custom item with something typed", () => {
  async function customItemTyped(): Promise<{ el: TillApp; shown: HistoryEntry; window: Element }> {
    payApp.resetBillPayDrafts();
    const api = payApp.stubApi({
      getTill: vi.fn().mockResolvedValue({ ...payApp.till, takeawayVat: true }),
      listDefaultZoneOffers: vi.fn().mockResolvedValue(payApp.offers),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await payApp.flush(el);
    emit(payApp.lock(el), "logged-in", {
      personId: "p1",
      displayName: "Alex",
      permissions: ["order.custom_item"],
    });
    await payApp.flush(el);
    await startCounterBasket(el);
    const screen = counter(el)!;
    emit(screen, "menu-selected", { id: "cat-default" });
    await payApp.flush(el);
    const shown = await settled();
    screen
      .shadowRoot!.querySelector("till-menu-browser")!
      .shadowRoot!.querySelector<HTMLElement>('[data-kind="custom_item"]')!
      .click();
    await payApp.flush(el, 6);
    const window = screen.shadowRoot!.querySelector("till-custom-item-dialog")!;
    await expect.poll(() => location.pathname).toBe(`${shown.pathname}/window/1`);
    const name = window
      .shadowRoot!.querySelector('wt-input[name="name"]')!
      .shadowRoot!.querySelector("input")!;
    name.value = "Birthday cake";
    name.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await payApp.flush(el);
    return { el, shown, window };
  }

  it("asks; Keep keeps the window, what was typed and its step", async () => {
    const { el, shown, window } = await customItemTyped();

    await pressBack(el);

    await expect.poll(unsavedQuestion).toBeDefined();
    await settledAt(shown.index + 2, `${shown.pathname}/window/2`);
    emit(unsavedQuestion()!, "wt-unsaved-choice", { decision: "keep" });
    await payApp.flush(el, 6);
    expect(window.isConnected).toBe(true);
    expect(
      window.shadowRoot!.querySelector('wt-input[name="name"]')!.shadowRoot!.querySelector("input")!
        .value,
    ).toBe("Birthday cake");
    await settledAt(shown.index + 1, `${shown.pathname}/window/1`);
  });

  it("asks; Discard closes the window and stays on the Counter", async () => {
    const { el, shown, window } = await customItemTyped();

    await pressBack(el);

    await expect.poll(unsavedQuestion).toBeDefined();
    await settledAt(shown.index + 2, `${shown.pathname}/window/2`);
    emit(unsavedQuestion()!, "wt-unsaved-choice", { decision: "discard" });
    await expect.poll(() => window.isConnected).toBe(false);
    await settledAt(shown.index, shown.pathname);
    expect(counter(el)).not.toBeNull();
  });
});

describe("till-app: Back over a phone's seating window with a name typed", () => {
  async function seatingTyped(): Promise<{
    el: TillApp;
    shown: HistoryEntry;
    seating: Element;
  }> {
    const { el } = await onPhone("floor");
    const shown = await settled();
    floor(el)!.shadowRoot!.querySelector<HTMLElement>("[data-table=t9]")!.click();
    await flush(el, 6);
    const seating = floor(el)!.shadowRoot!.querySelector("till-seat-dialog")!;
    await expect.poll(() => location.pathname).toBe(`${shown.pathname}/window/1`);
    const name = seating
      .shadowRoot!.querySelector('wt-input[name="partyName"]')!
      .shadowRoot!.querySelector("input")!;
    name.value = "Garcia";
    name.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await flush(el);
    return { el, shown, seating };
  }

  it("asks; Keep keeps the window and its step", async () => {
    const { el, shown, seating } = await seatingTyped();

    await pressBack(el);

    await expect.poll(unsavedQuestion).toBeDefined();
    await settledAt(shown.index + 2, `${shown.pathname}/window/2`);
    emit(unsavedQuestion()!, "wt-unsaved-choice", { decision: "keep" });
    await flush(el, 6);
    expect(seating.isConnected).toBe(true);
    await settledAt(shown.index + 1, `${shown.pathname}/window/1`);
  });

  it("asks; Discard closes the window and stays on the floor", async () => {
    const { el, shown, seating } = await seatingTyped();

    await pressBack(el);

    await expect.poll(unsavedQuestion).toBeDefined();
    await settledAt(shown.index + 2, `${shown.pathname}/window/2`);
    emit(unsavedQuestion()!, "wt-unsaved-choice", { decision: "discard" });
    await expect.poll(() => seating.isConnected).toBe(false);
    await settledAt(shown.index, shown.pathname);
  });
});

describe("till-app: Back on a phone's floor under a window that cannot be dismissed", () => {
  it("leaves the window, the floor and the window's step as they are", async () => {
    const { el } = await onPhone("floor");
    const shown = await settled();
    const stuck = document.createElement("wt-dialog");
    stuck.dismissible = false;
    document.body.append(stuck);
    onTestFinished(() => stuck.remove());
    stuck.open = true;
    await stuck.updateComplete;
    await settledAt(shown.index + 1, `${shown.pathname}/window/1`);

    await pressBack(el);

    await settledAt(shown.index + 1, `${shown.pathname}/window/1`);
    expect(stuck.open).toBe(true);
    expect(floor(el)).not.toBeNull();
  });
});

async function pressCounterArrow(el: TillApp, place = "zone-counter") {
  const basket = counter(el)!.shadowRoot!.querySelector("till-basket")!;
  const bar = basket.shadowRoot!.querySelector("wt-top-bar[data-order-top-bar]")!;
  const arrow = bar.shadowRoot!.querySelector(`wt-button[aria-label="Back to ${place}"]`);
  expect(arrow).not.toBeNull();
  await userEvent.click(arrow!);
}

it("the arrow leaves no empty order on the counter", async () => {
  const parkOrder = vi.fn();
  const { el } = await onPhone("counter", 1180, 844, { parkOrder });
  const here = await settled();
  await startCounterBasket(el);
  await flush(el);
  await pressCounterArrow(el);
  await settledAt(here.index, here.pathname);
  expect(counter(el)!.shadowRoot!.querySelector("till-counter-floor")).toBeTruthy();
  expect(parkOrder).not.toHaveBeenCalled();
});

it.each(["Counter return", "Back", "Arrow"])(
  "parks once on %s and returns to the same Counter list",
  async (exit) => {
    const parkOrder = vi.fn().mockResolvedValue({ orderNumber: 5 });
    const placeOrder = vi.fn();
    const payment = vi.fn();
    const device = deviceZonesFixture(undefined, ["z1"]);
    const zones = device.zones.map((zone) =>
      zone.id === "zone-counter" ? { ...zone, name: "Downstairs bar" } : zone,
    );
    const api = {
      getDeviceZones: vi.fn().mockResolvedValue({ ...device, zones }),
      parkOrder,
      placeOrder,
      takeBillPayment: payment,
      pay: payment,
    };
    const { el } = await onPhone("counter", 390, 844, api);
    const here = await settled();
    await startCounterBasket(el);
    const screen = counter(el)!;
    screen.store.addProduct(screen.products[0]!, "2");
    const id = screen.store.id;
    await flush(el);
    expect(page.getByRole("button", { name: t("action.hold"), exact: true }).query()).toBeNull();
    if (exit === "Back") await pressBack(el);
    else if (exit === "Arrow") await pressCounterArrow(el, "Downstairs bar");
    else screen.backToCounter();
    expect(openDialogs()).toEqual([]);
    await expect.poll(() => parkOrder.mock.calls.length).toBe(1);
    await settledAt(here.index, here.pathname);
    await expect.poll(() => screen.shadowRoot?.querySelector("till-counter-floor")).toBeTruthy();
    expect(parkOrder).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        id,
        lines: [expect.objectContaining({ quantity: "2" })],
      }),
    );
    expect(el.shadowRoot!.querySelector("wt-toast[open]")).toBeNull();
    expect(parkOrder.mock.calls[0]![0].label).toBeUndefined();
    expect(placeOrder).not.toHaveBeenCalled();
    expect(payment).not.toHaveBeenCalled();
  },
);

it("opens Find a bill from the Counter", async () => {
  const { el } = await onPhone("counter");
  emit(shell(el), "find-bill");
  await expect.poll(() => location.pathname).toContain("/find-bill");
});

it("leaves an unchanged parked dish without asking about its ended menu", async () => {
  const updateWorkingOrder = vi.fn();
  const { el } = await onPhone("counter", 390, 844, { updateWorkingOrder });
  const here = await settled();
  const screen = counter(el)!;
  screen.store.loadFrom("saved", [{ product: screen.products[0]!, quantity: "1" }], undefined, 5);
  await settledAt(here.index + 1, here.pathname + "/pane/basket");
  screen.store.setEndedPeriods([{ menuId: "breakfast", periodName: "Breakfast" }], false);
  await pressBack(el);
  await flush(el);
  expect(openDialogs()).toEqual([]);
  await settledAt(here.index, here.pathname);
  expect(screen.store.lineCount).toBe(0);
  expect(updateWorkingOrder).not.toHaveBeenCalled();
});

it.each(["Back", "Arrow"])(
  "%s from a reopened basket saves edits with its collection name and stays put on refusal",
  async (exit) => {
    const updateWorkingOrder = vi
      .fn()
      .mockRejectedValueOnce(new Error())
      .mockResolvedValue({ revision: 6 });
    const retrieveWorkingOrder = vi.fn().mockResolvedValue({
      id: "saved",
      zoneId: "zone-counter",
      orderNumber: 5,
      label: "Alex",
      revision: 6,
      discounts: [],
      lines: menu("v1")
        .offers.slice(0, 2)
        .map((product) => ({
          menuItemId: product.id,
          productId: product.productId,
          quantity: "1",
        })),
    });
    const { el } = await onPhone("counter", 390, 844, { updateWorkingOrder, retrieveWorkingOrder });
    const here = await settled();
    const screen = counter(el)!;
    const store = screen.store;
    store.loadFrom("saved", [{ product: screen.products[0]!, quantity: "1" }], "Alex", 5);
    await flush(el);
    await settledAt(here.index + 1, here.pathname + "/pane/basket");
    store.addProduct(screen.products[1]!, "1");
    await flush(el);
    if (exit === "Back") await pressBack(el);
    else await pressCounterArrow(el);
    await expect.poll(() => updateWorkingOrder.mock.calls.length).toBe(1);
    await settledAt(here.index + 1, here.pathname + "/pane/basket");
    expect(store.lines).toHaveLength(2);
    expect(store.label).toBe("Alex");
    expect(store.dirty).toBe(true);
    if (exit === "Arrow") await expect.poll(() => appRefusal(el)?.checkVisibility()).toBe(true);
    if (exit === "Back") await pressBack(el);
    else await pressCounterArrow(el);
    await settledAt(here.index, here.pathname);
    expect(retrieveWorkingOrder).toHaveBeenCalledExactlyOnceWith("saved");
    expect(updateWorkingOrder).toHaveBeenCalledTimes(2);
    expect(updateWorkingOrder).toHaveBeenLastCalledWith(
      "saved",
      expect.objectContaining({ label: "Alex", revision: 5 }),
    );
    expect(store.lineCount).toBe(0);
  },
);

it("Back parks the first order after opening the till directly on the Counter", async () => {
  const parkOrder = vi.fn().mockResolvedValue({ orderNumber: 5 });
  const { el } = await onPhone("counter", 390, 844, { parkOrder });
  const { pathname } = await settled();
  el.remove();
  history.replaceState(null, "", pathname + "/pane/basket");
  const { el: fresh } = await mountWidget<TillApp>("till-app", { api: el.api, smallScreen: true });
  await flush(fresh);
  await signIn(fresh);
  await expect.poll(() => counter(fresh)).toBeTruthy();
  await startCounterBasket(fresh);
  await settledAt(1, pathname + "/pane/basket");
  const screen = counter(fresh)!;
  screen.store.addProduct(screen.products[0]!, "1");
  await flush(fresh);
  await pressBack(fresh);
  await settledAt(0, pathname);
  expect(parkOrder).toHaveBeenCalledOnce();
  expect(screen.shadowRoot!.querySelector("till-counter-floor")).toBeTruthy();
});

it("floor basket Back returns to the same Counter list", async () => {
  const { el } = await onPhone("counter");
  const queue = () => counter(el)?.shadowRoot?.querySelector("till-counter-floor");
  await expect.poll(queue).toBeTruthy();
  const here = await settled();
  await startCounterBasket(el);
  expect(queue()).toBeNull();
  await settledAt(here.index + 1, here.pathname + "/pane/basket");
  await pressBack(el);
  await settledAt(here.index, here.pathname);
  await expect.poll(queue).toBeTruthy();
  await pressForward(el);
  await settledAt(here.index + 1, here.pathname + "/pane/basket");
  expect(queue()).toBeNull();
});

it("a reload at the Counter Menu with a window returns to the list in that zone", async () => {
  const { el } = await onPhone("counter");
  const { pathname } = await settled();
  el.remove();
  history.replaceState(history.state, "", pathname + "/pane/menu/window/1");
  const { el: fresh } = await mountWidget<TillApp>("till-app", { api: el.api, smallScreen: true });
  await flush(fresh);
  await signIn(fresh);
  await expect
    .poll(() => counter(fresh)?.shadowRoot?.querySelector("till-counter-floor"))
    .toBeTruthy();
  await expect.poll(() => location.pathname).toBe(pathname);
});

it("Back from the floor to the Counter basket restores the order before the list", async () => {
  const { el } = await onPhone("counter");
  const list = await settled();
  await startCounterBasket(el);
  const basket = list.pathname + "/pane/basket";
  await settledAt(list.index + 1, basket);
  await show(el, "floor");
  await settledAt(list.index + 2, "/app/tabs/floor");
  await pressBack(el);
  await settledAt(list.index + 1, basket);
  await expect.poll(() => counter(el)?.shadowRoot?.querySelector("till-basket")).toBeTruthy();
  await pressBack(el);
  await settledAt(list.index, list.pathname);
  await expect
    .poll(() => counter(el)?.shadowRoot?.querySelector("till-counter-floor"))
    .toBeTruthy();
});

it("Back to a basket in an unavailable Counter zone leaves the floor address clean", async () => {
  const { el } = await onPhone("counter");
  await startCounterBasket(el);
  const basket = await settled();
  history.replaceState(history.state, "", "/app/tabs/counter/zone/removed/pane/basket");
  await show(el, "floor");
  await settledAt(basket.index + 1, "/app/tabs/floor");
  await pressBack(el);
  await settledAt(basket.index, "/app/tabs/floor");
  expect(floor(el)).toBeTruthy();
});

async function idleBasket(parkOrder: ReturnType<typeof vi.fn>, limit?: string) {
  const activity = fakeSessionActivity();
  const api = { parkOrder, logout: vi.fn().mockResolvedValue(undefined) };
  const { el } = await onPhone("counter", 390, 844, api, [], activity as never, limit);
  await startCounterBasket(el);
  const { store, products } = counter(el)!;
  store.addProduct(products[0]!, "2");
  await flush(el);
  const idle = activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void };
  return { el, store, api, idle, product: products[0]! };
}

it("waits for the park before leaving Counter for Floor and keeps a refused basket open", async () => {
  const answer = deferred<{ orderNumber: number }>();
  const parkOrder = vi
    .fn()
    .mockRejectedValueOnce({ code: "service_zone.closed" })
    .mockReturnValueOnce(answer.promise);
  const { el, store } = await idleBasket(parkOrder);
  emit(shell(el), "select-floor-zone", null);
  await flush(el);
  expect(parkOrder).toHaveBeenCalledOnce();
  expect(counter(el)?.store.lines).toHaveLength(1);
  emit(shell(el), "screen-select", { screen: "floor" });
  await flush(el);
  expect(floor(el)).toBeNull();
  answer.resolve({ orderNumber: 5 });
  await expect.poll(() => floor(el)).toBeTruthy();
  expect(parkOrder).toHaveBeenCalledTimes(2);
  expect(store.lines).toHaveLength(0);
});

it.each(["idle expiry", "sign-out"])(
  "locks immediately and parks unsent Counter dishes once on %s",
  async (exit) => {
    const answer = deferred<{ orderNumber: number }>();
    const parkOrder = vi.fn(() => answer.promise);
    const { el, store, api, idle } = await idleBasket(parkOrder);
    const id = store.id;
    if (exit === "sign-out") emit(shell(el), "logout");
    else idle.onIdle();
    await el.updateComplete;
    expect(lock(el)).not.toBeNull();
    expect(api.logout).not.toHaveBeenCalled();
    answer.resolve({ orderNumber: 5 });
    await flush(el);
    expect(parkOrder).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id, lines: [expect.objectContaining({ quantity: "2" })] }),
    );
    expect(api.logout).toHaveBeenCalledOnce();
    expect(store.lines).toHaveLength(0);
  },
);

it("keeps the local basket when the box refuses the idle park", async () => {
  const parkOrder = vi.fn().mockRejectedValue({ code: "service_zone.closed" });
  const { el, store, api, idle, product } = await idleBasket(parkOrder);
  idle.onIdle();
  await flush(el);
  expect(parkOrder).toHaveBeenCalledOnce();
  expect(api.logout).toHaveBeenCalledOnce();
  expect(store.lines).toMatchObject([{ product }]);
});

it("ends the idle wait after three seconds and never retries as the next person", async () => {
  const answer = deferred<{ orderNumber: number }>();
  const parkOrder = vi.fn(() => answer.promise);
  const { el, store, api, idle, product } = await idleBasket(parkOrder);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    idle.onIdle();
    await vi.advanceTimersByTimeAsync(2999);
    expect(api.logout).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(api.logout).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
  emit(lock(el)!, "logged-in", { personId: "p2", displayName: "Tom", permissions: [] });
  await flush(el);
  expect(lock(el)).toBeNull();
  answer.resolve({ orderNumber: 5 });
  await flush(el);
  expect(parkOrder).toHaveBeenCalledOnce();
  expect(store.lines).toMatchObject([{ product }]);
});

it.each(["saved", "refused"])(
  "sends a reopened basket at lock as an automatic edit (%s)",
  async (result) => {
    const updateWorkingOrder = vi.fn();
    if (result === "saved") updateWorkingOrder.mockResolvedValue({ revision: 6 });
    else updateWorkingOrder.mockRejectedValue({ code: "working_order.automatic_settlement" });
    const activity = fakeSessionActivity();
    const logout = vi.fn().mockResolvedValue(undefined);
    const parkOrder = vi.fn();
    const { el } = await onPhone(
      "counter",
      390,
      844,
      { updateWorkingOrder, logout, parkOrder },
      [],
      activity as never,
    );
    const { store, products } = counter(el)!;
    store.loadFrom("saved", [{ product: products[0]!, quantity: "1" }], "Alex", 5);
    store.addProduct(products[1]!, "2");
    await flush(el);
    const idle = activity.configure.mock.calls.at(-1)![0] as { onIdle: () => void };
    idle.onIdle();
    await flush(el);
    expect(lock(el)).not.toBeNull();
    expect(logout).toHaveBeenCalledOnce();
    expect(updateWorkingOrder).toHaveBeenCalledExactlyOnceWith(
      "saved",
      expect.objectContaining({
        automatic: true,
        revision: 5,
        label: "Alex",
        expectedEdit: null,
        lines: [
          expect.objectContaining({ quantity: "1" }),
          expect.objectContaining({ quantity: "2" }),
        ],
      }),
    );
    expect(parkOrder).not.toHaveBeenCalled();
    expect(store.lines.map((line) => line.quantity)).toEqual(result === "saved" ? [] : ["1", "2"]);
  },
);

it("parks the Counter basket under Schedule at idle lock", async () => {
  const parkOrder = vi.fn().mockResolvedValue({ orderNumber: 5 });
  const { el, store, api, idle } = await idleBasket(parkOrder);
  Object.assign(el, { drill: { kind: "schedule" } });
  await flush(el);
  idle.onIdle();
  await expect.poll(() => api.logout.mock.calls.length).toBe(1);
  expect(parkOrder).toHaveBeenCalledOnce();
  expect(store.lines).toHaveLength(0);
});

it.each(["invoice", "language"])(
  "keeps an unsaved %s choice with the basket at idle lock",
  async (kind) => {
    const parkOrder = vi.fn().mockResolvedValue({ orderNumber: 5 });
    const { el, store, api, idle } = await idleBasket(parkOrder);
    const id = store.id;
    const invoiceChoice = {
      orderId: id,
      invoice: { invoiceType: "F1", recipient: { legalName: "Alex" } },
    };
    if (kind === "invoice") Object.assign(el, { invoiceChoice });
    else {
      Object.assign(el, { receiptLanguages: ["en-GB", "es-ES"] });
      emit(counter(el)!, "choose-receipt-language");
      await flush(el);
      const picker = el.shadowRoot!.querySelector("till-reprint-language-dialog")!;
      await userEvent.click(picker.shadowRoot!.querySelector('input[value="es-ES"]')!);
      await userEvent.click(picker.shadowRoot!.querySelector("[data-reprint-confirm]")!);
      await flush(el);
      expect(counter(el)!.receiptLanguage).toBe("es-ES");
    }
    idle.onIdle();
    await expect.poll(() => api.logout.mock.calls.length).toBe(1);
    expect(parkOrder).not.toHaveBeenCalled();
    expect(store.id).toBe(id);
    expect(store.lines).toHaveLength(1);
    if (kind === "invoice") expect(el).toHaveProperty("invoiceChoice", invoiceChoice);
    else {
      await signIn(el);
      await show(el, "counter");
      expect(counter(el)!.receiptLanguage).toBe("es-ES");
    }
  },
);

it.each([false, true])(
  "carries an over-limit invoice choice at idle lock and keeps it locally on replay (%s)",
  async (replayed) => {
    const parkOrder = vi.fn().mockResolvedValue({ orderNumber: 5, replayed });
    const { el, store, api, idle } = await idleBasket(parkOrder, "0.50");
    const invoice = { invoiceType: "F1", recipient: { legalName: "Alex" } };
    Object.assign(el, { invoiceChoice: { orderId: store.id, invoice } });
    idle.onIdle();
    await expect.poll(() => api.logout.mock.calls.length).toBe(1);
    expect(parkOrder).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ invoiceChoice: invoice }),
    );
    expect(store.lines).toHaveLength(replayed ? 1 : 0);
  },
);

it("the Menu arrow skips the empty basket and Back reaches the preceding floor", async () => {
  const { el, before } = await onPhone("counter");
  const here = await settled();
  await startCounterBasket(el);
  const screen = counter(el)!;
  await showCounterMenu(screen);
  await slidIn(screen.shadowRoot!.querySelector("[data-menu-sheet]")!);
  await settledAt(here.index + 2, here.pathname + "/pane/menu");
  await userEvent.click(
    screen
      .shadowRoot!.querySelector("till-menu-switcher")!
      .shadowRoot!.querySelector('wt-icon-button[label="Back to zone-counter"]')!,
  );
  await settledAt(here.index, here.pathname);
  expect(screen.shadowRoot!.querySelector("till-counter-floor")).toBeTruthy();
  await pressBack(el);
  await settledAt(before.index, before.pathname);
  expect(floor(el)).toBeTruthy();
});

it("disables both counter arrows while the order is busy", async () => {
  const { el } = await onPhone("counter");
  await startCounterBasket(el);
  const screen = counter(el)!;
  await showCounterMenu(screen);
  const root = screen.shadowRoot!;
  const arrows = () => [
    root
      .querySelector("till-basket")!
      .shadowRoot!.querySelector("[data-order-top-bar]")!
      .shadowRoot!.querySelector("wt-button")!.disabled,
    root.querySelector("till-menu-switcher")!.shadowRoot!.querySelector("wt-icon-button")!.disabled,
  ];
  await expect.poll(arrows).toEqual([false, false]);
  screen.payHeld = true;
  await screen.updateComplete;
  expect(arrows()).toEqual([false, false]);
  for (const key of ["busy", "orderInFlight"] as const) {
    screen[key] = true;
    await expect.poll(arrows).toEqual([true, true]);
    screen[key] = false;
    await expect.poll(arrows).toEqual([false, false]);
  }
});
