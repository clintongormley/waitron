import { commands, page, userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WtFloorMap } from "@waitron/ui";
import { formatElapsedAgo } from "@waitron/shared";
import {
  cleanupWidgets,
  mountWidget,
  toggleFloorView,
  floorRoomControls,
} from "../widgets/test-helpers.js";
import { mapTables } from "../state/floor-map.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { en, es } from "../i18n/strings.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import "./till-floor-screen.js";
import "../widgets/till-shell.js";
import type { FloorZone, TableParty, TableState, TableToday } from "../api/floor-api.js";

function zone(over: Partial<FloorZone> = {}): FloorZone {
  return {
    id: "z1",
    name: "Comedor",
    displayOrder: 0,
    active: true,
    closesAt: null,
    closed: false,
    hasPlan: false,
    layoutSetName: null,
    layoutDue: null,
    serviceMode: "table_tab",
    ...over,
  };
}

function table(over: Partial<TableState> = {}): TableState {
  return {
    id: "t1",
    label: "1",
    zoneId: "z1",
    state: "free",
    condition: "free",
    hasOpenTab: false,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: null,
    signals: [],
    party: null,
    shortName: over.label ?? "1",
    ...over,
  };
}

function placed(id: string, over: Partial<TableState> = {}): TableState {
  return table({
    id,
    label: id.slice(1),

    ...over,
  });
}

/** A table on today's plan, placed at grid square (2, 3). */
function today(over: Partial<TableToday> = {}): TableToday {
  return {
    placement: { x: 2, y: 3, width: 2, height: 2, shape: "round", rotation: 0 },
    seats: 4,
    fixed: false,
    takenOff: false,
    joinId: null,
    joinSeats: null,
    zoneRevision: 0,
    ...over,
  };
}

function planned(id: string, over: Partial<TableState> = {}): TableState {
  return table({ id, label: id.slice(1), today: today(), ...over });
}

const seated = { state: "open-tab" as const, condition: "held" as const, hasOpenTab: true };

const guests: TableParty = {
  id: "p1",
  kitchenNote: { scope: { partyId: "p1" }, note: null, revision: 0, ownerRevision: 1 },
  revision: 1,
  guestCount: 2,
  state: "open",
  name: null,
  displayName: "1",
  openingBillId: null,
  outstanding: "0.00",
  billCount: 1,
  tableIds: ["t1"],
  unsentDrafts: [],
  reminder: null,
};

const mount = (over: Partial<TillFloorScreen> = {}) =>
  mountWidget<TillFloorScreen>("till-floor-screen", {
    zones: [zone()],
    tables: [planned("t1")],
    ...over,
  }).then(({ el }) => el);

function mapOf(el: TillFloorScreen): WtFloorMap {
  return el.shadowRoot!.querySelector<WtFloorMap>("wt-floor-map")!;
}

async function tap(el: TillFloorScreen, tableId: string): Promise<void> {
  mapOf(el).dispatchEvent(
    new CustomEvent("wt-table-tap", { detail: { tableId }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

function captureOpenTable(el: TillFloorScreen): { detail?: unknown } {
  const seen: { detail?: unknown } = {};
  el.addEventListener("open-table", (event) => {
    seen.detail = (event as CustomEvent).detail;
  });
  return seen;
}

async function holdAndRelease(selector: string): Promise<void> {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    await commands.mouseDownOn(selector);
    await vi.advanceTimersByTimeAsync(600);
    await commands.mouseUp();
  } finally {
    vi.useRealTimers();
  }
}

async function click(el: TillFloorScreen, selector: string): Promise<void> {
  el.shadowRoot!.querySelector<HTMLElement>(selector)!.click();
  await el.updateComplete;
}

afterEach(cleanupWidgets);

function swipePointer(target: EventTarget, type: string, x: number, y: number, id = 1): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      pointerId: id,
      pointerType: "touch",
      clientX: x,
      clientY: y,
    }),
  );
}

it("slides a fitted background with travel, pages in chooser order and goes round from the last room to the first", async () => {
  const el = await mount({
    selectedZoneId: "z1",
    zones: [
      zone({ id: "z2", name: "Patio", displayOrder: 1 }),
      zone(),
      zone({ id: "counter", name: "Counter", displayOrder: 0, serviceMode: "prepay" }),
    ],
    tables: [planned("t1"), planned("t2", { zoneId: "z2" })],
  });
  const map = mapOf(el);
  const background = map.shadowRoot!.querySelector('[role="group"]')!;
  const left = background.getBoundingClientRect().left;
  swipePointer(background, "pointerdown", 160, 20);
  swipePointer(window, "pointermove", 80, 20);
  expect(background.getBoundingClientRect().left).toBeCloseTo(left - 80);
  const preview = () =>
    map.shadowRoot!.querySelector<WtFloorMap>("[data-swipe-preview] wt-floor-map");
  await vi.waitFor(() => expect(preview()?.tableOpener("t2")).toBeTruthy());
  expect(preview()!.closest("[inert]")).toBeTruthy();
  expect(getComputedStyle(preview()!).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  swipePointer(window, "pointerup", 80, 20);
  await el.updateComplete;
  expect(map.fitKey).toBe("z2");
  expect(mapOf(el)).toBe(map);
  await map.updateComplete;
  const entrance = map.shadowRoot!.querySelector(".map-content")!.getAnimations()[0]!;
  expect((entrance.effect as KeyframeEffect).getKeyframes()[0]?.transform).toBe(
    `translateX(${map.clientWidth - 80}px)`,
  );
  expect(preview()?.tables.map(({ id }) => id)).toEqual(["t1"]);
  expect(preview()!.closest("[data-preview-previous]")).toBeTruthy();
  await entrance.finished;
  await vi.waitFor(() => expect(preview()).toBeNull());
  expect(el.shadowRoot!.querySelectorAll("[data-zone-dot]")).toHaveLength(2);
  expect(
    el.shadowRoot!.querySelector("[data-zone-dot][data-current]")?.nextElementSibling,
  ).toBeNull();
  swipePointer(background, "pointerdown", 160, 20);
  swipePointer(window, "pointermove", 80, 20);
  swipePointer(window, "pointerup", 80, 20);
  await el.updateComplete;
  expect(map.fitKey).toBe("z1");
});

it("gives the phone map top space and fills both paging dots", async () => {
  const previous = { width: innerWidth, height: innerHeight };
  try {
    await page.viewport(390, 844);
    const { el: shell } = await mountWidget<HTMLElementTagNameMap["till-shell"]>("till-shell", {
      activeScreen: "floor",
    });
    const el = await mount({
      useFloorFooter: true,
      selectedZoneId: "z1",
      zones: [zone(), zone({ id: "z2", name: "Patio" })],
      tables: [
        planned("t1"),
        planned("t2", {
          zoneId: "z2",
          signals: [{ kind: "bill_requested", requestedAt: "2026-10-10T12:00:00Z" }],
        }),
      ],
    });
    shell.append(el);
    const controls = shell.shadowRoot!;
    await vi.waitFor(() => expect(controls.querySelector("[data-floor-other-zone]")).toBeTruthy());
    const strip = controls.querySelector("[data-floor-other-zone]")!.getBoundingClientRect();
    const dots = (controls.querySelector(".floor-zone-dots") ??
      el.shadowRoot!.querySelector(".floor-zone-dots"))!.getBoundingClientRect();
    expect(dots.top).toBeGreaterThanOrEqual(strip.bottom);
    const root = el.shadowRoot!;
    const area = root.querySelector(".screen")!.getBoundingClientRect();
    const map = mapOf(el).getBoundingClientRect();
    expect(map.top - area.top).toBeCloseTo(map.left - area.left);
    expect(map.top).toBeGreaterThan(area.top);
    expect(map.bottom).toBeLessThanOrEqual(strip.top);
    const [active, inactive] = controls.querySelectorAll<HTMLElement>("[data-zone-dot]");
    active!.style.color = "var(--wt-color-text)";
    expect(getComputedStyle(active!).backgroundColor).toBe(getComputedStyle(active!).color);
    expect(getComputedStyle(inactive!).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    const hints = [...mapOf(el).shadowRoot!.querySelectorAll('[part="page-hint"]')];
    expect(hints.map((hint) => hint.querySelector("wt-icon")?.getAttribute("name"))).toEqual([
      "chevron-left",
      "chevron-right",
    ]);
    expect(hints.every((hint) => hint.checkVisibility())).toBe(true);
    expect(hints.map((hint) => hint.getAttribute("aria-label"))).toEqual([
      "Previous: Patio",
      "Next: Patio",
    ]);
  } finally {
    await page.viewport(previous.width, previous.height);
  }
});

it("keeps the phone's swipe hint clear of a wide row of tables", async () => {
  const previous = { width: innerWidth, height: innerHeight };
  try {
    await page.viewport(390, 844);
    const el = await mount({
      useFloorFooter: true,
      selectedZoneId: "z1",
      zones: [zone(), zone({ id: "z2", name: "Patio" })],
      tables: [
        planned("t1"),
        planned("t2", { today: today({ placement: { ...today().placement!, x: 70 } }) }),
        planned("t3", { zoneId: "z2" }),
      ],
    });
    const map = mapOf(el);
    await vi.waitFor(() => expect(map.tableOpener("t2")).toBeTruthy());
    const arrow = map.shadowRoot!.querySelector("[data-page-next]")!;
    const hint = arrow.querySelector("wt-icon")!;
    expect(hint.checkVisibility()).toBe(true);
    const shape = map.shadowRoot!.querySelector('[data-table-id="t2"] [part="shape"]')!;
    const bar = hint.getBoundingClientRect();
    const table = shape.getBoundingClientRect();
    expect(arrow.getBoundingClientRect().left).toBeGreaterThanOrEqual(table.right);
    expect(bar.left - table.right).toBeGreaterThanOrEqual(30);
    expect(bar.left - table.right).toBeLessThanOrEqual(34);
    expect(bar.bottom).toBeGreaterThan(table.top);
    expect(bar.top).toBeLessThan(table.bottom);
    el.zones = [zone()];
    await el.updateComplete;
    await map.updateComplete;
    expect(map.shadowRoot!.querySelector("[data-page-next]")).toBeNull();
    expect(shape.getBoundingClientRect().right).toBeGreaterThan(table.right);
  } finally {
    await page.viewport(previous.width, previous.height);
  }
});

it.each(["en-GB", "es-ES"])("keeps a collection age on a narrow %s Floor map", async (locale) => {
  const before = currentLocale();
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  setLocale(locale);
  try {
    await page.viewport(390, 700);
    const now = Date.parse("2026-12-02T13:09:00Z");
    const oldestReadyAt = "2026-12-02T13:00:00Z";
    const small = planned("t1", {
      today: today({
        placement: { x: 5, y: 7, width: 2.7, height: 2, shape: "rect", rotation: 0 },
      }),
      signals: [
        {
          kind: "ready",
          byStation: [
            {
              stationId: "bar",
              stationName: "Bar",
              count: 1,
              oldestReadyAt,
              readyWarningAfterMinutes: 3,
            },
          ],
        },
      ],
    });
    const far = planned("t2", {
      today: today({ placement: { x: 25, y: 7, width: 2, height: 2, shape: "rect", rotation: 0 } }),
    });
    const { el: map } = await mountWidget<WtFloorMap>("wt-floor-map", { compact: true });
    map.style.cssText = "width: 260px; height: 340px; font: 20px monospace";
    map.tables = mapTables([small, far], now);
    await map.updateComplete;
    const target = () => map.shadowRoot!.querySelector<HTMLButtonElement>('[data-table-id="t1"]');
    await vi.waitFor(() => expect(target()).not.toBeNull());
    const bounds = target()!.getBoundingClientRect();
    map.shadowRoot!.querySelector('[role="group"]')!.dispatchEvent(
      new WheelEvent("wheel", {
        ctrlKey: true,
        deltaY: -100 * Math.log2(2.2),
        clientX: bounds.left + bounds.width / 2,
        clientY: bounds.top + bounds.height / 2,
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    await map.updateComplete;
    const button = target()!;
    expect(button.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      map.getBoundingClientRect().left,
    );
    expect(button.querySelector('[part="cue"]')?.textContent?.trim()).toBe("Bar 9′");
    expect(button.getAttribute("aria-label")).toContain(
      formatElapsedAgo(Date.parse(oldestReadyAt), now, locale),
    );
  } finally {
    setLocale(before);
    await page.viewport(viewport.width, viewport.height);
  }
});

describe("till-floor-screen on the new map", () => {
  it("A669 names the allergy mark in the floor's language and removes it after a new read", async () => {
    const previous = currentLocale();
    try {
      for (const [locale, words] of [
        ["en", en],
        ["es", es],
      ] as const) {
        setLocale(locale!);
        const el = await mount({
          tables: [planned("t1", { ...seated, party: guests, hasAllergy: true })],
        });
        const map = mapOf(el);
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        await map.updateComplete;
        const button = map.shadowRoot!.querySelector('[data-table-id="t1"]')!;
        expect(button.getAttribute("aria-label")).toBe(
          `1, ${words["floor.status_seated"]}, ${words["floor.nothing_needed"]}, ${words["floor.allergy"]}`,
        );
        expect(button.querySelector('[part="allergy"]')?.textContent).toBe("!");
        el.tables = [planned("t1", seated)];
        await el.updateComplete;
        await map.updateComplete;
        expect(map.shadowRoot!.querySelector('[part="allergy"]')).toBeNull();
        cleanupWidgets();
      }
    } finally {
      setLocale(previous);
    }
  });

  it("draws a planned zone on the new map, not the old canvas", async () => {
    const t1 = planned("t1");
    const el = await mount({ tables: [t1] });
    const map = mapOf(el);
    expect(map).not.toBeNull();
    expect(el.shadowRoot!.querySelector("wt-floor-canvas")).toBeNull();
    expect(map.tables).toEqual(mapTables([t1], 0));
    expect(map.fitKey).toBe("z1");
    expect(map.copy.label).toBe("Tables");
  });

  it("hands the map the screen's reduced-motion setting, unset by default", async () => {
    expect(mapOf(await mount()).reducedMotion).toBeUndefined();
    cleanupWidgets();
    const el = await mount({ reducedMotion: true });
    expect(mapOf(el).reducedMotion).toBe(true);
    el.reducedMotion = false;
    await el.updateComplete;
    expect(mapOf(el).reducedMotion).toBe(false);
  });

  it("never draws the old canvas, even for a zone with no today's rows", async () => {
    const el = await mount({ tables: [placed("t1")] });
    expect(el.shadowRoot!.querySelector("wt-floor-canvas")).toBeNull();
    expect(el.shadowRoot!.querySelector("wt-floor-map")).toBeNull();
    expect(el.shadowRoot!.querySelector('.grid [data-table="t1"]')).not.toBeNull();
    await toggleFloorView(el);
    expect(mapOf(el)).not.toBeNull();
    expect(mapOf(el).tables).toEqual([]);
    expect(el.shadowRoot!.querySelector('[data-tray-table="t1"]')).not.toBeNull();
  });

  it("a tap on a free table asks for its guests, and goes no further", async () => {
    const el = await mount({ canChangeToday: true });
    const outside = vi.fn();
    el.addEventListener("wt-table-tap", outside);
    await tap(el, "t1");
    const dialog = el.shadowRoot!.querySelector<HTMLElement & { tableLabel: string }>(
      "till-seat-dialog",
    );
    expect(dialog?.tableLabel).toBe("1");
    expect(outside).not.toHaveBeenCalled();
  });

  it("a tap on a seated table opens its order", async () => {
    const el = await mount({ tables: [planned("t1", seated)] });
    const seen = captureOpenTable(el);
    await tap(el, "t1");
    expect(seen.detail).toEqual({ tableId: "t1", seated: true });
  });

  it("Open the order in the menu uses the same draft choice as a narrow Map tap", async () => {
    const el = await mount({
      tables: [planned("t1", { ...seated, party: guests })],
      useFloorFooter: true,
    });
    const seen = captureOpenTable(el);
    await tap(el, "t1");
    expect(seen.detail).toEqual({ tableId: "t1", seated: true, draft: true });
    seen.detail = undefined;
    mapOf(el).dispatchEvent(new CustomEvent("wt-table-details", { detail: { tableId: "t1" } }));
    const action = page.getByRole("button", { name: "Open the order", exact: true });
    await expect.element(action, { timeout: 2000 }).toBeVisible();
    await action.click();
    expect(seen.detail).toEqual({ tableId: "t1", seated: true, draft: true });
  });

  it("a tap on a table needing clearing offers Mark cleared", async () => {
    const el = await mount({ tables: [planned("t1", { condition: "needs_clearing" })] });
    await tap(el, "t1");
    expect(el.shadowRoot!.querySelector("[data-clear-dialog]")).not.toBeNull();
  });

  it("a slow press on Mark cleared in the clearing prompt still clears the table", async () => {
    const el = await mount({ tables: [planned("t1", { condition: "needs_clearing" })] });
    const cleared = vi.fn();
    el.addEventListener("mark-cleared", cleared);
    await tap(el, "t1");
    await holdAndRelease("[data-clear-dialog] [data-mark-cleared]");
    expect(cleared.mock.calls.map(([event]) => event.detail)).toEqual([{ tableId: "t1" }]);
    expect(el.shadowRoot!.querySelector("till-table-details-sheet")).toBeNull();
  });

  it("a held Mark cleared button on a waiting card opens the table menu", async () => {
    const el = await mount({ tables: [table({ condition: "needs_clearing" })] });
    const cleared = vi.fn();
    el.addEventListener("mark-cleared", cleared);
    await holdAndRelease("[data-table] [data-mark-cleared]");
    const menu = page.getByRole("dialog", { name: "1", exact: true });
    await expect.element(menu, { timeout: 2000 }).toBeVisible();
    expect(cleared).not.toHaveBeenCalled();
  });

  it("returns focus to the same table after the List cards change order", async () => {
    const first = table();
    const second = placed("t2");
    const el = await mount({ tables: [first, second] });
    const tableButton = el.shadowRoot!.querySelector<HTMLButtonElement>('[data-table="t1"]')!;
    tableButton.focus();
    await userEvent.keyboard("{Shift>}{F10}{/Shift}");
    await expect
      .element(page.getByRole("dialog", { name: "1", exact: true }), { timeout: 2000 })
      .toBeVisible();
    el.tables = [second, first];
    await el.updateComplete;
    await userEvent.keyboard("{Escape}");
    await expect
      .poll(() => el.shadowRoot!.activeElement?.getAttribute("data-floor-table"), { timeout: 2000 })
      .toBe("t1");
  });

  it("opens the tray table's draft from the menu on narrow Floor", async () => {
    const el = await mount({
      tables: [planned("t2"), table({ ...seated, party: guests })],
      useFloorFooter: true,
    });
    const seen = captureOpenTable(el);
    await holdAndRelease('[data-tray-table="t1"]');
    const sheet = el.shadowRoot!.querySelector("till-table-details-sheet")!;
    const menu = sheet.shadowRoot!.querySelector("wt-row-actions")!;
    await vi.waitFor(() => expect(menu.shadowRoot!.querySelector(":popover-open")).not.toBeNull());
    await userEvent.click(sheet.shadowRoot!.querySelector<HTMLElement>(".table-menu-primary")!);
    expect(seen.detail).toEqual({ tableId: "t1", seated: true, draft: true });
  });

  it("offers seating from the map and shows that the zone is closed", async () => {
    const el = await mount({
      zones: [zone({ closed: true, closesAt: "22:00" })],
      canChangeToday: true,
    });
    const opened = captureOpenTable(el);
    await tap(el, "t1");
    expect(el.shadowRoot!.querySelector("till-seat-dialog")?.tableLabel).toBe("1");
    const status = el.shadowRoot!.querySelector<HTMLElement>("[data-zone-control]")!;
    expect(status.textContent).toContain("Comedor is closed now.");
    status.parentElement!.style.fontSize = "19px";
    el.style.setProperty("--wt-font-size-sm", "13px");
    expect(getComputedStyle(status).fontSize).toBe("19px");
    expect(opened.detail).toBeUndefined();
  });

  it("a tap naming a table the floor no longer has does nothing", async () => {
    const el = await mount();
    const seen = captureOpenTable(el);
    await tap(el, "gone");
    expect(el.shadowRoot!.querySelector("till-seat-dialog")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-clear-dialog]")).toBeNull();
    expect(seen.detail).toBeUndefined();
  });

  it("leaves taken-off tables and free spares out of the map and the list", async () => {
    const el = await mount({
      tables: [
        planned("t1"),
        planned("t2", { today: today({ placement: null }) }),
        planned("t3", { today: today({ placement: null, takenOff: true }) }),
      ],
    });
    expect(mapOf(el).tables.map((t) => t.id)).toEqual(["t1"]);
    expect(el.shadowRoot!.querySelector("[data-tray-table]")).toBeNull();
    await toggleFloorView(el);
    const listed = [...el.shadowRoot!.querySelectorAll("[data-table]")].map((card) =>
      card.getAttribute("data-table"),
    );
    expect(listed).toEqual(["t1"]);
  });

  it("puts a seated table with no place under the map, and in the list", async () => {
    const el = await mount({
      tables: [planned("t1"), planned("t4", { ...seated, today: today({ placement: null }) })],
    });
    expect(mapOf(el).tables.map((t) => t.id)).toEqual(["t1"]);
    expect(el.shadowRoot!.querySelector("[data-tray-table=t4]")).not.toBeNull();
    await toggleFloorView(el);
    expect(el.shadowRoot!.querySelector("[data-table=t4]")).not.toBeNull();
  });

  it("names a forgotten unplaced table's marker Forgotten in the tray", async () => {
    const el = await mount({
      tables: [
        planned("t1"),
        planned("t4", { ...seated, timingBand: "forgotten", today: today({ placement: null }) }),
      ],
    });
    const token = el.shadowRoot!.querySelector<HTMLElement>("[data-tray-table=t4] wt-table-token")!;
    await (token as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    const marker = token.shadowRoot!.querySelector("[data-forgotten]")!;
    expect(marker.getAttribute("role")).toBe("img");
    expect(marker.getAttribute("aria-label")).toBe("Forgotten");
    expect(marker.hasAttribute("aria-hidden")).toBe(false);
  });

  it("keeps a held taken-off table reachable under the map and in the list", async () => {
    const el = await mount({
      tables: [planned("t1"), planned("t5", { ...seated, today: today({ takenOff: true }) })],
    });
    expect(mapOf(el).tables.map((t) => t.id)).toEqual(["t1"]);
    expect(el.shadowRoot!.querySelector("[data-tray-table=t5]")).not.toBeNull();
    await toggleFloorView(el);
    expect(el.shadowRoot!.querySelector("[data-table=t5]")).not.toBeNull();
  });

  it("lists a never-planned table of a planned zone", async () => {
    const el = await mount({ tables: [planned("t1"), table({ id: "t7", label: "7" })] });
    expect(el.shadowRoot!.querySelector("[data-tray-table=t7]")).not.toBeNull();
    await toggleFloorView(el);
    expect(el.shadowRoot!.querySelector("[data-table=t7]")).not.toBeNull();
  });

  it("shows today's seats on a planned table's card", async () => {
    const el = await mount({ tables: [planned("t1", { today: today({ seats: 6 }) })] });
    await toggleFloorView(el);
    expect(el.shadowRoot!.querySelector("[data-table=t1] .capacity")?.textContent?.trim()).toBe(
      "6 pax",
    );
  });

  it("shows today's seats on a planned card needing clearing", async () => {
    const el = await mount({
      tables: [planned("t1", { condition: "needs_clearing", today: today({ seats: 6 }) })],
    });
    await toggleFloorView(el);
    expect(el.shadowRoot!.querySelector("[data-table=t1] .capacity")?.textContent?.trim()).toBe(
      "6 pax",
    );
  });

  it("offers no Edit plan, and a tray table tapped opens it", async () => {
    const el = await mount({
      tables: [planned("t1"), planned("t4", { ...seated, today: today({ placement: null }) })],
    });
    expect("canEdit" in el).toBe(false);
    expect(el.shadowRoot!.querySelector("[data-edit-toggle]")).toBeNull();
    const seen = captureOpenTable(el);
    await click(el, "[data-tray-table=t4]");
    expect(seen.detail).toEqual({ tableId: "t4", seated: true });
  });

  it("gives the map the active zone as its fitKey", async () => {
    const el = await mount({
      zones: [zone(), zone({ id: "z2", name: "Terraza", displayOrder: 1 })],
      tables: [planned("t1"), planned("t2", { zoneId: "z2" })],
    });
    (await floorRoomControls(el)).querySelector<HTMLElement>('[data-floor-zone="z2"]')!.click();
    await el.updateComplete;
    expect(mapOf(el).fitKey).toBe("z2");
    expect(mapOf(el).tables.map((t) => t.id)).toEqual(["t2"]);
  });

  it("fits a newly chosen zone to its own tables", async () => {
    const far = today({
      placement: { x: 80, y: 60, width: 2, height: 2, shape: "round", rotation: 0 },
    });
    const el = await mount({
      zones: [zone(), zone({ id: "z2", name: "Terraza", displayOrder: 1 })],
      tables: [planned("t1"), planned("t2", { zoneId: "z2", today: far })],
    });
    const map = mapOf(el);
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    await map.updateComplete;
    (await floorRoomControls(el)).querySelector<HTMLElement>('[data-floor-zone="z2"]')!.click();
    await el.updateComplete;
    expect(mapOf(el)).toBe(map);
    // Long enough for a second update to land, so a fit run one update early shows as misplaced.
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    await el.updateComplete;
    await map.updateComplete;
    const box = map.getBoundingClientRect();
    const drawn = map.shadowRoot!.querySelector<HTMLElement>('[data-table-id="t2"]')!;
    const rect = drawn.getBoundingClientRect();
    const centre = (r: DOMRect) => [r.left + r.width / 2, r.top + r.height / 2];
    const [cx, cy] = centre(rect);
    const [bx, by] = centre(box);
    expect(Math.abs(cx! - bx!)).toBeLessThan(1);
    expect(Math.abs(cy! - by!)).toBeLessThan(1);
  });

  it("a redraw that changes neither the tables nor the language hands the map what it had", async () => {
    const el = await mount({ tables: [planned("t1", seated)] });
    const { tables, copy } = mapOf(el);

    mapOf(el).dispatchEvent(
      new CustomEvent("wt-table-details", {
        detail: { tableId: "t1" },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("till-table-details-sheet")).not.toBeNull();
    expect(mapOf(el).tables).toBe(tables);
    expect(mapOf(el).copy).toBe(copy);

    el.tables = [planned("t1", seated)];
    await el.updateComplete;
    expect(mapOf(el).tables).not.toBe(tables);
    expect(mapOf(el).copy).toBe(copy);

    const was = currentLocale();
    try {
      setLocale(was === "es" ? "en" : "es");
      el.requestUpdate();
      await el.updateComplete;
      expect(mapOf(el).copy).not.toBe(copy);
      expect(mapOf(el).copy).not.toEqual(copy);
    } finally {
      setLocale(was);
    }
  });

  it("opens on the list when a planned zone has nothing placed", async () => {
    const el = await mount({
      tables: [planned("t4", { ...seated, today: today({ placement: null }) })],
    });
    expect(el.shadowRoot!.querySelector("wt-floor-map")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-table=t4]")).not.toBeNull();
  });
});

for (const [width, height] of [
  [30, 4],
  [4, 30],
]) {
  it(`centres the full table in a ${width} by ${height} zone`, async () => {
    const el = await mount({
      tables: [
        planned("t1", {
          today: today({
            placement: { x: 0, y: 0, width: width!, height: height!, shape: "rect", rotation: 0 },
          }),
        }),
      ],
    });
    // Tall enough that the centred table is clear of the Key.
    el.style.height = "600px";
    const map = mapOf(el);
    await vi.waitFor(() => {
      const area = map.getBoundingClientRect();
      const drawn = map.tableOpener("t1")!.getBoundingClientRect();
      expect(drawn.width).toBeGreaterThan(0);
      expect(drawn.width / drawn.height).toBeCloseTo(width! / height!, 2);
      expect(drawn.left - area.left).toBeCloseTo(area.right - drawn.right, 1);
      expect(drawn.top - area.top).toBeCloseTo(area.bottom - drawn.bottom, 1);
      expect(drawn.left).toBeGreaterThan(area.left);
      expect(drawn.top).toBeGreaterThan(area.top);
    });
  });
}

for (const theme of ["light", "dark"] as const) {
  it(`paints the list's Bill requested chip purple in ${theme}`, async () => {
    const { el, host } = await mountWidget<TillFloorScreen>(
      "till-floor-screen",
      {
        zones: [zone()],
        tables: [
          planned("t1", {
            signals: [{ kind: "bill_requested", requestedAt: "2026-10-10T12:00:00Z" }],
          }),
        ],
      },
      theme,
    );
    await toggleFloorView(el);
    const chip = el.shadowRoot!.querySelector("[data-chip='bill-requested']")!;
    const control = document.createElement("span");
    control.style.backgroundColor = "var(--wt-color-table-bill)";
    host.appendChild(control);
    expect(getComputedStyle(chip).backgroundColor).toBe(getComputedStyle(control).backgroundColor);
    control.style.color = "var(--wt-color-on-table-bill)";
    expect(getComputedStyle(chip).color).toBe(getComputedStyle(control).color);
  });
}

it("keeps a map wide and usable on a phone held sideways", async () => {
  const previous = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(844, 390);
    const el = await mount();
    const map = mapOf(el);
    const tapSize = parseFloat(getComputedStyle(map).getPropertyValue("--wt-tap-min"));
    const box = map.getBoundingClientRect();
    expect(box.height).toBeGreaterThanOrEqual(tapSize * 3);
    expect(box.width).toBeGreaterThan(box.height);
  } finally {
    await page.viewport(previous.width, previous.height);
  }
});

for (const locale of ["en", "es"])
  for (const seats of [6, 1, null]) {
    it(`shows seat capacity ${seats} without preselecting a guest count in ${locale}`, async () => {
      const previous = currentLocale();
      try {
        setLocale(locale);
        const el = await mount({
          tables: [planned("t1", { today: today({ seats }) })],
          canChangeToday: true,
        });
        await tap(el, "t1");
        const dialog = el.shadowRoot!.querySelector("till-seat-dialog")!;
        await dialog.updateComplete;
        const capacity =
          seats === null
            ? ""
            : ` · ${seats === 1 ? t("floor.seats_one") : t("floor.seats").replace("{n}", String(seats))}`;
        expect(dialog.renderRoot.querySelector("wt-top-bar")?.subtitle).toBe(`Comedor${capacity}`);
        expect(
          dialog.renderRoot.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-seat-confirm]")
            ?.disabled,
        ).toBe(true);
      } finally {
        setLocale(previous);
      }
    });
  }
