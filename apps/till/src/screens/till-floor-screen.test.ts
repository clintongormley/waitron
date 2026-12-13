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
        table({
          id: "t1",
          label: "4",
          zoneId: "z1",
          state: "open-tab",
          hasOpenTab: true,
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
        tables: [
          table({ state: "open-tab", hasOpenTab: true, tabLineCount: count, tabTotal: "6.50" }),
        ],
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
    "counts a table's ready dishes on its list card, in %s, for %i",
    async (locale, count, words) => {
      const previous = currentLocale();
      try {
        setLocale(locale);
        const { el } = await mount({
          tables: [table({ state: "open-tab", hasOpenTab: true, readyToServe: count })],
        });
        const ready = el.shadowRoot!.querySelector("[data-ready]")?.textContent;
        expect(ready?.replace(/\s+/g, " ").trim()).toBe(words);
      } finally {
        setLocale(previous);
      }
    },
  );

  it("shows the ready-to-serve badge with the readyToServe count", async () => {
    const { el } = await mount({
      zones: [zone({ id: "z1", name: "Comedor" })],
      tables: [
        table({
          id: "t1",
          label: "4",
          zoneId: "z1",
          state: "open-tab",
          hasOpenTab: true,
          tabLineCount: 3,
          tabTotal: "47.50",
          pendingToServe: 1,
          readyToServe: 2,
        }),
      ],
    });
    // readyToServe outranks pendingToServe, so only the ready badge renders.
    expect(el.shadowRoot!.querySelector("[data-ready]")?.textContent?.trim()).toBe("2 ready");
  });

  it("renders no ready-to-serve badge when readyToServe is 0", async () => {
    const { el } = await mount({
      tables: [table({ id: "t1", state: "open-tab", hasOpenTab: true, readyToServe: 0 })],
    });
    expect(el.shadowRoot!.querySelector("[data-ready]")).toBeNull();
  });

  it("keeps dispatched food in the complete ready count", async () => {
    const { el } = await mount({
      tables: [
        table({ id: "t1", state: "open-tab", hasOpenTab: true, readyToServe: 2, enRoute: 2 }),
      ],
    });
    expect(el.shadowRoot!.querySelector("[data-en-route]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-ready]")?.textContent?.trim()).toBe("2 ready");
  });

  it("renders no en-camino badge when enRoute is 0", async () => {
    const { el } = await mount({
      tables: [table({ id: "t1", state: "open-tab", hasOpenTab: true, enRoute: 0 })],
    });
    expect(el.shadowRoot!.querySelector("[data-en-route]")).toBeNull();
  });

  it("shows the complete ready count ahead of the pending count despite old dispatch stamps", async () => {
    const { el } = await mount({
      tables: [
        table({
          id: "t1",
          state: "open-tab",
          hasOpenTab: true,
          pendingToServe: 3,
          readyToServe: 2,
          enRoute: 1,
        }),
      ],
    });
    expect(el.shadowRoot!.querySelector("[data-en-route]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-ready]")?.textContent).toContain("2");
    expect(el.shadowRoot!.querySelector("[data-to-serve]")).toBeNull();
  });

  it.each([1, 50])("ignores an old dispatch count of %i when no food is ready", async (enRoute) => {
    const { el } = await mount({
      tables: [table({ state: "open-tab", hasOpenTab: true, pendingToServe: 3, enRoute })],
    });
    expect(el.shadowRoot!.querySelector("[data-en-route]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-ready]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-to-serve]")?.textContent).toContain("3");
  });

  it("shows listos (not por servir) when ready but nothing dispatched", async () => {
    const { el } = await mount({
      tables: [
        table({
          id: "t1",
          state: "open-tab",
          hasOpenTab: true,
          pendingToServe: 3,
          readyToServe: 2,
        }),
      ],
    });
    expect(el.shadowRoot!.querySelector("[data-ready]")!.textContent).toContain("2");
    expect(el.shadowRoot!.querySelector("[data-en-route]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-to-serve]")).toBeNull();
  });

  it("shows por servir when nothing is ready or dispatched", async () => {
    const { el } = await mount({
      tables: [
        table({
          id: "t1",
          state: "open-tab",
          hasOpenTab: true,
          pendingToServe: 3,
          readyToServe: 0,
        }),
      ],
    });
    expect(el.shadowRoot!.querySelector("[data-to-serve]")!.textContent).toContain("3");
    expect(el.shadowRoot!.querySelector("[data-ready]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-en-route]")).toBeNull();
  });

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
        table({
          id: "t7",
          state: "open-tab",
          hasOpenTab: true,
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
      tables: [table({ id: "t1", state: "open-tab", hasOpenTab: true })],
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
    const card = el.shadowRoot!.querySelector('[data-table="t2"]')!;
    expect(card.textContent).toContain("3");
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

  describe("order-timing accent (timingBand)", () => {
    const pulses = (ring: Element) => [...ring.classList].filter((c) => c.startsWith("wt-pulse-"));

    it("renders no timing accent for a fresh table (the existing occupancy accent is untouched)", async () => {
      const { el } = await mount({ tables: [table({ id: "t1", timingBand: "fresh" })] });
      const card = el.shadowRoot!.querySelector('[data-table="t1"]')!;
      expect(card.classList.contains("state-free")).toBe(true);
      expect(card.querySelector("[data-ring]")).toBeNull();
      expect(el.shadowRoot!.querySelector('[data-table="t1"] [data-forgotten]')).toBeNull();
    });

    it("rings a warm table in steady grey, no pulse, no badge", async () => {
      const { el } = await mount({
        tables: [table({ id: "t1", timingBand: "warm" })],
        reducedMotion: false,
      });
      const card = el.shadowRoot!.querySelector('[data-table="t1"]')!;
      const ring = card.querySelector('[data-ring="waiting"]')!;
      expect(ring).not.toBeNull();
      expect(pulses(ring)).toEqual([]);
      expect(el.shadowRoot!.querySelector('[data-table="t1"] [data-forgotten]')).toBeNull();
    });

    it("pulses slowly in amber for an overdue table, no badge", async () => {
      const { el } = await mount({
        tables: [table({ id: "t1", timingBand: "overdue" })],
        reducedMotion: false,
      });
      const card = el.shadowRoot!.querySelector('[data-table="t1"]')!;
      const ring = card.querySelector('[data-ring="overdue"]')!;
      expect(ring).not.toBeNull();
      expect(pulses(ring)).toEqual(["wt-pulse-slow"]);
      expect(el.shadowRoot!.querySelector('[data-table="t1"] [data-forgotten]')).toBeNull();
    });

    it("forgotten pulses fast when motion is allowed and shows the non-colour forgotten badge", async () => {
      const { el } = await mount({
        tables: [table({ id: "t1", timingBand: "forgotten" })],
        reducedMotion: false,
      });
      const card = el.shadowRoot!.querySelector('[data-table="t1"]')!;
      const ring = card.querySelector('[data-ring="forgotten"]')!;
      expect(ring).not.toBeNull();
      expect(pulses(ring)).toEqual(["wt-pulse-fast"]);
      const badge = el.shadowRoot!.querySelector('[data-table="t1"] [data-forgotten]')!;
      expect(badge).not.toBeNull();
      expect(badge.textContent).toContain(t("floor.forgotten"));
    });

    it("reduced motion: a forgotten table's ring stands still, its left edge turns wide, and it keeps the badge", async () => {
      const { el } = await mount({
        tables: [table({ id: "t1", timingBand: "forgotten" })],
        reducedMotion: true,
      });
      const card = el.shadowRoot!.querySelector('[data-table="t1"]')!;
      const ring = card.querySelector('[data-ring="forgotten"]')!;
      expect(ring).not.toBeNull();
      expect(pulses(ring)).toEqual([]);
      expect(card.classList.contains("edge-forgotten")).toBe(true);
      expect(el.shadowRoot!.querySelector('[data-table="t1"] [data-forgotten]')).not.toBeNull();
    });

    it("an overdue table pulses slowly, never fast", async () => {
      const { el } = await mount({
        tables: [table({ id: "t1", timingBand: "overdue" })],
        reducedMotion: false,
      });
      const card = el.shadowRoot!.querySelector('[data-table="t1"]')!;
      const ring = card.querySelector('[data-ring="overdue"]')!;
      expect(ring.classList.contains("wt-pulse-slow")).toBe(true);
      expect(ring.classList.contains("wt-pulse-fast")).toBe(false);
      expect(card.classList.contains("edge-forgotten")).toBe(false);
    });

    it("coexists with the occupancy accent — a forgotten OPEN-TAB table keeps its state class and draws the forgotten ring", async () => {
      const { el } = await mount({
        tables: [table({ id: "t1", state: "open-tab", hasOpenTab: true, timingBand: "forgotten" })],
      });
      const card = el.shadowRoot!.querySelector('[data-table="t1"]')!;
      expect(card.classList.contains("state-open-tab")).toBe(true);
      expect(card.querySelector('[data-ring="forgotten"]')).not.toBeNull();
    });
  });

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
      tables: [table({ hasOpenTab: true, state: "open-tab", tabTotal: "12.00", tabLineCount: 1 })],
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
      tables: [table({ hasOpenTab: true, state: "open-tab", tabTotal: "12.00", tabLineCount: 1 })],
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
