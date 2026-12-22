import { afterEach, describe, expect, it } from "vitest";
import type { TableSignal } from "@waitron/shared";
import { rotatedRect, type FloorMapTable, type WtFloorMap } from "@waitron/ui";
import {
  cleanupWidgets,
  loadPhoneFont,
  mountWidget,
  pageAt,
  PHONE_FONT,
  placeGlyphsFractionally,
  resetPage,
  textRects,
} from "../widgets/test-helpers.js";
import { currentLocale, elapsedAgo, setLocale } from "../i18n/t.js";
import { en, es } from "../i18n/strings.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import "./till-floor-screen.js";
import type { FloorZone, TableParty, TableState, TableToday } from "../api/floor-api.js";

const now = Date.parse("2026-10-20T20:00:00.000Z");
const inMinutes = (m: number) => new Date(now + m * 60_000).toISOString();

const zone: FloorZone = {
  id: "z1",
  name: "Dining room",
  displayOrder: 0,
  active: true,
  closesAt: null,
  closed: false,
  hasPlan: true,
  layoutSetName: null,
  layoutDue: null,
  serviceMode: "table_tab",
};

function party(id: string, over: Partial<TableParty> = {}): TableParty {
  return {
    id,
    kitchenNote: { scope: { partyId: id }, note: null, revision: 0, ownerRevision: 1 },
    revision: 1,
    guestCount: 2,
    state: "open",
    name: null,
    displayName: id,
    openingBillId: null,
    outstanding: "0.00",
    billCount: 1,
    tableIds: [],
    unsentDrafts: [],
    reminder: null,
    ...over,
  };
}

function today(x: number, over: Partial<TableToday> = {}): TableToday {
  return {
    placement: { x, y: 3, width: 2, height: 2, shape: "round", rotation: 0 },
    seats: 4,
    fixed: false,
    takenOff: false,
    joinId: null,
    joinSeats: null,
    zoneRevision: 0,
    ...over,
  };
}

function free(id: string, x: number, over: Partial<TableState> = {}): TableState {
  return {
    id,
    label: id.slice(1),
    zoneId: "z1",
    state: "free",
    condition: "free",
    hasOpenTab: false,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: today(x),
    signals: [],
    party: null,
    shortName: over.label ?? id.slice(1),
    ...over,
  };
}

const seated = (id: string, x: number, over: Partial<TableState> = {}): TableState =>
  free(id, x, {
    state: "open-tab",
    condition: "held",
    hasOpenTab: true,
    party: party(`p-${id}`),
    ...over,
  });

const bill: TableSignal = { kind: "bill_requested", requestedAt: inMinutes(-3) };
const waiting: TableSignal = { kind: "long_wait", band: "warm" };
const unavailable: TableSignal = { kind: "held_unavailable", groupId: "g1", lineNames: ["Steak"] };

const mount = (tables: TableState[]) =>
  mountWidget<TillFloorScreen>("till-floor-screen", {
    zones: [zone],
    tables,
    now,
    reducedMotion: true,
  }).then(({ el }) => el);

const mapOf = (el: TillFloorScreen): WtFloorMap =>
  el.shadowRoot!.querySelector<WtFloorMap>("wt-floor-map")!;

const drawn = (el: TillFloorScreen, id: string): FloorMapTable =>
  mapOf(el).tables.find((each) => each.id === id)!;

const lookOf = ({ fill, outline, pulse, cue, description }: FloorMapTable) => ({
  fill,
  outline,
  pulse,
  cue,
  description,
});

afterEach(cleanupWidgets);

describe("till-floor-screen: the map's look", () => {
  it.each([
    [390, 844, true],
    [700, 390, true],
    [820, 1180, true],
    [1180, 820, false],
  ] as const)(
    "keeps remembered tables in the live map's positions at %i × %i",
    async (width, height, useFloorFooter) => {
      await pageAt(width, height);
      try {
        const tables = [free("t1", 2), free("t2", 11)];
        const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
          useFloorFooter,
          knownZones: [zone],
          rememberedPlan: new Map([
            [zone.id, tables.map(({ today }) => rotatedRect(today!.placement!))],
          ]),
          firstRead: "placeholder",
        });
        const boxes = (selector: string) =>
          [...mapOf(el).shadowRoot!.querySelectorAll(selector)].map((node) => {
            const { x, y, width, height } = node.getBoundingClientRect();
            return [x, y, width, height].map(Math.round);
          });
        await expect
          .poll(() => boxes("wt-placeholder").filter((box) => box[2]! > 0))
          .toHaveLength(2);
        const remembered = boxes("wt-placeholder");
        expect(el.shadowRoot!.querySelector("[data-view-toggle]")).toBeNull();

        el.zones = [zone];
        el.tables = tables;
        el.tablesAnswered = true;
        el.firstRead = undefined;
        await el.updateComplete;
        await expect.poll(() => boxes("[part=table]")).toEqual(remembered);
      } finally {
        await resetPage();
      }
    },
  );

  it("lays the no-box panel edge to edge across the remembered map's card, on its top edge, on a 390 px phone", async () => {
    await pageAt(390, 844);
    try {
      const tables = [free("t1", 2), free("t2", 11)];
      const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
        useFloorFooter: true,
        handheld: true,
        knownZones: [zone],
        rememberedPlan: new Map([
          [zone.id, tables.map(({ today }) => rotatedRect(today!.placement!))],
        ]),
        firstRead: "box-unreachable",
      });
      const root = el.shadowRoot!;
      const banner = root.querySelector("wt-banner[data-no-box]")!.getBoundingClientRect();
      const map = root.querySelector(".first-floor-read.map")!.getBoundingClientRect();

      expect(banner.top).toBeCloseTo(map.top, 0);
      expect(banner.left).toBeCloseTo(map.left, 0);
      expect(banner.right).toBeCloseTo(map.right, 0);
      expect(banner.left).toBeCloseTo(12, 0);
      expect(banner.right).toBeCloseTo(390 - 12, 0);
    } finally {
      await resetPage();
    }
  });

  it("draws the table name in bold on the fixed till's map", async () => {
    await pageAt(1180, 820);
    try {
      const el = await mount([free("t1", 17), free("t2", 22)]);
      const map = mapOf(el);
      await map.updateComplete;
      await expect
        .poll(() => {
          const label = map.shadowRoot!.querySelector('[part="name"]');
          return label === null
            ? null
            : [getComputedStyle(label).fontWeight, getComputedStyle(label).fontSize];
        })
        .toEqual(["700", "18px"]);
    } finally {
      await resetPage();
    }
  });

  it("draws all of Reserved when the label just fits a phone table", async () => {
    const face = await loadPhoneFont();
    await pageAt(390, 844);
    try {
      const el = await mount([
        free("t1", 0, {
          nextReservation: { time: "20:16" },
          today: today(0, {
            placement: { x: 0, y: 0, width: 4.5, height: 6, shape: "rect", rotation: 0 },
          }),
        }),
        free("t2", 14),
      ]);
      el.style.setProperty("--wt-font-family", PHONE_FONT);
      el.useFloorFooter = true;
      el.style.height = "720px";
      const map = mapOf(el);
      placeGlyphsFractionally(map.shadowRoot!);
      const job = () => map.shadowRoot!.querySelector('[data-table-id="t1"] [part="job"]');
      await expect.poll(() => job()?.textContent).toBe(en["floor.reserved"]);
      expect(getComputedStyle(job()!).fontSize).toBe("12px");
      const [word] = textRects(job()!);
      expect(word!.right).toBeLessThanOrEqual(job()!.getBoundingClientRect().right);
    } finally {
      document.fonts.delete(face);
      await resetPage();
    }
  });

  async function phoneMap(over: Partial<TableState>, extent: number) {
    const el = await mount([
      seated("t3", 0, {
        today: today(0, {
          placement: { x: 0, y: 3, width: 6, height: 6, shape: "round", rotation: 0 },
        }),
        ...over,
      }),
      free("t4", extent),
    ]);
    el.style.setProperty("--wt-font-family", PHONE_FONT);
    el.useFloorFooter = true;
    el.style.height = "720px";
    await el.updateComplete;
    return mapOf(el);
  }

  it("keeps the short payment request and age on a 45 px phone circle", async () => {
    const face = await loadPhoneFont();
    await pageAt(390, 844);
    try {
      const map = await phoneMap({ signals: [bill] }, 41.3);
      const tile = () => map.shadowRoot!.querySelector('[data-table-id="t3"]')!;
      await expect
        .poll(() => tile()?.querySelector('[part="shape"]')?.getBoundingClientRect().width)
        .toBeCloseTo(45, 0);
      await expect.poll(() => tile()?.querySelector('[part="cue"]')?.textContent).toBe("Pay 3′");
    } finally {
      document.fonts.delete(face);
      await resetPage();
    }
  });

  it("keeps both Basque reminders on small round tables", async () => {
    const previous = currentLocale();
    const face = await loadPhoneFont();
    await pageAt(390, 844);
    try {
      setLocale("eu-ES");
      const fire = await phoneMap(
        { party: party("p3", { reminder: { groupId: "g3", dueAt: inMinutes(-1) } }) },
        29.4,
      );
      const caption = (map: WtFloorMap) =>
        map.shadowRoot!.querySelector('[data-table-id="t3"] [part="caption"]')?.textContent;
      await expect.poll(() => caption(fire)).toMatch(/Hasi orain\s*1′/);
      cleanupWidgets();
      const named = await phoneMap(
        {
          party: party("p3", {
            reminder: { groupId: "g3", dueAt: inMinutes(-1), courseName: "Mains" },
          }),
        },
        29.4,
      );
      await expect.poll(() => caption(named)).toMatch(/Hasi: mains\s*1′/);
      cleanupWidgets();
      const sold = await phoneMap({ signals: [unavailable] }, 29.4);
      await expect.poll(() => caption(sold)).toContain("Abisatu");
    } finally {
      setLocale(previous);
      document.fonts.delete(face);
      await resetPage();
    }
  });

  it("keeps Tell table on a 62 px phone circle", async () => {
    const face = await loadPhoneFont();
    await pageAt(390, 844);
    try {
      const map = await phoneMap({ signals: [unavailable] }, 29.4);
      const tile = () => map.shadowRoot!.querySelector('[data-table-id="t3"]')!;
      await expect
        .poll(() => tile()?.querySelector('[part="shape"]')?.getBoundingClientRect().width)
        .toBeCloseTo(62, 0);
      await expect
        .poll(() => tile()?.querySelector('[part="job"]')?.textContent)
        .toBe("Tell table");
    } finally {
      document.fonts.delete(face);
      await resetPage();
    }
  });

  it("fits a Spanish reminder inside a round phone table and speaks the full job and time", async () => {
    const previous = currentLocale();
    const face = await loadPhoneFont();
    await pageAt(390, 844);
    try {
      setLocale("es");
      const map = await phoneMap(
        { party: party("p3", { reminder: { groupId: "g3", dueAt: inMinutes(-1) } }) },
        21.3,
      );
      placeGlyphsFractionally(map.shadowRoot!);
      const table = () => map.shadowRoot!.querySelector('[data-table-id="t3"]')!;
      await expect.poll(() => table()?.querySelector('[part="time"]')?.textContent).toBe("1′");
      expect(table().querySelector('[part="job"]')?.textContent).toBe(es["floor.job_fire_short"]);
      expect(table().querySelector('[part="shape"]')!.getBoundingClientRect().width).toBeCloseTo(
        84,
        0,
      );
      expect(table().ariaLabel).toContain(
        `${es["floor.job_fire"]}, ${elapsedAgo(now - 60_000, now)}`,
      );
      expect(map.fitRoundCaptions).toBe(true);
    } finally {
      setLocale(previous);
      document.fonts.delete(face);
      await resetPage();
    }
  });

  it("hands the map each table's look", async () => {
    const el = await mount([
      seated("t1", 0, { timingBand: "forgotten" }),
      seated("t2", 4, { signals: [bill, waiting] }),
      seated("t3", 8),
    ]);
    const seatedWord = en["floor.status_seated"];
    expect(lookOf(drawn(el, "t1"))).toEqual({
      fill: "danger",
      outline: null,
      pulse: "forgotten",
      cue: { icon: "floor-timer", text: en["floor.forgotten"] },
      description: `${seatedWord}, ${en["floor.forgotten"]}`,
    });
    expect(lookOf(drawn(el, "t2"))).toEqual({
      fill: "bill",
      outline: "waiting",
      pulse: null,
      cue: { icon: "floor-bill", text: en["floor.cue_bill"] },
      description: `${seatedWord}, ${en["signal.bill_requested"]}, Food on its way`,
    });
    expect(lookOf(drawn(el, "t3"))).toEqual({
      fill: "calm",
      outline: null,
      pulse: null,
      cue: { icon: "floor-check", text: "" },
      description: `${seatedWord}, ${en["floor.nothing_needed"]}`,
    });
    for (const id of ["t1", "t2", "t3"]) expect(drawn(el, id)).not.toHaveProperty("dot");
  });

  it("redraws the map's look when time passes a reminder, without a new read", async () => {
    const dueAt = new Date(now + 90_000).toISOString();
    const tables = [
      seated("t1", 0, {
        signals: [{ kind: "held", count: 2 }],
        party: party("p-t1", { reminder: { groupId: "g1", dueAt } }),
      }),
    ];
    const el = await mount(tables);
    expect(drawn(el, "t1").cue).toEqual({
      icon: "floor-held",
      text: en["floor.cue_minutes"].replace("{m}", "2"),
    });
    el.now = now + 61_000;
    await el.updateComplete;
    expect(el.tables).toBe(tables);
    expect(drawn(el, "t1").cue).toEqual({
      icon: "floor-held",
      text: en["floor.cue_minutes"].replace("{m}", "1"),
    });
    el.now = now + 91_000;
    await el.updateComplete;
    expect(el.tables).toBe(tables);
    expect(drawn(el, "t1").fill).toBe("warning");
    expect(drawn(el, "t1").cue).toEqual({ icon: "floor-fire", text: en["floor.cue_fire"] });
  });

  it("hands the map the same array when nothing timed changed", async () => {
    const el = await mount([
      seated("t1", 0, {
        signals: [{ kind: "held", count: 2 }],
        party: party("p-t1", {
          reminder: { groupId: "g1", dueAt: new Date(now + 150_000).toISOString() },
        }),
      }),
      seated("t2", 4),
    ]);
    const before = mapOf(el).tables;
    el.canOpenStation = true;
    await el.updateComplete;
    expect(mapOf(el).tables).toBe(before);
    el.now = now + 1_000;
    await el.updateComplete;
    expect(mapOf(el).tables).toBe(before);
  });

  it("says the cues in Spanish", async () => {
    const previous = currentLocale();
    try {
      setLocale("es");
      const el = await mount([
        seated("t1", 0, { signals: [unavailable] }),
        seated("t2", 4, {
          party: party("p-t2", { reminder: { groupId: "g2", dueAt: inMinutes(-1) } }),
        }),
        seated("t3", 8, { signals: [bill] }),
        free("t4", 12, { condition: "needs_clearing" }),
        free("t5", 16, { today: today(16, { needsMoving: true }) }),
      ]);
      expect(["t1", "t2", "t3", "t4", "t5"].map((id) => drawn(el, id).cue?.text)).toEqual([
        es["floor.cue_out"],
        es["floor.cue_fire"],
        es["floor.cue_bill"],
        es["floor.cue_clear"],
        es["floor.cue_move"],
      ]);
    } finally {
      setLocale(previous);
    }
  });
});
