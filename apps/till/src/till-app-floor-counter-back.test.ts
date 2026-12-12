import { navigationGuardFor } from "@waitron/ui";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  mountWidget,
  pageAt,
  resetPage,
  startCounterBasket,
} from "./widgets/test-helpers.js";
import * as payApp from "../test/bill-pay-app.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import { deviceZonesFixture } from "../test/device-zones.js";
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

function drawn(root: Document | ShadowRoot, selector: string): HTMLElement[] {
  const found = [...root.querySelectorAll<HTMLElement>(selector)];
  for (const each of root.querySelectorAll("*"))
    if (each.shadowRoot) found.push(...drawn(each.shadowRoot, selector));
  return found;
}
const openDialogs = () => drawn(document, "dialog[open]");
const openPopovers = () => drawn(document, ":popover-open");
const guard = () => navigationGuardFor(window)!;
const counter = (el: TillApp) => el.shadowRoot!.querySelector("till-counter-screen");

async function pressBack(el: TillApp): Promise<void> {
  const popped = new Promise((resolve) => addEventListener("popstate", resolve, { once: true }));
  history.back();
  await popped;
  await flush(el, 6);
}

async function settled(): Promise<{ index: number; pathname: string }> {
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
): Promise<{ el: TillApp; before: { index: number; pathname: string } }> {
  await pageAt(width, height);
  onTestFinished(resetPage);
  const { el } = await mountApp(
    {
      ...overrides,
      getTill: vi.fn().mockResolvedValue({
        ...till("pos"),
        capabilities: ["print-receipt", "take-orders"],
      }),
      getTablesState: vi.fn().mockResolvedValue([table4, table7, table("t9", "9", null)]),
      listZoneOffers: vi.fn(async (zoneId: string) => ({
        ...menu("v1"),
        context: { ...menu("v1").context, zoneId },
      })),
    },
    undefined,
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
  await expect.poll(openDialogs).toHaveLength(1);
  await flush(el, 6);
}

/** Tracks the entries the till adds or rewrites from now on. */
function trackHistory(): { pushed: () => string[]; replaced: () => string[] } {
  const push = vi.spyOn(history, "pushState");
  const replace = vi.spyOn(history, "replaceState");
  onTestFinished(() => {
    push.mockRestore();
    replace.mockRestore();
  });
  const urls = (spy: typeof push) =>
    spy.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname);
  return { pushed: () => urls(push), replaced: () => urls(replace) };
}

describe.each(["floor", "counter"] as const)(
  "till-app: Back on a phone's %s with a window open",
  (tab) => {
    it("closes the window and stays on the screen at its own address; the next Back does what it did before", async () => {
      const { el, before } = await onPhone(tab);
      const shown = await settled();
      const history = trackHistory();
      await openReport(el);
      await expect.poll(() => location.pathname).toBe(`${shown.pathname}/window/1`);
      expect(history.pushed()).toEqual([`${shown.pathname}/window/1`]);

      await pressBack(el);

      await expect.poll(openDialogs).toEqual([]);
      expect(await settled()).toEqual(shown);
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

      await expect.poll(openDialogs).toEqual([]);
      expect(await settled()).toEqual(shown);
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

    await expect.poll(openDialogs).toEqual([]);
    expect(await settled()).toEqual(shown);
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
    expect(await settled()).toEqual(shown);

    history.forward();

    await expect.poll(() => location.pathname).toBe(shown.pathname);
    expect(await settled()).toEqual({ ...shown, index: shown.index + 1 });
    expect(openDialogs()).toEqual([]);
    await pressBack(el);
    expect(await settled()).toEqual(before);
  });

  it("Back from a rewritten floor window returns to the preceding Counter", async () => {
    const { el } = await onPhone("counter");
    const counterEntry = await settled();
    await openReport(el);
    await expect.poll(() => location.pathname).toBe(counterEntry.pathname + "/window/1");
    await pressBack(el);
    expect(await settled()).toEqual(counterEntry);

    await show(el, "floor");
    const floorEntry = await settled();
    await openReport(el);
    await expect.poll(() => location.pathname).toBe(floorEntry.pathname + "/window/1");
    await pressBack(el);
    expect(await settled()).toEqual(floorEntry);
    history.forward();
    await expect.poll(() => guard().position.index).toBe(floorEntry.index + 1);
    await expect.poll(() => location.pathname).toBe(floorEntry.pathname);

    await pressBack(el);

    expect(await settled()).toEqual(counterEntry);
    expect(counter(el)).not.toBeNull();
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
    await expect.poll(openDialogs).toEqual([]);

    await pressBack(el);

    await expect.poll(() => floor(el)).not.toBeNull();
    await expect.poll(() => location.pathname).toBe(shown.pathname);
    await settled();
    expect(openDialogs()).toEqual([]);
    await pressBack(el);
    expect(await settled()).toEqual(before);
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
    await expect.poll(openDialogs).toEqual([]);
    const floorEntry = await settled();
    expect(floorEntry).toEqual({ index: first.index + 2, pathname: "/pos/tabs/floor" });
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
    history.replaceState(null, "", "/pos/tabs/floor/window/1");
    await pageAt(390, 844);
    onTestFinished(resetPage);
    const { el } = await mountApp({}, undefined, "light", true);
    const tracked = trackHistory();
    await flush(el);
    await signIn(el);
    await expect.poll(() => floor(el)).not.toBeNull();

    expect(await settled()).toEqual({ index: 0, pathname: "/pos/tabs/floor" });
    expect(openDialogs()).toEqual([]);
    expect(tracked.pushed().filter((url) => url.includes("/window/"))).toEqual([]);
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

/** Holds the history move that `close` starts while `act` runs, then lets it go, checking the till
 * adds or rewrites no entry meanwhile. */
async function whileStepRemoval(
  close: () => Promise<void>,
  act: () => Promise<void>,
): Promise<void> {
  const go = history.go.bind(history);
  const held = vi.spyOn(history, "go").mockImplementation(() => {});
  const pushed = vi.spyOn(history, "pushState");
  const replaced = vi.spyOn(history, "replaceState");
  try {
    await close();
    await expect.poll(() => held.mock.calls).toEqual([[-1]]);
    pushed.mockClear();
    replaced.mockClear();
    await act();
    expect(held.mock.calls).toEqual([[-1]]);
    expect([pushed.mock.calls, replaced.mock.calls]).toEqual([[], []]);
  } finally {
    held.mockRestore();
    pushed.mockRestore();
    replaced.mockRestore();
  }
  go(-1);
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
      .toMatch(/^\/pos\/tabs\/floor\/table\/t4\/bill\/wo-4/);
    expect(await settled()).toEqual({
      index: shown.index + 2,
      pathname: "/pos/tabs/floor/table/t4/bill/wo-4/pane/menu",
    });
    await pressBack(el);
    expect(await settled()).toEqual({
      index: shown.index + 1,
      pathname: "/pos/tabs/floor/table/t4/bill/wo-4",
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
    expect(await settled()).toEqual(before);
  });

  it("Find a bill's own window takes no step", async () => {
    const { el } = await onPhone("floor");
    emit(shell(el), "find-bill");
    await expect.poll(() => location.pathname).toContain("/find-bill");
    const tracked = trackHistory();

    await openReport(el);

    expect(tracked.pushed()).toEqual([]);
    expect(location.pathname).not.toContain("/window/");
  });
});

describe("till-app: the room picker on a phone's floor", () => {
  async function twoRooms(): Promise<TillApp> {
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

  it("shows the room picked, and Back shows the room before", async () => {
    const el = await twoRooms();
    const roomA = await settled();
    const picker = await openBarMenu(el, "[data-floor-zone-chooser]");
    await expect.poll(() => location.pathname).toBe(`${roomA.pathname}/window/1`);

    await userEvent.click(picker.querySelector<HTMLElement>('[data-floor-zone="z2"]')!);
    await flush(el, 6);

    await expect.poll(() => location.pathname).toBe("/pos/tabs/floor/zone/z2");
    expect(await settled()).toEqual({
      index: roomA.index + 1,
      pathname: "/pos/tabs/floor/zone/z2",
    });
    expect(openPopovers()).toEqual([]);
    const checked = (zone: string) =>
      picker.querySelector(`[data-floor-zone="${zone}"]`)!.getAttribute("aria-checked");
    await expect.poll(() => [checked("z1"), checked("z2")]).toEqual(["false", "true"]);

    await pressBack(el);
    expect(await settled()).toEqual(roomA);
    await expect.poll(() => [checked("z1"), checked("z2")]).toEqual(["true", "false"]);
  });

  it("picking the room already showing removes the chooser step", async () => {
    const el = await twoRooms();
    const picker = await openBarMenu(el, "[data-floor-zone-chooser]");
    await userEvent.click(picker.querySelector<HTMLElement>('[data-floor-zone="z2"]')!);
    await expect.poll(() => location.pathname).toBe("/pos/tabs/floor/zone/z2");
    const currentRoom = await settled();
    await openBarMenu(el, "[data-floor-zone-chooser]");
    await expect.poll(() => location.pathname).toBe("/pos/tabs/floor/zone/z2/window/1");

    await userEvent.click(picker.querySelector<HTMLElement>('[data-floor-zone="z2"]')!);

    await expect.poll(openPopovers).toEqual([]);
    expect(await settled()).toEqual(currentRoom);
  });
});

type UnsavedQuestion = HTMLElementTagNameMap["wt-unsaved-changes"];
const unsavedQuestion = () =>
  (drawn(document, "wt-unsaved-changes") as UnsavedQuestion[]).find((each) => each.open);

describe("till-app: Back over the Counter's custom item with something typed", () => {
  async function customItemTyped(): Promise<{ el: TillApp; shown: string; window: Element }> {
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
    const { pathname: shown } = await settled();
    screen
      .shadowRoot!.querySelector("till-menu-browser")!
      .shadowRoot!.querySelector<HTMLElement>('[data-kind="custom_item"]')!
      .click();
    await payApp.flush(el, 6);
    const window = screen.shadowRoot!.querySelector("till-custom-item-dialog")!;
    await expect.poll(() => location.pathname).toBe(`${shown}/window/1`);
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
    emit(unsavedQuestion()!, "wt-unsaved-choice", { decision: "keep" });
    await payApp.flush(el, 6);
    expect(window.isConnected).toBe(true);
    expect(
      window.shadowRoot!.querySelector('wt-input[name="name"]')!.shadowRoot!.querySelector("input")!
        .value,
    ).toBe("Birthday cake");
    expect((await settled()).pathname).toBe(`${shown}/window/1`);
  });

  it("asks; Discard closes the window and stays on the Counter", async () => {
    const { el, shown, window } = await customItemTyped();

    await pressBack(el);

    await expect.poll(unsavedQuestion).toBeDefined();
    emit(unsavedQuestion()!, "wt-unsaved-choice", { decision: "discard" });
    await expect.poll(() => window.isConnected).toBe(false);
    expect((await settled()).pathname).toBe(shown);
    expect(counter(el)).not.toBeNull();
  });
});

describe("till-app: Back over a phone's seating window with a name typed", () => {
  async function seatingTyped(): Promise<{ el: TillApp; shown: string; seating: Element }> {
    const { el } = await onPhone("floor");
    const { pathname: shown } = await settled();
    floor(el)!.shadowRoot!.querySelector<HTMLElement>("[data-table=t9]")!.click();
    await flush(el, 6);
    const seating = floor(el)!.shadowRoot!.querySelector("till-seat-dialog")!;
    await expect.poll(() => location.pathname).toBe(`${shown}/window/1`);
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
    emit(unsavedQuestion()!, "wt-unsaved-choice", { decision: "keep" });
    await flush(el, 6);
    expect(seating.isConnected).toBe(true);
    expect((await settled()).pathname).toBe(`${shown}/window/1`);
  });

  it("asks; Discard closes the window and stays on the floor", async () => {
    const { el, shown, seating } = await seatingTyped();

    await pressBack(el);

    await expect.poll(unsavedQuestion).toBeDefined();
    emit(unsavedQuestion()!, "wt-unsaved-choice", { decision: "discard" });
    await expect.poll(() => seating.isConnected).toBe(false);
    expect((await settled()).pathname).toBe(shown);
  });
});

describe("till-app: Back on a phone's floor under a window that cannot be dismissed", () => {
  it("leaves the window, the floor and the window's step as they are", async () => {
    const { el } = await onPhone("floor");
    const { pathname: shown } = await settled();
    const stuck = document.createElement("wt-dialog");
    stuck.dismissible = false;
    document.body.append(stuck);
    onTestFinished(() => stuck.remove());
    stuck.open = true;
    await stuck.updateComplete;
    await expect.poll(() => location.pathname).toBe(`${shown}/window/1`);

    history.back();
    await flush(el, 6);

    expect(stuck.open).toBe(true);
    expect((await settled()).pathname).toBe(`${shown}/window/1`);
    expect(floor(el)).not.toBeNull();
  });
});
