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
  tokenColour,
  tokenLength,
  usePhoneFont,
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

  it("puts one Key on All zones' small maps", async () => {
    await pageAt(1280, 800);
    const el = await mount({ wideFloor: true, allZones: true });
    await expect
      .poll(() => el.shadowRoot!.querySelectorAll("[data-floor-overview] wt-floor-map").length)
      .toBe(2);
    expect(keys(el)).toHaveLength(1);
    expect(keys(el)[0]!.closest("[data-floor-overview]")).not.toBeNull();
  });

  it("puts busy and quiet counters after the room cards and opens the tapped counter", async () => {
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
    ).toEqual(["z1", "z2", "bar", "shop"]);
    const [bar, shop] = root.querySelectorAll("[data-floor-overview-counter]");
    expect(bar!.textContent).toContain("Anna");
    const dot = bar!.querySelector("[data-floor-alert-dot]");
    expect(dot?.getAttribute("data-mark")).toBe("forgotten");
    expect(dot?.textContent?.trim()).toBe("Forgotten");
    expect(getComputedStyle(dot!)).toMatchObject({ width: "12px", height: "12px" });
    expect(shop!.querySelector("[data-floor-alert-dot]")).toBeNull();
    const counts = (card: Element) =>
      [...card.querySelectorAll("dl > div > dd:first-of-type")].map((count) => count.textContent);
    expect(counts(bar!)).toEqual(["1", "1", "2"]);
    expect(counts(shop!)).toEqual(["0", "0", "0"]);
    const selected: unknown[] = [];
    el.addEventListener("counter-zone-selected", (event) =>
      selected.push((event as CustomEvent).detail),
    );
    await userEvent.click(page.elementLocator(bar!.querySelector("button")!));
    expect(selected).toEqual([{ zoneId: "bar", counterFloor: true }]);
  });

  it("puts late preparation in All zones' jobs and opens the affected counter", async () => {
    await pageAt(390, 844);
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
      allZones: true,
      counterCards,
      viewMemory: { read: () => "list", remember: () => {} },
    });
    const root = el.shadowRoot!;
    const mark = () =>
      root
        .querySelector('[data-floor-overview-counter="bar"] [data-floor-alert-dot]')
        ?.getAttribute("data-mark");
    expect(mark()).toBeUndefined();
    expect(root.querySelector("[data-floor-calm]")).not.toBeNull();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(mark()).toBe("overdue");
    const jobs = () => [...root.querySelectorAll("[data-floor-job-list] li.floor-job")];
    expect(jobs().map((job) => job.getAttribute("data-job"))).toEqual(["overdue"]);
    await expect
      .element(page.getByRole("button", { name: /Late 8 min.*No\. 43 · Anna · Downstairs bar/ }), {
        timeout: 2_000,
      })
      .toBeVisible();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(jobs()[0]?.querySelector(".floor-job-time")?.textContent).toBe("9 min");
    await vi.advanceTimersByTimeAsync(forgottenAt - overdueAt - 60_000);
    expect(mark()).toBe("forgotten");
    expect(jobs().map((job) => job.getAttribute("data-job"))).toEqual(["forgotten"]);
    const button = page.getByRole("button", {
      name: /Forgotten 12 min.*No\. 43 · Anna · Downstairs bar/,
    });
    await expect.element(button, { timeout: 2_000 }).toBeVisible();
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
      jobs().map((job) => [job.getAttribute("data-job"), job.getAttribute("data-job-table")]),
    ).toEqual([
      ["forgotten", "t2"],
      ["forgotten", null],
      ["forgotten", "t3"],
      ["overdue", "t4"],
      ["bill", "t1"],
    ]);
    el.allZones = false;
    await el.updateComplete;
    expect(jobs().map((job) => job.getAttribute("data-job"))).toEqual(["forgotten", "bill"]);
  });

  it("keeps a counter card's outline for keyboard focus only", async () => {
    await pageAt(390, 844);
    const el = await mount({ allZones: true, counterCards: counters });
    const card = el.shadowRoot!.querySelector(".floor-counter-card")!;
    const button = card.querySelector("button")!;
    await userEvent.keyboard("{Tab}");
    button.focus();
    expect(getComputedStyle(card).outlineStyle).toBe("solid");
    expect(getComputedStyle(button).outlineStyle).toBe("none");
    await userEvent.click(button);
    expect(el.shadowRoot!.activeElement).toBe(button);
    expect(getComputedStyle(card).outlineStyle).toBe("none");
  });

  it("keeps the counter cards inside the phone floor's margins", async () => {
    await pageAt(390, 844);
    const el = await mount({ allZones: true, counterCards: counters });
    const floor = el.getBoundingClientRect();
    const cards = el.shadowRoot!.querySelector(".floor-counter-cards")!.getBoundingClientRect();
    expect(cards.left - floor.left).toBeCloseTo(16);
    expect(floor.right - cards.right).toBeCloseTo(16);
    expect(cards.top).toBeGreaterThan(floor.top);
  });

  it.each(["en", "es"] as const)(
    "fits and aligns counter cards beside the last room in %s at 1024 px",
    async (locale) => {
      setLocale(locale);
      await pageAt(1024, 768);
      await usePhoneFont();
      const barTables = [3, 10, 17].map((x, index) =>
        table(String(7 + index), "z3", x, true, {
          x,
          y: 3,
          width: 3,
          height: 3,
          shape: "round",
          rotation: 0,
        }),
      );
      const el = await mount({
        zones: [...zones, zone("z3", "Bar seating", 2)],
        tables: [...tables, ...barTables],
        allZones: true,
        wideFloor: true,
        now: 2_000,
        counterCards: [
          {
            ...counters[0]!,
            name: locale === "es" ? "Barra de abajo" : "Downstairs bar",
            timedPreparing: [
              {
                id: "waiting-43",
                orderNumber: 43,
                label: null,
                since: 0,
                preparationTiming: {
                  overdueAt: 500,
                  forgottenAt: 5_000,
                  forgottenStationName: "Bar",
                },
              },
            ],
          },
          counters[1]!,
        ],
      });
      await document.fonts.ready;
      const root = el.shadowRoot!;
      const room = root.querySelector(".overview-room:last-of-type")!;
      const map = room.querySelector("wt-floor-map")!;
      await expect
        .poll(() =>
          [...map.shadowRoot!.querySelectorAll('[part="name"]')].map((name) =>
            name.textContent?.trim(),
          ),
        )
        .toEqual(["7", "8", "9"]);
      const roomTitle = room.querySelector("button span")!;
      const roomTitleStyle = getComputedStyle(roomTitle);
      const firstLineTop = (title: Element) => {
        const range = document.createRange();
        range.selectNodeContents(title);
        return range.getBoundingClientRect().top;
      };
      const [busy, quiet] = root.querySelectorAll<HTMLElement>(".floor-counter-card");
      const dot = busy!.querySelector<HTMLElement>('[data-floor-alert-dot][data-mark="overdue"]')!;
      expect(getComputedStyle(dot)).toMatchObject({ width: "12px", height: "12px" });
      expect(getComputedStyle(dot).backgroundColor).toBe(tokenColour(busy!, "--wt-color-warning"));
      expect
        .soft(
          dot.getBoundingClientRect().left -
            busy!.querySelector(".floor-counter-title")!.getBoundingClientRect().right,
          "the dot keeps a room card's gap from the name",
        )
        .toBeCloseTo(tokenLength(busy!, "--wt-space-2"), 0);
      expect(busy!.querySelector(".floor-counter-title")!.textContent!.trim()).toBe(
        locale === "es" ? "Barra de abajo" : "Downstairs bar",
      );
      for (const card of [busy!, quiet!]) {
        const title = card.querySelector<HTMLElement>(".floor-counter-title")!;
        expect
          .soft(card.querySelector("wt-icon")!.getBoundingClientRect().right)
          .toBeLessThan(card.getBoundingClientRect().right);
        const arrow = card.querySelector("wt-icon")!.getBoundingClientRect();
        const count = card.querySelector("dd")!.getBoundingClientRect();
        expect.soft(arrow.right - count.right).toBeLessThanOrEqual(8.5);
        expect.soft(getComputedStyle(title).fontSize).toBe(roomTitleStyle.fontSize);
        expect.soft(getComputedStyle(title).fontWeight).toBe(roomTitleStyle.fontWeight);
        expect.soft(Math.abs(firstLineTop(title) - firstLineTop(roomTitle))).toBeLessThanOrEqual(2);
        expect
          .soft(card.getBoundingClientRect().bottom)
          .toBeCloseTo(room.getBoundingClientRect().bottom);
        expect.soft(title.scrollWidth).toBe(title.clientWidth);
        for (const label of card.querySelectorAll("dt")) {
          expect
            .soft(title.getBoundingClientRect().left)
            .toBeCloseTo(label.getBoundingClientRect().left);
        }
        for (const text of [title, ...card.querySelectorAll("dt")]) {
          const range = document.createRange();
          range.selectNodeContents(text);
          expect.soft(range.getClientRects().length, text.textContent!).toBe(1);
        }
      }
      const rowTops = (card: Element) =>
        [...card.querySelectorAll("dt")].map((row) => row.getBoundingClientRect().top);
      expect.soft(rowTops(busy!)).toEqual(rowTops(quiet!));
      const busyTitle = busy!.querySelector(".floor-counter-title")!;
      busyTitle.append(" by the terrace doors");
      expect(busyTitle.scrollWidth).toBeGreaterThan(busyTitle.clientWidth);
      const button = busy!.querySelector("button")!;
      expect(
        busy!.querySelector(".floor-counter-heading")!.getBoundingClientRect().right,
        "a name too long to fit may use the chevron's empty start",
      ).toBeCloseTo(
        busy!.querySelector("wt-icon")!.getBoundingClientRect().left -
          parseFloat(getComputedStyle(button).columnGap) +
          tokenLength(busy!, "--wt-space-1"),
        0,
      );
      const names = busy!.querySelector(".floor-counter-names")!;
      const number = t("find_page.order_number").replace("{number}", "40");
      const walker = document.createTreeWalker(names, NodeFilter.SHOW_TEXT);
      let token = walker.nextNode();
      while (token && token.textContent !== number) token = walker.nextNode();
      expect(token).not.toBeNull();
      const range = document.createRange();
      range.selectNodeContents(token!);
      expect.soft(range.getClientRects().length, number).toBe(1);
      if (locale === "es")
        expect
          .soft(busy!.querySelector("dt")!.textContent)
          .toBe(t("counter.floor_ready").split(" ")[0]);
    },
  );

  it("lines All zones' Key up with the room cards' end and off every card, even one with a long name and an alert dot", async () => {
    await pageAt(1280, 800);
    const billed = {
      ...table("t3", "z2", 2),
      signals: [{ kind: "bill_requested" as const, requestedAt: new Date().toISOString() }],
    };
    const el = await mount({
      zones: [zones[0]!, { ...zones[1]!, name: "Covered terrace beside the winter garden" }],
      tables: [tables[0]!, tables[1]!, billed],
      wideFloor: true,
      allZones: true,
    });
    const cards = () => [...el.shadowRoot!.querySelectorAll(".overview-room")];
    await expect.poll(() => cards().length).toBe(2);
    const dot = cards()[1]!.querySelector('[data-floor-alert-dot][data-mark="bill"]')!;
    expect(getComputedStyle(dot)).toMatchObject({ width: "12px", height: "12px" });
    const button = keyButton(keys(el)[0]!).getBoundingClientRect();
    expect(button.width).toBeGreaterThan(0);
    for (const card of cards())
      expect(overlaps(button, card.getBoundingClientRect()), card.textContent!).toBe(false);
    expect(button.right).toBeCloseTo(cards()[1]!.getBoundingClientRect().right, 1);
    const tap = keys(el)[0]!.shadowRoot!.querySelector(".tap")!;
    expect(tap.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      parseFloat(getComputedStyle(tap).getPropertyValue("--wt-tap-min")),
    );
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
    const listed = await mount({ allZones: true });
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
