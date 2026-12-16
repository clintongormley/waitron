import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget, floorRoomControls } from "../widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { TillFloorScreen } from "./till-floor-screen.js";
import type { TillApi } from "../api/client.js";
import type { FloorZone, TableState, TableToday } from "../api/floor-api.js";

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

/** Defaults to a free, unstatused, UNPLACED table in zone z1, so the screen defaults to the LIST view. */
function today(): TableToday {
  return {
    placement: { x: 2, y: 3, width: 2, height: 2, shape: "round", rotation: 0 },
    seats: 4,
    fixed: false,
    takenOff: false,
    joinId: null,
    joinSeats: null,
    zoneRevision: 0,
  };
}

function table(over: Partial<TableState> & { enRoute?: number } = {}): TableState {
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

/** A seated table, as the server sends one: its party is what makes it `open-tab`. */
function openTab(over: Partial<TableState> & { enRoute?: number } = {}): TableState {
  const id = over.id ?? "t1";
  return table({
    state: "open-tab",
    condition: "held",
    hasOpenTab: true,
    party: {
      id: `party-${id}`,
      kitchenNote: {
        scope: { partyId: `party-${id}` },
        note: null,
        revision: 0,
        ownerRevision: 1,
      },
      revision: 1,
      guestCount: 2,
      state: "open",
      name: null,
      displayName: over.label ?? "1",
      openingBillId: null,
      billCount: 1,
      outstanding: over.tabTotal ?? "0.00",
      tableIds: [id],
      unsentDrafts: [],
      reminder: null,
    },
    ...over,
  });
}

const ready = (count: number): TableState["signals"][number] => ({
  kind: "ready",
  byStation: [
    {
      stationId: "kitchen",
      stationName: "Kitchen",
      count,
      oldestReadyAt: null,
      readyWarningAfterMinutes: 3,
    },
  ],
});
/** What the table's rows in Jobs say: the food to collect, or the row's words. */
const rowsOf = (el: TillFloorScreen, id = "t1") =>
  [...el.shadowRoot!.querySelectorAll<HTMLElement>(`.floor-job[data-job-table="${id}"]`)].map(
    (row) => [
      row.dataset.job,
      row
        .querySelector(".floor-job-detail, .floor-job-words")!
        .textContent!.replace(/\s+/g, " ")
        .trim(),
    ],
  );

function placed(id: string, over: Partial<TableState> = {}): TableState {
  return table({ id, today: today(), ...over });
}

async function mountFloor(
  opts: {
    api?: TillApi;
    zones?: FloorZone[];
    tables?: TableState[];
  } = {},
): Promise<TillFloorScreen> {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    zones: opts.zones ?? [zone()],
    tables: opts.tables ?? [table()],
    api: opts.api,
  });
  return el;
}

const mount = (over: Partial<TillFloorScreen> = {}) =>
  mountWidget<TillFloorScreen>("till-floor-screen", {
    zones: [zone()],
    tables: [table()],
    ...over,
  });

function captureOpenTable(el: TillFloorScreen): { detail?: unknown } {
  const seen: { detail?: unknown; event?: Event } = {};
  el.addEventListener("open-table", (event) => {
    seen.event = event;
    seen.detail = (event as CustomEvent).detail;
  });
  return seen;
}

const originalUrl = location.href;
afterEach(() => {
  cleanupWidgets();
  history.replaceState(null, "", originalUrl);
});

describe("till-floor-screen", () => {
  it("registers as a custom element", () => {
    expect(customElements.get("till-floor-screen")).toBe(TillFloorScreen);
  });

  it("groups tables by zone and shows occupancy + to-serve badges", async () => {
    const { el } = await mount({
      zones: [
        zone({ id: "z1", name: "Comedor" }),
        zone({ id: "z2", name: "Terrace", displayOrder: 1 }),
      ],
      tables: [
        openTab({
          id: "t1",
          label: "4",
          zoneId: "z1",
          tabLineCount: 3,
          tabTotal: "47.50",
          pendingToServe: 2,
        }),
      ],
    });
    // The zone name labels its tab; the open tab's gross total shows on the card.
    expect(el.shadowRoot!.textContent).toContain("Comedor");
    expect(el.shadowRoot!.textContent).toContain("47.50");
    // The "N still to serve" badge carries the pendingToServe count.
    expect(el.shadowRoot!.querySelector("[data-to-serve]")!.textContent).toContain("2");
    const toServe = el.shadowRoot!.querySelector("[data-to-serve]")!;
    expect(toServe.localName).toBe("wt-lozenge");
    expect((toServe as HTMLElement & { tone?: string }).tone).toBe("neutral");
  });

  it.each([
    ["en-GB", 1, "1 item"],
    ["en-GB", 2, "2 items"],
    ["es-ES", 1, "1 art."],
    ["es-ES", 2, "2 art."],
  ])("counts an open tab's items on its list card, in %s, for %i", async (locale, count, words) => {
    const previous = currentLocale();
    try {
      setLocale(locale);
      const { el } = await mount({
        tables: [openTab({ tabLineCount: count, tabTotal: "6.50" })],
      });
      expect(el.shadowRoot!.querySelector(".lines")?.textContent?.trim()).toBe(words);
    } finally {
      setLocale(previous);
    }
  });

  it.each([
    ["en-GB", 1, "1 ready"],
    ["en-GB", 2, "2 ready"],
    ["es-ES", 1, "1 listo"],
    ["es-ES", 2, "2 listos"],
  ])(
    "counts a table's ready dishes on its row to collect, in %s, for %i",
    async (locale, count, words) => {
      const previous = currentLocale();
      try {
        setLocale(locale);
        const { el } = await mount({
          tables: [openTab({ readyToServe: count, signals: [ready(count)] })],
        });
        expect(rowsOf(el)).toEqual([["ready", words]]);
      } finally {
        setLocale(previous);
      }
    },
  );

  it.each([0, 1, 50])(
    "shows the complete ready count ahead of the pending count, with an old dispatch count of %i",
    async (enRoute) => {
      const { el } = await mount({
        tables: [openTab({ pendingToServe: 3, readyToServe: 2, signals: [ready(2)], enRoute })],
      });
      expect(rowsOf(el)).toEqual([["ready", "2 ready"]]);
      expect(el.shadowRoot!.querySelector("[data-to-serve]")).toBeNull();
    },
  );

  it.each([0, 1, 50])(
    "shows the pending count and no row when nothing is ready, with an old dispatch count of %i",
    async (enRoute) => {
      const { el } = await mount({
        tables: [openTab({ pendingToServe: 3, readyToServe: 0, enRoute })],
      });
      expect(rowsOf(el)).toEqual([]);
      expect(el.shadowRoot!.querySelector("[data-to-serve]")!.textContent!.trim()).toBe(
        "3 to serve",
      );
    },
  );

  it("asks for the guest count when a free table is tapped, and seats it once that is given", async () => {
    const { el } = await mount({
      zones: [zone()],
      tables: [table({ id: "t1", state: "free", hasOpenTab: false })],
      canChangeToday: true,
    });
    const seen = captureOpenTable(el);
    el.shadowRoot!.querySelector<HTMLElement>('[data-table="t1"]')!.click();
    await el.updateComplete;
    expect(seen.detail).toBeUndefined();
    el.shadowRoot!.querySelector("till-seat-dialog")!.dispatchEvent(
      new CustomEvent("seat-confirm", {
        detail: { guestCount: null },
        bubbles: true,
        composed: true,
      }),
    );
    expect(seen.detail).toEqual({ tableId: "t1", seated: false, guestCount: null });
  });

  it.each([
    ["en-GB", "This device's profile doesn't allow that."],
    ["es-ES", "El perfil de este dispositivo no lo permite."],
  ])(
    "refuses to seat a free table on a device whose profile cannot take orders, in %s",
    async (locale, words) => {
      const previous = currentLocale();
      try {
        setLocale(locale);
        const { el } = await mount({
          zones: [zone()],
          tables: [table({ id: "t1", state: "free", hasOpenTab: false })],
          canChangeToday: false,
        });
        const seen = captureOpenTable(el);
        el.shadowRoot!.querySelector<HTMLElement>('[data-table="t1"]')!.click();
        await el.updateComplete;
        expect(el.shadowRoot!.querySelector("till-seat-dialog")).toBeNull();
        expect(seen.detail).toBeUndefined();
        const refusal = el.shadowRoot!.querySelector("[data-floor-refusal]");
        expect(refusal?.textContent?.trim()).toBe(words);
        expect(refusal?.querySelector("[role=alert]")?.textContent?.trim()).toBe(words);
      } finally {
        setLocale(previous);
      }
    },
  );

  it("forgets an earlier zone notice when it refuses to seat a free table for the device's profile", async () => {
    const { el } = await mount({ zones: [zone({ closed: true })], canChangeToday: false });
    el.shadowRoot!.querySelector<HTMLElement>("[data-table]")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-zone-closed]")).not.toBeNull();
    el.zones = [zone({ closed: false })];
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-table]")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-floor-refusal]")).not.toBeNull();
    el.zones = [zone({ closed: true })];
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-zone-closed]")).toBeNull();
  });

  it("closes an open Seat window when the device's profile stops taking orders", async () => {
    const { el } = await mount({
      zones: [zone()],
      tables: [table({ id: "t1", state: "free", hasOpenTab: false })],
      canChangeToday: true,
    });
    const seen = captureOpenTable(el);
    el.shadowRoot!.querySelector<HTMLElement>('[data-table="t1"]')!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("till-seat-dialog")).not.toBeNull();
    el.canChangeToday = false;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("till-seat-dialog")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-floor-refusal]")?.textContent?.trim()).toBe(
      "This device's profile doesn't allow that.",
    );
    expect(seen.detail).toBeUndefined();
  });

  it("does not seat from a Seat window confirmed after the device's profile stops taking orders", async () => {
    const { el } = await mount({
      zones: [zone()],
      tables: [table({ id: "t1", state: "free", hasOpenTab: false })],
      canChangeToday: true,
    });
    const seen = captureOpenTable(el);
    el.shadowRoot!.querySelector<HTMLElement>('[data-table="t1"]')!.click();
    await el.updateComplete;
    const dialog = el.shadowRoot!.querySelector("till-seat-dialog")!;
    // Before the screen's next update can close the window.
    el.canChangeToday = false;
    dialog.dispatchEvent(
      new CustomEvent("seat-confirm", {
        detail: { guestCount: 2 },
        bubbles: true,
        composed: true,
      }),
    );
    expect(seen.detail).toBeUndefined();
  });

  it("emits open-table with seated:true when an occupied table is tapped", async () => {
    const { el } = await mount({
      zones: [zone()],
      tables: [
        openTab({
          id: "t7",
          tabLineCount: 1,
          tabTotal: "9.00",
        }),
      ],
    });
    const seen = captureOpenTable(el);
    el.shadowRoot!.querySelector<HTMLElement>('[data-table="t7"]')!.click();
    expect(seen.detail).toEqual({ tableId: "t7", seated: true });
  });

  it("emits a composed, bubbling open-table event (it must reach the app)", async () => {
    const { el } = await mount({
      tables: [openTab()],
    });
    let captured: Event | undefined;
    el.addEventListener("open-table", (event) => (captured = event));
    el.shadowRoot!.querySelector<HTMLElement>('[data-table="t1"]')!.click();
    expect(captured).toBeInstanceOf(CustomEvent);
    expect(captured!.composed).toBe(true);
    expect(captured!.bubbles).toBe(true);
  });

  it("renders a free table as available, with no tab total and no to-serve badge", async () => {
    const { el } = await mount({
      tables: [
        table({ id: "t1", label: "5", state: "free", hasOpenTab: false, pendingToServe: 0 }),
      ],
    });
    const card = el.shadowRoot!.querySelector('[data-table="t1"]')!;
    expect(card.textContent).toContain(t("floor.free"));
    // A free table carries no open-tab total and no "to serve" badge.
    expect(el.shadowRoot!.querySelector("[data-to-serve]")).toBeNull();
  });

  it("renders a delivery-pending table with its pending-deliveries count", async () => {
    const { el } = await mount({
      tables: [
        table({
          id: "t2",
          label: "2",
          state: "delivery-pending",
          hasOpenTab: false,
          pendingDeliveries: 3,
        }),
      ],
    });
    expect(rowsOf(el, "t2")).toEqual([["delivery", "3 to deliver"]]);
  });

  it("draws no venue-made status chip, even if a read still carried one", async () => {
    const { el } = await mount({
      tables: [
        table({
          id: "t1",
          status: { id: "s1", label: "Reservada", color: "#8b5cf6" },
        } as unknown as TableState),
      ],
    });
    expect(el.shadowRoot!.querySelector('[data-table="t1"] [data-status]')).toBeNull();
  });

  it("shows a 'Reservada HH:MM' chip on the list card when the table has a next reservation", async () => {
    const { el } = await mount({
      tables: [
        table({
          id: "t1",
          nextReservation: { time: "20:30" },
        }),
      ],
    });
    const chip = el.shadowRoot!.querySelector('[data-table="t1"] [data-reserved]')!;
    expect(chip).not.toBeNull();
    expect(chip.textContent).toContain(t("floor.reserved"));
    expect(chip.textContent).toContain("20:30");
  });

  it("omits the reserved chip when the table has no next reservation", async () => {
    const { el } = await mount({
      tables: [table({ id: "t1", nextReservation: null })],
    });
    expect(el.shadowRoot!.querySelector('[data-table="t1"] [data-reserved]')).toBeNull();
  });

  it("keeps a free table off the jobs rows and in the free group", async () => {
    const { el } = await mount({ tables: [table({ timingBand: "fresh" })] });
    expect(rowsOf(el)).toEqual([]);
    const card = el.shadowRoot!.querySelector('[data-table="t1"]')!;
    expect(card.classList.contains("state-free")).toBe(true);
    expect(card.closest("wt-disclosure")!.heading).toBe("1 table free");
  });

  it.each([
    ["warm", "waiting", "Food on its way", "--wt-color-text-muted"],
    ["overdue", "overdue", "Late", "--wt-color-warning"],
    ["forgotten", "forgotten", "Forgotten", "--wt-color-danger"],
  ] as const)(
    "says a %s table's wait in words beside its colour, and moves nothing",
    async (timingBand, job, words, colour) => {
      const { el, host } = await mount({ tables: [openTab({ timingBand })], reducedMotion: false });
      expect(rowsOf(el)).toEqual([[job, words]]);
      expect(el.shadowRoot!.querySelector("[data-table]")).toBeNull();
      const row = el.shadowRoot!.querySelector<HTMLElement>(`[data-job="${job}"]`)!;
      const control = document.createElement("span");
      control.style.color = `var(${colour})`;
      host.append(control);
      expect(getComputedStyle(row).borderInlineStartColor).toBe(getComputedStyle(control).color);
      expect(row.getAnimations({ subtree: true })).toEqual([]);
    },
  );

  it("renders a table whose capacity is unknown without a pax count", async () => {
    const { el } = await mount({
      tables: [table({ id: "t1" })],
    });
    const card = el.shadowRoot!.querySelector('[data-table="t1"]')!;
    expect(card.querySelector(".capacity")).toBeNull();
  });

  it("uses the pax label for a one-seat table in Galician", async () => {
    const previous = currentLocale();
    setLocale("gl-ES");
    try {
      const { el } = await mount({
        tables: [table({ today: { ...today(), seats: 1 } })],
        viewMemory: { read: () => "list", remember: () => {} },
      });
      expect(el.shadowRoot!.querySelector('[data-table="t1"] .capacity')?.textContent).toBe(
        "1 pax",
      );
    } finally {
      setLocale(previous);
    }
  });

  it("orders the chooser rooms by displayOrder", async () => {
    const { el } = await mount({
      zones: [
        zone({ id: "z2", name: "Terraza", displayOrder: 1 }),
        zone({ id: "z1", name: "Comedor", displayOrder: 0 }),
      ],
      tables: [table({ id: "t1", zoneId: "z1" })],
    });
    const tabs = [...(await floorRoomControls(el)).querySelectorAll("[data-floor-zone]")].map(
      (tab) => tab.getAttribute("data-floor-zone"),
    );
    // Comedor (displayOrder 0) precedes Terraza (displayOrder 1) regardless of array order.
    expect(tabs).toEqual(["z1", "z2"]);
  });

  it("shows no zone-less choice when every table belongs to a zone", async () => {
    const { el } = await mount({
      zones: [zone({ id: "z1", name: "Comedor" })],
      tables: [table({ id: "t1", zoneId: "z1" })],
    });
    expect((await floorRoomControls(el)).querySelector('[data-floor-zone="none"]')).toBeNull();
  });

  it.each([
    ["ca-ES", "Aquesta zona no té taules"],
    ["ca-ES-valencia", "Esta zona no té taules"],
    ["gl-ES", "Esta zona non ten mesas"],
  ])("names an empty zone in %s", async (locale, emptyMessage) => {
    const previous = currentLocale();
    setLocale(locale);
    try {
      const { el } = await mount({ zones: [zone()], tables: [], tablesAnswered: true });
      expect(el.shadowRoot!.querySelector("[data-floor-no-tables]")?.textContent?.trim()).toBe(
        emptyMessage,
      );
    } finally {
      setLocale(previous);
    }
  });

  it("renders an empty floor without rooms or cards", async () => {
    const { el } = await mount({ zones: [], tables: [] });
    expect((await floorRoomControls(el)).querySelectorAll("[data-floor-zone]")).toHaveLength(0);
    expect(el.shadowRoot!.querySelectorAll("[data-table]")).toHaveLength(0);
  });
});

describe("till-floor-screen — map/list toggle and tray", () => {
  it("lists the active zone's UNPLACED tables in a tray in map view (placed stays on the canvas)", async () => {
    const el = await mountFloor({
      zones: [zone({ id: "z1" })],
      tables: [placed("t1", { zoneId: "z1" }), table({ id: "t9", label: "9", zoneId: "z1" })],
    });
    expect(el.shadowRoot!.querySelector('[data-tray-table="t9"]')).not.toBeNull();
    expect(el.shadowRoot!.querySelector('[data-tray-table="t1"]')).toBeNull();
  });

  it("opens a free tray table (asking for its guest count) when it is tapped", async () => {
    const el = await mountFloor({ tables: [placed("t1"), table({ id: "t9", label: "9" })] });
    el.canChangeToday = true;
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>('[data-tray-table="t9"]')!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("till-seat-dialog")!.tableLabel).toBe("9");
  });

  it("restores the zone after refresh and records a new zone selection", async () => {
    const url = new URL(location.href);
    url.pathname = "/app/tabs/floor/zone/z2";
    history.replaceState(null, "", url);
    const { el } = await mount({
      zones: [zone(), zone({ id: "z2", name: "Terrace" })],
      tables: [table(), table({ id: "t2", zoneId: "z2" })],
    });
    expect(el.shadowRoot!.querySelector('[data-table="t2"]')).not.toBeNull();
    expect(el.shadowRoot!.querySelector('[data-table="t1"]')).toBeNull();
    (await floorRoomControls(el)).querySelector<HTMLElement>('[data-floor-zone="z1"]')!.click();
    await el.updateComplete;
    expect(location.pathname).toBe("/app/tabs/floor/zone/z1");
    const back = new Promise<void>((resolve) =>
      window.addEventListener("popstate", () => resolve(), { once: true }),
    );
    history.back();
    await back;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector('[data-table="t2"]')).not.toBeNull();
  });
});

describe("closed floor zones", () => {
  it.each(["en-GB", "es-ES"])("offers seating in a closed zone in %s", async (locale) => {
    const previous = currentLocale();
    try {
      setLocale(locale);
      const { el } = await mount({
        zones: [
          zone({ name: "Terrace", closed: true }),
          zone({ id: "z2", name: "Room", displayOrder: 1 }),
        ],
        canChangeToday: true,
      });
      const open = vi.fn();
      el.addEventListener("open-table", open);
      expect(
        (await floorRoomControls(el))
          .querySelector("[data-floor-zone] wt-menu-row")!
          .getAttribute("label"),
      ).toBe(locale === "en-GB" ? "Terrace · Closed" : "Terrace · Cerrada");
      el.shadowRoot!.querySelector<HTMLElement>("[data-table]")!.click();
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("till-seat-dialog")).not.toBeNull();
      expect(open).not.toHaveBeenCalled();
    } finally {
      setLocale(previous);
    }
  });

  it("shows the closed notice, not the profile's refusal, on a device that cannot take orders", async () => {
    const { el } = await mount({ zones: [zone({ closed: true })], canChangeToday: false });
    el.shadowRoot!.querySelector<HTMLElement>("[data-table]")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-zone-closed]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-floor-refusal]")).toBeNull();
    expect(el.shadowRoot!.querySelector("till-seat-dialog")).toBeNull();
  });

  it("still resumes an occupied table in a closed zone", async () => {
    const { el } = await mount({
      zones: [zone({ closed: true })],
      tables: [openTab({ tabTotal: "12.00", tabLineCount: 1 })],
    });
    const seen = captureOpenTable(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-table]")!.click();
    await el.updateComplete;
    expect(seen.detail).toEqual({ tableId: "t1", seated: true });
    expect(el.shadowRoot!.querySelector("till-seat-dialog")).toBeNull();
  });

  it("keeps seating available when the zone reopens", async () => {
    const { el } = await mount({ zones: [zone({ closed: true })], canChangeToday: true });
    el.shadowRoot!.querySelector<HTMLElement>("[data-table]")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("till-seat-dialog")).not.toBeNull();
    el.zones = [zone({ closed: false })];
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-zone-closed]")).toBeNull();
    expect(el.shadowRoot!.querySelector("till-seat-dialog")).not.toBeNull();
  });
});

it("opens the first zone for an address with an empty zone segment", async () => {
  const url = new URL(location.href);
  url.pathname = "/app/tabs/floor/zone/~";
  history.replaceState(null, "", url);
  const { el } = await mount({
    zones: [zone(), zone({ id: "z2", name: "Terrace", displayOrder: 1 })],
    tables: [table(), table({ id: "t9", label: "9", zoneId: null })],
  });
  expect((await floorRoomControls(el)).querySelector('[data-floor-zone="none"]')).toBeNull();
  expect(
    (await floorRoomControls(el))
      .querySelector('[data-floor-zone="z1"]')!
      .getAttribute("aria-checked"),
  ).toBe("true");
  expect(el.shadowRoot!.querySelector('[data-table="t1"]')).not.toBeNull();
  expect(el.shadowRoot!.querySelector('[data-table="t9"]')).toBeNull();
  (await floorRoomControls(el)).querySelector<HTMLElement>('[data-floor-zone="z2"]')!.click();
  await el.updateComplete;
  expect(location.pathname).toBe("/app/tabs/floor/zone/z2");
});

describe("floor zones that seat no one", () => {
  it.each(["en-GB", "es-ES"])("refuses a free table in a prepay zone in %s", async (locale) => {
    const previous = currentLocale();
    try {
      setLocale(locale);
      const { el } = await mount({
        zones: [zone({ serviceMode: "prepay" })],
        canChangeToday: true,
      });
      const open = vi.fn();
      el.addEventListener("open-table", open);
      el.shadowRoot!.querySelector<HTMLElement>("[data-table]")!.click();
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("till-seat-dialog")).toBeNull();
      const notice = el.shadowRoot!.querySelector("[data-zone-no-seating]");
      expect(notice?.textContent?.trim()).toBe(
        locale === "en-GB"
          ? "That table is in an area that does not seat guests."
          : "Esa mesa está en una zona sin servicio de mesa.",
      );
      expect(notice?.getAttribute("role")).toBe("status");
      expect(open).not.toHaveBeenCalled();
    } finally {
      setLocale(previous);
    }
  });

  it("refuses a free table in a zone with no service mode", async () => {
    const { el } = await mount({ zones: [zone({ serviceMode: null })], canChangeToday: true });
    el.shadowRoot!.querySelector<HTMLElement>("[data-table]")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("till-seat-dialog")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-zone-no-seating]")).not.toBeNull();
  });

  it.each([
    ["a prepay zone", "prepay"],
    ["a zone with no service mode", null],
  ] as const)(
    "shows the notice for %s, not the profile's refusal, on a device that cannot take orders",
    async (_, serviceMode) => {
      const { el } = await mount({ zones: [zone({ serviceMode })], canChangeToday: false });
      el.shadowRoot!.querySelector<HTMLElement>("[data-table]")!.click();
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("[data-zone-no-seating]")).not.toBeNull();
      expect(el.shadowRoot!.querySelector("[data-floor-refusal]")).toBeNull();
      expect(el.shadowRoot!.querySelector("till-seat-dialog")).toBeNull();
    },
  );

  it("still resumes a seated table there", async () => {
    const { el } = await mount({
      zones: [zone({ serviceMode: "prepay" })],
      tables: [openTab({ tabTotal: "12.00", tabLineCount: 1 })],
    });
    const seen = captureOpenTable(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-table]")!.click();
    await el.updateComplete;
    expect(seen.detail).toEqual({ tableId: "t1", seated: true });
    expect(el.shadowRoot!.querySelector("[data-zone-no-seating]")).toBeNull();
  });

  it("leaves a table whose zone the till has not read to the server", async () => {
    const { el } = await mount({ zones: [zone({ serviceMode: "prepay" })], canChangeToday: true });
    const card = el.shadowRoot!.querySelector<HTMLElement>("[data-table]")!;
    el.zones = [];
    card.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("till-seat-dialog")).not.toBeNull();
  });

  it("still seats a free table in a table-service zone", async () => {
    const { el } = await mount({
      zones: [zone({ serviceMode: "table_tab" })],
      canChangeToday: true,
    });
    el.shadowRoot!.querySelector<HTMLElement>("[data-table]")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("till-seat-dialog")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-zone-no-seating]")).toBeNull();
  });

  it("seats free tables once the zone takes table service and clears the old notice", async () => {
    const { el } = await mount({ zones: [zone({ serviceMode: "prepay" })], canChangeToday: true });
    el.shadowRoot!.querySelector<HTMLElement>("[data-table]")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-zone-no-seating]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("till-seat-dialog")).toBeNull();
    el.zones = [zone({ serviceMode: "table_tab" })];
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-zone-no-seating]")).toBeNull();
    el.shadowRoot!.querySelector<HTMLElement>("[data-table]")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("till-seat-dialog")).not.toBeNull();
  });
});
