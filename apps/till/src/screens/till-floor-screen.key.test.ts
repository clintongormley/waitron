import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { layerLeaving } from "@waitron/ui";
import { endSlideOf, slidIn, SLOW_SHEET } from "@waitron/ui/src/test-helpers.js";
import { fill, setLocale, t } from "../i18n/t.js";
import {
  cleanupWidgets,
  floorRoomControls,
  mountWidget,
  pageAt,
  resetPage,
} from "../widgets/test-helpers.js";
import { dialogOpenUnder } from "../widgets/track-dialog.js";
import { counterZoneSummaries } from "../state/counter-zone-summaries.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import "./till-floor-screen.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import type { CounterWaitingOrder } from "../api/orders-api.js";

const zone = (id: string, name: string, displayOrder: number): FloorZone => ({
  id,
  name,
  displayOrder,
  active: true,
  closesAt: null,
  closed: false,
  hasPlan: true,
  layoutSetName: null,
  layoutDue: null,
  serviceMode: "table_tab",
});

type Placement = NonNullable<NonNullable<TableState["today"]>["placement"]>;

function table(
  id: string,
  zoneId: string,
  x: number,
  placed = true,
  placement: Placement = { x, y: 3, width: 2, height: 2, shape: "round", rotation: 0 },
): TableState {
  return {
    id,
    label: id,
    shortName: id,
    zoneId,
    state: "free",
    condition: "free",
    hasOpenTab: false,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: placed
      ? {
          placement,
          seats: 4,
          fixed: false,
          takenOff: false,
          joinId: null,
          joinSeats: null,
          zoneRevision: 0,
        }
      : null,
    signals: [],
    party: null,
  };
}

const zones = [zone("z1", "Dining room", 0), zone("z2", "Terrace", 1)];
const tables = [table("t1", "z1", 2), table("t2", "z1", 6), table("t3", "z2", 2)];
const counters = [
  {
    id: "bar",
    name: "Downstairs bar",
    ready: [
      { orderNumber: 42, label: "Anna" },
      { orderNumber: 40, label: null },
    ],
    preparing: 1,
    parked: 2,
  },
  { id: "shop", name: "Upstairs bar", ready: [], preparing: 0, parked: 0 },
];

afterEach(async () => {
  cleanupWidgets();
  vi.useRealTimers();
  setLocale("en");
  await resetPage();
});

async function mount(props: Partial<TillFloorScreen>) {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    zones,
    tables,
    selectedZoneId: "z1",
    useFloorFooter: true,
    tablesAnswered: true,
    ...props,
  });
  await el.updateComplete;
  return el;
}

/** A full room: `columns` by `rows` square tables. */
const grid = (columns: number, rows: number) =>
  Array.from({ length: columns * rows }, (_, i) =>
    table(`r${i}`, "z1", 0, true, {
      x: (i % columns) * 10,
      y: Math.floor(i / columns) * 10,
      width: 8,
      height: 8,
      shape: "rect",
      rotation: 0,
    }),
  );
const drawnTables = (el: TillFloorScreen) => [
  ...el.shadowRoot!.querySelector("wt-floor-map")!.shadowRoot!.querySelectorAll('[part="table"]'),
];
const keys = (el: TillFloorScreen) => [...el.shadowRoot!.querySelectorAll("till-floor-key")];
const keyButton = (key: Element) => key.shadowRoot!.querySelector("[data-floor-key-button]")!;
const frames = async () => {
  for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
};
/** What a press at the centre of `target` lands on, then everything that holds it. */
function pressedAt(target: Element): Element[] {
  const { left, top, width, height } = target.getBoundingClientRect();
  const path: Element[] = [];
  let root: Document | ShadowRoot | null = document;
  while (root !== null) {
    const hit: Element | null = root.elementFromPoint(left + width / 2, top + height / 2);
    if (hit === null || path.includes(hit)) break;
    for (let at: Element | null = hit; at !== null; at = at.parentElement) path.push(at);
    root = hit.shadowRoot;
  }
  return path;
}
const overlaps = (a: DOMRect, b: DOMRect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

describe("till-floor-screen: the map's Key", () => {
  it.each([
    { width: 390, height: 844, wideFloor: false },
    { width: 1280, height: 800, wideFloor: true },
  ])("puts one Key on a room's map at $width px, which opens the key", async (size) => {
    await pageAt(size.width, size.height);
    const el = await mount({ wideFloor: size.wideFloor });
    const shown = keys(el);
    expect(shown).toHaveLength(1);
    expect(shown[0]!.closest(".map-card")).not.toBeNull();
    const key = shown[0]!;
    await userEvent.click(
      page.elementLocator(key.shadowRoot!.querySelector("[data-floor-key-button]")!),
    );
    const sheet = key.shadowRoot!.querySelector("wt-step-sheet")!;
    await expect.poll(() => sheet.open).toBe(true);
    expect(sheet.shadowRoot!.querySelector('[role="dialog"]')!.getAttribute("aria-label")).toBe(
      "Key",
    );
  });

  it("puts busy and quiet counters before the room rows and opens the tapped counter", async () => {
    await pageAt(1024, 768);
    const el = await mount({
      wideFloor: true,
      allZones: true,
      now: 2_000,
      counterCards: [
        {
          id: "bar",
          name: "Downstairs bar",
          ready: [{ orderNumber: 42, label: "Anna" }],
          preparing: 1,
          parked: 2,
          timedPreparing: [
            {
              id: "waiting-43",
              orderNumber: 43,
              label: null,
              since: 0,
              preparationTiming: {
                overdueAt: 500,
                forgottenAt: 1_500,
                forgottenStationName: "Bar",
              },
            },
            {
              id: "waiting-44",
              orderNumber: 44,
              label: null,
              since: 0,
              preparationTiming: {
                overdueAt: 1_500,
                forgottenAt: 3_000,
                forgottenStationName: "Bar",
              },
            },
          ],
        },
        { id: "shop", name: "Upstairs bar", ready: [], preparing: 0, parked: 0 },
      ],
    });
    const root = el.shadowRoot!;
    const targets = root.querySelectorAll(
      "[data-floor-overview-zone], [data-floor-overview-counter]",
    );
    expect(
      [...targets].map(
        (target) =>
          target.getAttribute("data-floor-overview-zone") ??
          target.getAttribute("data-floor-overview-counter"),
      ),
    ).toEqual(["bar", "shop", "z1", "z2"]);
    const [bar, shop] = root.querySelectorAll("[data-floor-overview-counter]");
    expect(bar!.getAttribute("data-mark")).toBe("forgotten");
    expect(bar!).toHaveProperty("hint", "Forgotten 0 min");
    expect(shop!).toHaveProperty("hint", "");
    expect(keys(el)).toHaveLength(0);
    const selected: unknown[] = [];
    el.addEventListener("counter-zone-selected", (event) =>
      selected.push((event as CustomEvent).detail),
    );
    await userEvent.click(page.elementLocator(bar!));
    expect(selected).toEqual([{ zoneId: "bar", counterFloor: true }]);
  });

  it.each([390, 1024])(
    "puts late preparation in the All zones row and opens the affected counter at %i",
    async (width) => {
      await pageAt(width, 844);
      const sentAt = "2026-12-11T12:00:00.000Z";
      const overdueAt = Date.parse("2026-12-11T12:08:00.000Z");
      const forgottenAt = Date.parse("2026-12-11T12:12:00.000Z");
      const order: CounterWaitingOrder = {
        id: "waiting-43",
        orderNumber: 43,
        label: "Anna",
        status: "settled",
        openedAt: "2026-12-11T11:58:00.000Z",
        settledAt: sentAt,
        sentAt,
        readyAt: null,
        collectedAt: null,
        zoneId: "bar",
        total: "7.80",
        counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
        canHandOver: true,
        serviceMode: null,
        movableDishes: [],
        items: [],
        preparationTiming: { overdueAt, forgottenAt, forgottenStationName: "Cold bar" },
      };
      const counterCards = counterZoneSummaries(
        counters,
        [
          order,
          {
            ...order,
            id: "waiting-44",
            orderNumber: 44,
            readyAt: sentAt,
            counts: { ...order.counts, waiting: 0, ready: 1 },
            preparationTiming: {
              overdueAt: overdueAt - 60_000,
              forgottenAt: overdueAt - 5_000,
              forgottenStationName: "Cold bar",
            },
          },
        ],
        [],
        "",
      );
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
      vi.setSystemTime(overdueAt - 30_000);
      const el = await mount({
        wideFloor: width === 1024,
        allZones: true,
        counterCards,
        viewMemory: { read: () => "list", remember: () => {} },
      });
      const root = el.shadowRoot!;
      const card = () => root.querySelector('[data-floor-overview-counter="bar"]')!;
      expect(card().hasAttribute("data-mark")).toBe(false);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(card().getAttribute("data-mark")).toBe("overdue");
      expect(card()).toHaveProperty("hint", "Late 8 min");
      await vi.advanceTimersByTimeAsync(60_000);
      expect(card()).toHaveProperty("hint", "Late 9 min");
      await vi.advanceTimersByTimeAsync(forgottenAt - overdueAt - 60_000);
      expect(card().getAttribute("data-mark")).toBe("forgotten");
      const hint = card().shadowRoot!.querySelector('[part="hint"]')!;
      expect(getComputedStyle(hint).fontSize).toBe("15px");
      expect(hint.getBoundingClientRect().height).toBeLessThan(30);
      const button = page.getByRole("button", { name: /Downstairs bar.*Forgotten 12 min/ });
      const selected: unknown[] = [];
      el.addEventListener("counter-zone-selected", (event) =>
        selected.push((event as CustomEvent).detail),
      );
      await button.click({ timeout: 2_000 });
      expect(selected).toEqual([{ zoneId: "bar", counterFloor: true }]);
      const late = (
        base: TableState,
        timingBand: TableState["timingBand"],
        waitingSince: string,
      ) => ({ ...base, timingBand, waitingSince });
      el.tables = [
        { ...tables[0]!, signals: [{ kind: "bill_requested", requestedAt: sentAt }] },
        late(tables[1]!, "forgotten", "2026-12-11T11:58:00.000Z"),
        late(tables[2]!, "forgotten", "2026-12-11T12:02:00.000Z"),
        late(table("t4", "z2", 6), "overdue", "2026-12-11T11:55:00.000Z"),
      ];
      await el.updateComplete;
      expect(
        [...root.querySelectorAll("wt-choice-tile")].map((tile) => tile.getAttribute("data-mark")),
      ).toEqual(["forgotten", null, "forgotten", "forgotten"]);
      const jobs = () => [...root.querySelectorAll("[data-floor-job-list] li.floor-job")];
      el.allZones = false;
      await el.updateComplete;
      expect(jobs().map((job) => job.getAttribute("data-job"))).toEqual(["forgotten", "bill"]);
    },
  );

  it("opens a counter row by keyboard and gives it a focus ring", async () => {
    await pageAt(390, 844);
    const el = await mount({ allZones: true, counterCards: counters });
    const card = el.shadowRoot!.querySelector("[data-floor-overview-counter]")!;
    const button = card.shadowRoot!.querySelector("button")!;
    await userEvent.keyboard("{Tab}");
    button.focus();
    expect(getComputedStyle(button).outlineStyle).toBe("solid");
    const selected = vi.fn();
    el.addEventListener("counter-zone-selected", selected);
    await userEvent.keyboard("{Enter}");
    expect(selected).toHaveBeenCalledOnce();
  });

  it.each([
    [1024, 768],
    [1280, 800],
  ])("opens the wide panel without covering its Key at %i px", async (width, height) => {
    await pageAt(width, height);
    const el = await mount({ wideFloor: true });
    const key = keys(el)[0]!;
    await userEvent.click(page.elementLocator(keyButton(key)));
    const sheet = key.shadowRoot!.querySelector("wt-step-sheet")!;
    await expect.poll(() => sheet.hasAttribute("data-sheet-panel")).toBe(true);
    await expect.poll(() => sheet.hasAttribute("data-placing")).toBe(false);
    await slidIn(sheet.shadowRoot!.querySelector(".sheet")!);
    const panel = sheet.shadowRoot!.querySelector(".sheet")!.getBoundingClientRect();
    expect(panel.height).toBeGreaterThan(0);
    expect(panel.bottom).toBeLessThanOrEqual(height);
    expect(overlaps(panel, keyButton(key).getBoundingClientRect())).toBe(false);
  });

  it.each([
    { width: 1024, height: 768, columns: 4, rows: 4 },
    { width: 1280, height: 800, columns: 5, rows: 4 },
  ])(
    "keeps a $columns by $rows room's corner table off the Key at $width px",
    async ({ width, height, columns, rows }) => {
      await pageAt(width, height);
      const room = grid(columns, rows);
      const el = await mount({ wideFloor: true, tables: room });
      el.style.height = `${height - 138}px`;
      const map = el.shadowRoot!.querySelector("wt-floor-map")!;
      const button = keyButton(keys(el)[0]!);
      const drawn = () => drawnTables(el);
      await expect.poll(() => drawn().length).toBe(room.length);
      await frames();
      const outer = map.getBoundingClientRect();
      for (const each of drawn()) {
        const box = each.getBoundingClientRect();
        expect(overlaps(box, keys(el)[0]!.getBoundingClientRect()), each.ariaLabel!).toBe(false);
        expect(box.bottom).toBeLessThanOrEqual(outer.bottom);
      }
      expect(button.getBoundingClientRect().height).toBeGreaterThan(0);
    },
  );

  describe.each([
    { width: 390, height: 844, wideFloor: false },
    { width: 844, height: 390, wideFloor: false },
    { width: 1024, height: 768, wideFloor: true },
    { width: 1280, height: 800, wideFloor: true },
  ])("while a notice is over the map at $width x $height", ({ width, height, wideFloor }) => {
    const notices = {
      "the box can't be reached": {
        shown: { offlineAt: Date.now() },
        gone: { offlineAt: undefined },
        part: ".first-read-notice",
        // A sideways phone draws the map below this notice.
        movesMap: height < 480,
      },
    };
    const cases = Object.entries(notices).map(([why, notice]) => ({ why, ...notice }));

    async function mountFull(props: Partial<TillFloorScreen> = {}) {
      await pageAt(width, height);
      const el = await mount({ wideFloor, tables: grid(4, 4), ...props });
      el.style.height = `${height - (wideFloor ? 138 : 100)}px`;
      await expect.poll(() => drawnTables(el).length).toBe(16);
      await frames();
      return el;
    }
    async function change(el: TillFloorScreen, props: object) {
      Object.assign(el, props);
      await el.updateComplete;
      await frames();
    }
    const places = (el: TillFloorScreen) =>
      drawnTables(el).map((each) => each.getBoundingClientRect().toJSON());
    const keyShown = (el: TillFloorScreen) => {
      const button = keyButton(keys(el)[0]!);
      return (
        button.checkVisibility({ visibilityProperty: true }) && pressedAt(button).includes(button)
      );
    };

    it.each(cases)(
      "shows no Key while $why, then shows it again, and moves no table",
      async ({ shown, gone, part, movesMap }) => {
        const el = await mountFull();
        const before = places(el);
        expect(keyShown(el)).toBe(true);
        await change(el, shown);
        const notice = el.shadowRoot!.querySelector(`.map-card > ${part}`)!;
        expect(notice.getBoundingClientRect().height).toBeGreaterThan(0);
        expect(
          keyButton(keys(el)[0]!).checkVisibility({ visibilityProperty: true }),
          "the Key",
        ).toBe(false);
        if (!movesMap) expect(places(el)).toEqual(before);
        await change(el, gone);
        expect(keyShown(el)).toBe(true);
        expect(places(el)).toEqual(before);
      },
    );

    it.each(cases)("closes the Key's open sheet when $why", async ({ shown, gone }) => {
      const el = await mountFull();
      const key = keys(el)[0]!;
      const sheet = key.shadowRoot!.querySelector("wt-step-sheet")!;
      sheet.style.cssText = SLOW_SHEET;
      await userEvent.click(page.elementLocator(keyButton(key)));
      await expect.poll(() => dialogOpenUnder(el)).toBe(true);
      await expect.poll(() => sheet.hasAttribute("data-placing")).toBe(false);
      await endSlideOf(sheet);
      await change(el, shown);
      expect(dialogOpenUnder(el)).toBe(false);
      const layer = sheet.shadowRoot!.querySelector("[part=layer]")!;
      expect([layerLeaving(layer), (layer as HTMLElement).inert]).toEqual([true, true]);
      await endSlideOf(sheet);
      expect(sheet.shadowRoot!.querySelector(":popover-open")).toBeNull();
      await change(el, gone);
      expect(keyShown(el)).toBe(true);
      expect(dialogOpenUnder(el)).toBe(false);
      await userEvent.click(page.elementLocator(keyButton(keys(el)[0]!)));
      await expect.poll(() => dialogOpenUnder(el)).toBe(true);
    });

    it("keeps the Key, and moves no table, while a booking's refusal floats over the map's foot", async () => {
      const el = await mountFull();
      const before = places(el);
      await change(el, {
        refusal: {
          booking: "The long table beside the winter garden has a booking at 14:30. ".repeat(4),
        },
      });
      const box = el.shadowRoot!.querySelector("[data-floor-refusal]")!.getBoundingClientRect();
      expect(box.height).toBeGreaterThan(0);
      expect(overlaps(box, keys(el)[0]!.getBoundingClientRect())).toBe(false);
      expect(keyShown(el)).toBe(true);
      expect(places(el)).toEqual(before);
      await change(el, { refusal: null });
      expect(places(el)).toEqual(before);
    });

    it("moves no table while the booking move button's box shows, and leaves the button pressable", async () => {
      if (!wideFloor && height < width) setLocale("es");
      const el = await mountFull();
      const before = places(el);
      await change(el, {
        refusal: {
          booking: fill(t("floor.booked_at"), {
            table: "The table beside the winter garden door",
            time: "14:30",
          }),
          move: () => undefined,
        },
      });
      const root = el.shadowRoot!;
      const box = root.querySelector("[data-floor-refusal]")!;
      const mapBounds = root.querySelector("wt-floor-map")!.getBoundingClientRect();
      expect(mapBounds.bottom).toBeLessThanOrEqual(el.getBoundingClientRect().bottom);
      expect(box.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        el.getBoundingClientRect().bottom,
      );
      const action = box.querySelector("wt-button")!;
      expect(pressedAt(action)).toContain(action);
      expect(places(el)).toEqual(before);
      await change(el, { refusal: null });
      expect(places(el)).toEqual(before);
    });

    it.each(["en", "es-ES"] as const)("leaves Try again pressable (%s)", async (lang) => {
      setLocale(lang);
      const el = await mountFull({ offlineAt: Date.now() });
      const retry = el.shadowRoot!.querySelector(".map-card [data-floor-retry]")!;
      expect(pressedAt(retry)).toContain(retry);
    });

    it("keeps the Key while the box can't be reached but no notice shows", async () => {
      const el = await mountFull({ offlineAt: Date.now(), showOfflineNotice: false });
      expect(keyShown(el)).toBe(true);
    });
  });

  it("puts no Key on a list, which draws no table colours", async () => {
    await pageAt(390, 844);
    const listed = await mount({ allZones: false });
    (await floorRoomControls(listed)).querySelector<HTMLElement>("[data-view-toggle]")!.click();
    await listed.updateComplete;
    expect(listed.shadowRoot!.querySelector("[data-floor-overview]")).toBeNull();
    expect(keys(listed)).toHaveLength(0);
    cleanupWidgets();
    const unplaced = await mount({
      tables: [table("t1", "z1", 2, false), table("t3", "z2", 2, false)],
    });
    expect(unplaced.shadowRoot!.querySelector("wt-floor-map")).toBeNull();
    expect(keys(unplaced)).toHaveLength(0);
  });
});
