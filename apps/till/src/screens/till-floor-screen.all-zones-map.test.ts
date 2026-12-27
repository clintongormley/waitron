import { counterZoneSummaries } from "../state/counter-zone-summaries.js";
import { billRooms } from "./floor-overview.js";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import "../widgets/notice-strip.js";
import { userEvent } from "vitest/browser";
import { currentLocale, setLocale } from "../i18n/t.js";
import type { WtFloorMap } from "@waitron/ui";
import { seated, table, zone } from "../../test/party-app-fixture.js";
import { toCorrect } from "../../test/table-warning.js";
import type { TableState } from "../api/floor-api.js";
import {
  cleanupWidgets,
  mountWidget,
  pageAt,
  PHONE_FONT,
  resetPage,
  usePhoneFont,
} from "../widgets/test-helpers.js";
import type { TillShell } from "../widgets/till-shell.js";
import "../widgets/till-shell.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import "./till-floor-screen.js";

const now = Date.parse("2026-11-28T12:00:00Z");
const zones = [
  { ...zone, id: "z1", name: "Dining room", displayOrder: 0, hasPlan: true },
  { ...zone, id: "z2", name: "Terrace", displayOrder: 1, hasPlan: true },
];

function tableAt(id: string, zoneId: string, x: number, size = 8, y = 3): TableState {
  return table({
    id,
    label: id.slice(1),
    shortName: id.slice(1),
    zoneId,
    today: {
      placement: { x, y, width: size, height: size, shape: "rect", rotation: 0 },
      seats: 4,
      fixed: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 0,
    },
  });
}
const roomy = tableAt("t1", "z1", 2);
/** Far enough apart that a phone's card would draw them under 44 px. */
const cramped = [tableAt("t2", "z2", 2, 4), tableAt("t3", "z2", 62, 4)];
const tables = [roomy, ...cramped];
async function mount(
  over: Partial<TillFloorScreen> = {},
  width = 390,
  height = 844,
  { theme, scale }: { theme?: "light" | "dark"; scale?: number } = {},
) {
  await pageAt(width, height, scale);
  const { el: shell } = await mountWidget<TillShell>(
    "till-shell",
    { activeScreen: "floor" },
    theme,
  );
  const el = document.createElement("till-floor-screen");
  Object.assign(el, {
    useFloorFooter: true,
    tablesAnswered: true,
    allZones: true,
    zones,
    tables,
    now,
    setAllZones: (all: boolean) => {
      el.allZones = all;
    },
    ...over,
  });
  shell.append(el);
  await settle(el);
  return el;
}

async function settle(el: TillFloorScreen): Promise<void> {
  await el.updateComplete;
  await el.closest("till-shell")!.updateComplete;
  // The column's width is read after one frame's layout and drawn in the next frame.
  for (let frame = 0; frame < 3; frame += 1) await new Promise(requestAnimationFrame);
  await el.updateComplete;
}

const root = (el: TillFloorScreen) => el.shadowRoot!;
const currentPage = (el: TillFloorScreen) =>
  el
    .closest("till-shell")!
    .shadowRoot!.querySelector('button[aria-current="page"]')
    ?.textContent?.trim();

afterEach(async () => {
  cleanupWidgets();
  await resetPage();
});

it("shows room rows on All zones and opens a room with its key", async () => {
  const el = await mount({});
  const rows = () => [
    ...root(el).querySelectorAll<HTMLElementTagNameMap["wt-choice-tile"]>(
      "wt-choice-tile[data-floor-overview-zone]",
    ),
  ];
  expect(getComputedStyle(rows()[0]!.shadowRoot!.querySelector('[part="label"]')!).fontSize).toBe(
    "17px",
  );
  expect(rows().map((row) => [row.label, row.hint])).toEqual([
    ["Dining room", "1 free"],
    ["Terrace", "2 free"],
  ]);
  expect(root(el).querySelector("[data-floor-overview] h2")).toBeNull();
  expect(currentPage(el)).toBe("Tables");
  expect(root(el).querySelector("wt-floor-map, till-floor-key, [data-floor-job-list]")).toBeNull();
  await userEvent.click(rows()[0]!);
  await settle(el);
  expect(root(el).querySelector("till-floor-key")).not.toBeNull();
  const title = root(el).querySelector("h1")!;
  expect(title.getBoundingClientRect().height).toBe(60);
  const surface = root(el).appendChild(document.createElement("span"));
  surface.style.background = "var(--wt-color-surface)";
  expect(getComputedStyle(title).backgroundColor).toBe(getComputedStyle(surface).backgroundColor);
  el.bills = true;
  await settle(el);
  expect(root(el).querySelector("[data-floor-job-list]")).not.toBeNull();
  el.bills = false;
  el.allZones = true;
  el.tables = [];
  await settle(el);
  expect(rows().map((row) => row.hint)).toEqual(["0 free", "0 free"]);
  expect(currentPage(el)).toBe("Tables");
});

it("shows Forgotten before Late and Late before Collect on home", async () => {
  const ready = { ...roomy, readyToServe: 2 };
  const late = table({ id: "late", zoneId: "z1", timingBand: "overdue" });
  const forgotten = table({ id: "forgotten", zoneId: "z1", timingBand: "forgotten" });
  const el = await mount({ tables: [ready, late, forgotten] });
  const row = root(el).querySelector('[data-floor-overview-zone="z1"]')!;
  expect(row.getAttribute("data-mark")).toBe("forgotten");
  el.tables = [ready, late];
  await settle(el);
  expect(row.getAttribute("data-mark")).toBe("overdue");
  el.tables = [ready];
  await settle(el);
  expect(row).toHaveProperty("hint", "Collect");
});

it("shows only a due home booking below higher alerts", async () => {
  const el = await mount({
    tables: [
      { ...roomy, nextReservation: { time: "20:30", due: true } },
      { ...cramped[0]!, nextReservation: { time: "19:30" } },
    ],
  });
  const row = root(el).querySelector('[data-floor-overview-zone="z1"]')!;
  expect(row).toHaveProperty("hint", "Booking due at 20:30");
  expect(row.getAttribute("data-mark")).toBe("reserved");
  expect(root(el).querySelector('[data-floor-overview-zone="z2"]')!.hasAttribute("data-mark")).toBe(
    false,
  );
  el.tables = [
    {
      ...roomy,
      timingBand: "forgotten",
      waitingSince: new Date(now - 60_000).toISOString(),
      nextReservation: { time: "20:30", due: true },
    },
  ];
  await settle(el);
  expect(row.getAttribute("data-mark")).toBe("forgotten");
});
function partPaidOrder() {
  return {
    id: "parked",
    orderNumber: 51,
    label: "Parked coffee",
    zoneId: "bar",
    partyId: null,
    billNumber: null,
    billName: null,
    items: [],
    tableLabel: "Terrace 4",
    signals: [],
    counts: { ordered: 1, unsent: 1, held: 0, waiting: 0, ready: 0 },
    total: "2.00",
    outstanding: "1.00",
    hasPayments: true,
    openedAt: "2026-11-27T09:00:00.000Z",
  };
}

it("keeps a part-paid parked order’s balance to the right on a narrow phone", async () => {
  const language = currentLocale();
  onTestFinished(() => setLocale(language));
  setLocale("ca-ES");
  const order = { ...partPaidOrder(), total: "7.80", outstanding: "3.90", parkedBy: "David" };
  const el = await mount(
    {
      counterCards: [
        { id: "bar", name: "Bar", ready: [], preparing: 0, parked: 1, parkedOrders: [order] },
      ],
    },
    360,
    800,
  );
  const row = root(el).querySelector("[data-parked]")!;
  expect(row.querySelector(".counter-list-row")).not.toBeNull();
  const hint = row.querySelector(".meta")!;
  const label = row.querySelector(".number")!;
  expect(hint.getBoundingClientRect().left).toBeGreaterThan(label.getBoundingClientRect().right);
  expect(row.getBoundingClientRect().height).toBe(64);
});

const parkedOrder = partPaidOrder();
it("groups open parties once in room order and skips rooms with only clearing or deliveries", () => {
  const joined = { id: "joined", tableIds: ["a", "b"], billCount: 2 };
  const rooms = billRooms(
    [...zones, { id: "empty", name: "Patio" }].map(({ id, name }) => ({ key: id, name })),
    [
      seated({ id: "c", zoneId: "z2" }),
      seated({ id: "a", zoneId: "z1" }, joined),
      seated({ id: "b", zoneId: "z1" }, joined),
      roomy,
      table({ id: "clear", zoneId: "empty", condition: "needs_clearing" }),
      table({ id: "deliver", zoneId: "empty", state: "delivery-pending" }),
    ],
  );
  expect(rooms.map(({ name, tables }) => [name, tables.map((t) => t.id)])).toEqual([
    ["Dining room", ["a"]],
    ["Terrace", ["c"]],
  ]);
});

it("keeps home to parked orders while Bills includes unpaid named orders once", () => {
  const placed = {
    id: "sent",
    zoneId: "bar",
    label: "Joe",
    orderNumber: 52,
    openedAt: parkedOrder.openedAt,
    items: [],
    counts: { ...parkedOrder.counts, unsent: 0, waiting: 1 },
    status: "placed" as const,
    total: "3.00",
    readyAt: null,
    settledAt: null,
    collectedAt: null,
    canHandOver: false,
    serviceMode: "ticket_then_pay" as const,
    movableDishes: [],
  };
  const [bar] = counterZoneSummaries(
    [{ id: "bar", name: "Bar" }],
    [
      placed,
      { ...placed, id: "paid", status: "settled", settledAt: placed.openedAt, serviceMode: null },
    ],
    [
      parkedOrder,
      { ...parkedOrder, id: "sent", sentAt: placed.openedAt },
      { ...parkedOrder, id: "party", partyId: "p" },
    ],
    "",
  );
  expect(bar!.parkedOrders).toEqual([parkedOrder]);
  expect(bar!.billOrders).toEqual([parkedOrder, placed]);
});

it("shows parked balances and disables retrieval below the offline retry", async () => {
  const parkedOrder = partPaidOrder();
  const el = await mount({
    offlineAt: now,
    counterCards: [
      {
        id: "bar",
        name: "Bar",
        ready: [],
        preparing: 0,
        parked: 2,
        parkedOrders: [
          {
            ...parkedOrder,
            id: "other",
            orderNumber: 52,
            outstanding: "-3.00",
            openedAt: "2026-11-27T08:59:00.000Z",
          },
          {
            ...parkedOrder,
            formerNumbers: [41],
            openedAt: "2026-11-27T08:00:00.000Z",
            parkedBy: "Morgan",
            parkedAt: "2026-11-28T11:57:00.000Z",
          },
        ],
      },
    ],
  });
  expect(
    [...root(el).querySelectorAll("[data-floor-overview] h2")].map((h) => h.textContent),
  ).toEqual(["Counters", "Seating", "Parked"]);
  const retry = root(el).querySelector("[data-floor-retry]")!;
  expect(retry.checkVisibility()).toBe(true);
  expect(retry.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    root(el).querySelector("[data-floor-overview-zone]")!.getBoundingClientRect().top,
  );
  const row = root(el).querySelector("[data-parked]")!;
  expect(row.textContent).toContain("Morgan · 3 min");
  expect(row).toHaveProperty("inert", true);
  expect(Number(getComputedStyle(row).opacity)).toBeLessThan(1);
  expect(row.querySelector(".number")!.textContent!.trim()).toBe("No. 51 (was 41) · Terrace 4");
  const hint = row.querySelector(".meta")!;
  const balance = hint.querySelector(".amount-due")!;
  expect(hint.textContent!.trim().replace(/\s+/g, " ")).toBe("€2.00 €1.00 to pay");
  expect(getComputedStyle(balance).fontSize).toBe("12px");
  expect(getComputedStyle(hint).fontSize).toBe("14px");
  expect(getComputedStyle(hint).color).not.toBe(getComputedStyle(balance).color);
  expect(
    root(el).querySelector('[data-parked="other"] .meta')!.textContent!.trim().replace(/\s+/g, " "),
  ).toBe("€2.00 Overpaid €3.00");
  Object.assign(el, { offlineAt: undefined, refusal: "Could not do that." });
  await settle(el);
  expect(row).toHaveProperty("inert", false);
  expect(root(el).querySelector("[data-floor-refusal]")?.textContent?.trim()).toBe(
    "Could not do that.",
  );
});

it.each([100, 130])("keeps the sold-out alert inside the room at %i percent", async (scale) => {
  const language = currentLocale();
  try {
    setLocale("es");
    await usePhoneFont();
    const name = scale === 100 ? "Patio" : "The garden terrace by the swimming pool";
    const el = await mount(
      {
        zones: [{ ...zones[0]!, name }],
        tables: [
          { ...roomy, signals: [{ kind: "held_unavailable", groupId: "g", lineNames: ["Soup"] }] },
        ],
      },
      360,
      844,
      { scale },
    );
    const row = root(el).querySelector("[data-floor-overview-zone][data-mark]")!;
    const box = row.getBoundingClientRect();
    const label = row.shadowRoot!.querySelector('[part="label"]')!;
    const hint = row.shadowRoot!.querySelector('[part="hint"]')!;
    expect(label.textContent).toContain(name);
    for (const part of [label, hint]) {
      expect(getComputedStyle(part).fontFamily).toBe(PHONE_FONT);
      const range = document.createRange();
      range.selectNodeContents(part);
      const rect = range.getBoundingClientRect();
      expect(rect.width).toBeGreaterThan(0);
      expect(rect.left).toBeGreaterThanOrEqual(box.left);
      expect(rect.right).toBeLessThanOrEqual(box.right);
      expect(rect.top).toBeGreaterThanOrEqual(box.top);
      expect(rect.bottom).toBeLessThanOrEqual(box.bottom);
      if (scale === 100) expect(range.getClientRects()).toHaveLength(1);
    }
    if (scale === 100)
      expect(hint.getBoundingClientRect().top).toBeLessThan(label.getBoundingClientRect().bottom);
  } finally {
    setLocale(language);
  }
});

it("scrolls the last room above the bar on a sideways phone", async () => {
  const rooms = Array.from({ length: 18 }, (_, i) => ({
    ...zone,
    id: String(i),
    name: "Room " + i,
    displayOrder: i,
  }));
  const el = await mount({ zones: rooms, tables: [] }, 844, 390);
  const shell = el.closest("till-shell")!;
  shell.style.minHeight = "0";
  Object.assign(shell.parentElement!.style, {
    display: "flex",
    flexDirection: "column",
    height: "100%",
  });
  await settle(el);
  const rows = root(el).querySelectorAll("[data-floor-overview-zone]");
  expect(rows).toHaveLength(rooms.length);
  const last = rows[rows.length - 1]!;
  const bar = shell.shadowRoot!.querySelector("footer")!;
  expect(last.getBoundingClientRect().bottom).toBeGreaterThan(bar.getBoundingClientRect().top);
  last.scrollIntoView({ block: "end", behavior: "instant" });
  expect(last.getBoundingClientRect().height).toBeGreaterThan(0);
  expect(last.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(bar.getBoundingClientRect().top);
  expect(bar.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
});

it.each([true, false])(
  "restores the unsent mark without a new read (all zones %s)",
  async (allZones) => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    vi.setSystemTime(now + 59_000);
    const draft = {
      billId: "wo-4",
      billNumber: 1,
      ownerId: "p1",
      ownerName: "Ana",
      lineCount: 2,
      savedAt: new Date(now).toISOString(),
    };
    const row = {
      ...seated({ today: roomy.today }, { unsentDrafts: [draft] }),
      floorPerson: "p2",
    };
    const el = await mount({ allZones, selectedZoneId: "z1", tables: [row, ...cramped] });
    Object.assign(el, { now: undefined });
    await settle(el);
    const look = () => {
      if (allZones)
        return root(el).querySelector('[data-floor-overview-zone="z1"]')!.getAttribute("data-mark");
      const map = root(el).querySelector<WtFloorMap>("wt-floor-map")!;
      return [map.tables[0]!.fill, !!map.shadowRoot!.querySelector('[part="unsent"]')];
    };
    expect(look()).toEqual(allZones ? null : ["calm", false]);
    await vi.advanceTimersByTimeAsync(2_000);
    await settle(el);
    expect(look()).toEqual(allZones ? "not-sent" : ["seated", true]);
  },
);

it("opens Bills with the room rows above parked orders and shows Tables on return", async () => {
  const counterCards = counterZoneSummaries([{ id: "bar", name: "Bar" }], [], [parkedOrder], "");
  const el = await mount({ tables: [roomy, seated({ zoneId: "z2" })], counterCards, bills: true });
  expect(root(el).querySelector("h1")?.textContent).toBe("All zones");
  expect([...root(el).querySelectorAll("h2")].map((h) => h.textContent)).toEqual([
    "Terrace",
    "Parked",
  ]);
  expect(
    [...root(el).querySelectorAll("[data-floor-table]")].map((t) =>
      t.getAttribute("data-floor-table"),
    ),
  ).toEqual(["t4"]);
  const tableOpened = vi.fn();
  el.addEventListener("open-table", tableOpened);
  await userEvent.click(root(el).querySelector<HTMLElement>("[data-floor-table]")!);
  expect(tableOpened.mock.calls[0]![0].detail).toMatchObject({ tableId: "t4", seated: true });
  const order = root(el).querySelector<HTMLElement>("[data-parked]")!;
  expect(order.querySelector(".number")!.textContent!.trim()).toBe("No. 51 · Terrace 4");
  const opened = vi.fn();
  el.addEventListener("open-parked", opened);
  await userEvent.click(order.querySelector<HTMLElement>(".summary")!);
  expect(opened.mock.calls[0]![0].detail).toEqual({ id: "parked", zoneId: "bar" });
  expect(currentPage(el)).toBe("Bills");
  el.bills = false;
  await settle(el);
  expect(root(el).querySelector("[data-floor-overview-zone]")).not.toBeNull();
});

it("keeps Find a bill on empty Bills and shows the room jobs while paging", async () => {
  const el = await mount({ bills: true });
  expect(root(el).querySelector(".empty-read-message")?.textContent).toBe("No open bills");
  expect(root(el).querySelector("[data-find-bill]")?.getAttribute("aria-label")).toBe(
    "Find a bill",
  );
  el.allZones = false;
  el.selectedZoneId = "z1";
  await settle(el);
  expect(root(el).querySelector("[data-floor-job-list]")).not.toBeNull();
  expect(root(el).querySelector("[data-find-bill]")).toBeNull();
});

it.each([360, 1024])("keeps the Bills search fixed while the bills scroll at %i", async (width) => {
  const orders = Array.from({ length: 36 }, (_, i) =>
    seated({ id: "t" + i, zoneId: "z1" }, { id: "p" + i, tableIds: ["t" + i] }),
  );
  const el = await mount({ tables: orders, bills: true, wideFloor: width === 1024 }, width, 640);
  const list = root(el).querySelector<HTMLElement>("[data-bills]")!;
  const search = root(el).querySelector<HTMLElement>("[data-find-bill]")!;
  expect(search.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  const field = search.querySelector('wt-input[variant="outlined"]');
  const input = field?.shadowRoot?.querySelector("input");
  expect(input?.type).toBe("search");
  expect(input?.placeholder).toBe("Find a bill");
  expect(list.querySelectorAll(width === 1024 ? ".card" : ".floor-job-table")).toHaveLength(36);
  const top = search.getBoundingClientRect().top;
  expect(getComputedStyle(search).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  list.scrollTop = 150;
  expect(list.scrollTop).toBeGreaterThan(0);
  expect(search.getBoundingClientRect().top).toBe(top);
  expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth);
});

it("can leave Bills after widening the window", async () => {
  const el = await mount({ bills: true });
  await pageAt(1024, 768);
  el.wideFloor = true;
  await settle(el);
  expect(currentPage(el)).toBe("Bills");
  el.allZones = false;
  el.selectedZoneId = "z1";
  await settle(el);
  expect(
    root(el).querySelector(".screen > .grid [data-floor-table]")?.getAttribute("data-floor-table"),
  ).toBe("t1");
  el.bills = false;
  await settle(el);
  expect(root(el).querySelector("wt-floor-map")).not.toBeNull();
  expect(currentPage(el)).toBe("Tables");
});

it("opens a named held bill with its ready state", async () => {
  const sent = {
    ...parkedOrder,
    tableLabel: undefined,
    label: "Sam",
    sentAt: parkedOrder.openedAt,
    counts: { ...parkedOrder.counts, unsent: 0, ready: 1 },
  };
  const parked = { ...parkedOrder, id: "other", orderNumber: 52 };
  const counterCards = counterZoneSummaries([{ id: "bar", name: "Bar" }], [], [parked, sent], "");
  const el = await mount({ bills: true, counterCards });
  const row = root(el).querySelector<HTMLElement>("[data-waiting-order] .summary")!;
  expect(row?.querySelector(".number")?.textContent?.trim()).toBe("No. 51 · Sam");
  const rows = root(el).querySelectorAll<HTMLElement>("[data-waiting-order]");
  expect([...rows].map((r) => r.dataset.waitingOrder)).toEqual(["parked", "other"]);
  expect(rows[0]!.parentElement!.previousElementSibling?.textContent?.trim()).toBe(
    "Ready to hand over",
  );
  const opened = vi.fn();
  el.addEventListener("open-parked", opened);
  await userEvent.click(row);
  expect(opened.mock.calls[0]![0].detail).toEqual({ id: "parked", zoneId: "bar", ready: true });
});

it("shows additions still to send on an otherwise ready order in All zones", async () => {
  const sent = {
    ...parkedOrder,
    sentAt: new Date(now - 180000).toISOString(),
    counts: { ...parkedOrder.counts, ordered: 2, unsent: 1, ready: 1, waiting: 0 },
  };
  const counterCards = counterZoneSummaries([{ id: "bar", name: "Bar" }], [], [sent], "");
  const el = await mount({ bills: true, counterCards, tables: [] });
  const row = root(el).querySelector("[data-waiting-order] .state");
  expect(row?.textContent).toMatch(/not paid.*not sent.*3 min/);
});

it("times a late unpaid bill from sending even when parked earlier", async () => {
  const sent = {
    ...parkedOrder,
    id: "cooking",
    sentAt: new Date(now - 180000).toISOString(),
    counts: { ...parkedOrder.counts, unsent: 0, waiting: 1 },
    preparationTiming: {
      overdueAt: now - 60000,
      forgottenAt: now + 60000,
      forgottenStationName: "Bar",
    },
  };
  const counterCards = counterZoneSummaries(
    [{ id: "bar", name: "Bar" }],
    [],
    [sent, parkedOrder],
    "",
  );
  const el = await mount({ bills: true, counterCards, tables: [] });
  expect(
    [...root(el).querySelectorAll("[data-bills] h2, [data-waiting-order]")].map(
      (node) => node.getAttribute("data-waiting-order") ?? node.textContent,
    ),
  ).toEqual(["Preparing", "cooking", "Parked", "parked"]);
  const row = root(el).querySelector('[data-waiting-order="cooking"]');
  expect(getComputedStyle(row!.querySelector(".summary")!).borderTopWidth).toBe("0px");
  expect(row?.querySelector(".lateness")?.textContent?.trim()).toBe("Late 3 min");
  expect(row?.querySelector(".unpaid")?.textContent).toBe("not paid");
  expect(row?.querySelector(".amount-due")?.textContent?.trim()).toBe("€1.00 to pay");
});

it("marks a receipt to correct in amber on its table's card in Bills", async () => {
  const tables = [seated({ id: "t4", zoneId: "z1", signals: [toCorrect()] })];
  const el = await mount({ bills: true, wideFloor: true, tables }, 1024);
  const card = root(el).querySelector('[data-floor-table="t4"]')!;
  const mark = card.querySelector('[data-mark="to-correct"]')!;
  expect(mark.textContent).toBe("Receipt to correct");
  const probe = card.appendChild(document.createElement("span"));
  probe.style.color = "var(--wt-color-warning)";
  const amber = getComputedStyle(probe).color;
  probe.style.color = "var(--wt-color-on-warning)";
  expect(getComputedStyle(card).borderLeftColor).toBe(amber);
  expect(getComputedStyle(mark).backgroundColor).toBe(amber);
  expect(getComputedStyle(mark).color).toBe(getComputedStyle(probe).color);
});

it.each([390, 1024])(
  "shows a joined bill's most urgent alert and leaves the other bill calm at %i",
  async (width) => {
    const party = { id: "shared", tableIds: ["t4", "t5"] };
    const el = await mount(
      {
        bills: true,
        wideFloor: width === 1024,
        tables: [
          seated({ id: "t4", zoneId: "z1" }, party),
          seated(
            {
              id: "t5",
              zoneId: "z1",
              timingBand: "forgotten",
              waitingSince: new Date(now - 180000).toISOString(),
            },
            party,
          ),
          seated({ id: "t7", zoneId: "z2" }, { id: "other", tableIds: ["t7"] }),
        ],
      },
      width,
    );
    const card = root(el).querySelector<HTMLElement>('[data-floor-table="t4"]')!;
    expect(card.textContent).toContain("Forgotten 3 min");
    expect(card.querySelector("[data-nothing-needed]")).toBeNull();
    expect(root(el).querySelector('[data-floor-table="t7"]')!.textContent).toContain(
      "Nothing needed",
    );
    const surface = width === 1024 ? card : card.closest(".floor-job")!;
    const probe = document.createElement("span");
    probe.style.color = "var(--wt-color-danger)";
    card.append(probe);
    expect(getComputedStyle(surface).borderLeftColor).toBe(getComputedStyle(probe).color);
    if (width === 390) {
      const calm = root(el).querySelector('[data-floor-table="t7"]')!.closest(".floor-job")!;
      probe.style.color = "var(--wt-color-table-seated)";
      expect(getComputedStyle(calm).borderInlineStartColor).toBe(getComputedStyle(probe).color);
    }
  },
);

it.each([390, 1024])("keeps the printer warning above Bills at %i", async (width) => {
  const el = await mount({ bills: true, wideFloor: width === 1024 }, width);
  const host = el.closest("till-shell")!.parentElement!;
  if (width === 390) {
    host.style.setProperty("--wt-page-padding", "var(--wt-space-2)");
    host.style.padding = "var(--wt-page-padding)";
  }
  const strip = document.createElement("till-notice-strip");
  strip.slot = "notices";
  strip.notices = [
    {
      owner: "core",
      key: "printer",
      code: "printer.jobs_waiting",
      severity: "warning",
      params: { printer: "Kitchen", since: new Date(now).toISOString() },
    },
  ];
  el.closest("till-shell")!.append(strip);
  await settle(el);
  if (width === 390) expect(strip.getBoundingClientRect().left).toBe(8);
  expect(strip.getBoundingClientRect().height).toBeGreaterThan(0);
  expect(
    root(el).querySelector(".screen > h1")!.getBoundingClientRect().top,
  ).toBeGreaterThanOrEqual(strip.getBoundingClientRect().bottom);
});
