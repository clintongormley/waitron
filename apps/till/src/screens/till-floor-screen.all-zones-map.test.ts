import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fitSmallMap, type WtFloorMap } from "@waitron/ui";
import { table, zone } from "../../test/party-app-fixture.js";
import { pendingTransfer } from "../../test/department-transfer.js";
import type { TableState } from "../api/floor-api.js";
import type { CounterZoneSummary } from "../state/counter-zone-summaries.js";
import { floorViewChoices } from "../state/floor-view-memory.js";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "../widgets/test-helpers.js";
import type { TillShell } from "../widgets/till-shell.js";
import "../widgets/till-shell.js";
import { ALL_ZONES_KEY } from "./floor-zone-paging.js";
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
const unplaced = (id: string, zoneId: string) => table({ id, label: id.slice(1), zoneId });

const roomy = tableAt("t1", "z1", 2);
/** Far enough apart that a phone's card would draw them under 44 px. */
const cramped = [tableAt("t2", "z2", 2, 4), tableAt("t3", "z2", 62, 4)];
const tables = [roomy, ...cramped];
const counterCards: CounterZoneSummary[] = [
  { id: "c1", name: "Front", ready: [], preparing: 0, parked: 0 },
];

function store() {
  const kept = new Map<string, string>();
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
}
const identity = { origin: "https://box", deviceId: "phone" };

async function mount(over: Partial<TillFloorScreen> = {}, width = 390, height = 844) {
  await pageAt(width, height);
  const { el: shell } = await mountWidget<TillShell>("till-shell", { activeScreen: "floor" });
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
  // The card's width is read by a ResizeObserver, which answers after the next layout.
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
  await el.updateComplete;
}

const root = (el: TillFloorScreen) => el.shadowRoot!;
const toggle = (el: TillFloorScreen) =>
  el.closest("till-shell")!.shadowRoot!.querySelector<HTMLElement>("[data-view-toggle]");
async function press(el: TillFloorScreen): Promise<void> {
  await userEvent.click(toggle(el)!);
  await settle(el);
}
const nameButton = (el: TillFloorScreen, zoneId: string) =>
  root(el).querySelector<HTMLButtonElement>(`[data-floor-overview-zone="${zoneId}"]`);
const card = (el: TillFloorScreen, zoneId: string) => nameButton(el, zoneId)!.closest("article")!;
const smallMap = (el: TillFloorScreen, zoneId: string) =>
  card(el, zoneId).querySelector<WtFloorMap>("wt-floor-map");
const viewOf = (el: TillFloorScreen) =>
  nameButton(el, "z1") !== null
    ? "map"
    : root(el).querySelector("[data-floor-job-list]") !== null
      ? "list"
      : "neither";
const isBlock = (el: TillFloorScreen, zoneId: string) =>
  card(el, zoneId).hasAttribute("data-overview-block");

beforeEach(() => vi.restoreAllMocks());
afterEach(async () => {
  cleanupWidgets();
  await resetPage();
});

describe("All zones on a phone: Map or List", () => {
  it("opens on Map, with a List button that shows the jobs and a Map button back", async () => {
    const el = await mount();
    expect(viewOf(el)).toBe("map");
    expect(toggle(el)?.textContent?.trim()).toBe("List");
    await press(el);
    expect(viewOf(el)).toBe("list");
    expect(root(el).querySelector("till-floor-key")).toBeNull();
    expect(toggle(el)?.textContent?.trim()).toBe("Map");
    await press(el);
    expect(viewOf(el)).toBe("map");
  });

  it("stays the list with no button when no seating area has a placed table, even with Map remembered", async () => {
    const viewMemory = floorViewChoices(store(), identity);
    viewMemory.remember(ALL_ZONES_KEY, "map");
    const counter = { ...zone, id: "c9", name: "Bar", serviceMode: "prepay" as const };
    const el = await mount({
      viewMemory,
      zones: [...zones, counter],
      tables: [unplaced("t1", "z1"), unplaced("t2", "z2"), tableAt("t9", "c9", 2)],
    });
    expect(viewOf(el)).toBe("list");
    expect(toggle(el)).toBeNull();
    el.tables = tables;
    await settle(el);
    expect(viewOf(el)).toBe("map");
    expect(toggle(el)).not.toBeNull();
  });

  it("remembers the device's choice for the next start", async () => {
    const storage = store();
    const el = await mount({ viewMemory: floorViewChoices(storage, identity) });
    await press(el);
    cleanupWidgets();
    const next = await mount({ viewMemory: floorViewChoices(storage, identity) });
    expect(viewOf(next)).toBe("list");
    await press(next);
    expect(floorViewChoices(storage, identity).read(ALL_ZONES_KEY)).toBe("map");
  });

  it("keeps the choice through a wide till, which offers no button and draws its own cards", async () => {
    const viewMemory = floorViewChoices(store(), identity);
    viewMemory.remember(ALL_ZONES_KEY, "list");
    const el = await mount({ viewMemory }, 799, 900);
    expect(viewOf(el)).toBe("list");
    const read = vi.spyOn(viewMemory, "read");
    const remember = vi.spyOn(viewMemory, "remember");
    await page.viewport(800, 900);
    await vi.waitFor(() => expect(root(el).querySelector("[data-floor-overview]")).not.toBeNull());
    await settle(el);
    expect(toggle(el)).toBeNull();
    expect(smallMap(el, "z2")).not.toBeNull();
    expect(root(el).querySelector("[data-overview-block]")).toBeNull();
    expect(read).not.toHaveBeenCalledWith(ALL_ZONES_KEY);
    expect(remember).not.toHaveBeenCalled();
    await page.viewport(799, 900);
    await vi.waitFor(() => expect(root(el).querySelector("[data-floor-overview]")).toBeNull());
    await settle(el);
    expect(viewOf(el)).toBe("list");
  });

  it("leaves a room's choice alone, and a room's leaves All zones' alone", async () => {
    const viewMemory = floorViewChoices(store(), identity);
    const el = await mount({ viewMemory });
    const roomView = () => (root(el).querySelector("[data-floor-map]") ? "map" : "list");
    await press(el);
    expect(viewMemory.read("z1")).toBeUndefined();
    el.allZones = false;
    await settle(el);
    expect(roomView()).toBe("map");
    el.allZones = true;
    await settle(el);
    await press(el);
    expect(viewOf(el)).toBe("map");
    el.allZones = false;
    await settle(el);
    await press(el);
    expect(roomView()).toBe("list");
    expect([viewMemory.read("z1"), viewMemory.read(ALL_ZONES_KEY)]).toEqual(["list", "map"]);
    el.allZones = true;
    await settle(el);
    expect(viewOf(el)).toBe("map");
  });
});

describe("All zones on a phone: the Map page", () => {
  it("runs transfers, the Key, the areas in zone order, then the counters, with no help bubble", async () => {
    const el = await mount({ counterCards, incomingTransfers: [pendingTransfer] });
    const pieces = [
      ...root(el).querySelectorAll(
        "[data-transfer-job], till-floor-key, [data-floor-overview-zone], [data-floor-overview-counter]",
      ),
    ];
    expect(
      pieces.map(
        (piece) =>
          piece.getAttribute("data-floor-overview-zone") ??
          piece.getAttribute("data-floor-overview-counter") ??
          piece.localName,
      ),
    ).toEqual(["li", "till-floor-key", "z1", "z2", "c1"]);
    const tops = pieces.map((piece) => piece.getBoundingClientRect().top);
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    expect(root(el).querySelector(".actions wt-help-tooltip")).toBeNull();
    await press(el);
    expect(root(el).querySelector(".actions wt-help-tooltip")).not.toBeNull();
    expect(root(el).querySelectorAll("[data-transfer-job]")).toHaveLength(1);
  });

  it("shows the offline notice and a refusal", async () => {
    const el = await mount({ offlineAt: now });
    expect(viewOf(el)).toBe("map");
    const retry = root(el).querySelector("[data-floor-retry]")!;
    expect(retry.checkVisibility()).toBe(true);
    Object.assign(el, { offlineAt: undefined, refusal: "Could not do that." });
    await settle(el);
    expect(viewOf(el)).toBe("map");
    expect(root(el).querySelector("[data-floor-refusal]")?.textContent?.trim()).toBe(
      "Could not do that.",
    );
  });

  it("draws a cramped area as a 56 px block and one with no placed tables as its name alone", async () => {
    const warned = { ...cramped[0]!, condition: "needs_clearing" as const };
    const el = await mount({
      zones: [...zones, { ...zone, id: "z3", name: "Patio", displayOrder: 2, hasPlan: false }],
      tables: [roomy, warned, cramped[1]!, unplaced("t4", "z3")],
    });
    expect([smallMap(el, "z1") !== null, isBlock(el, "z1")]).toEqual([true, false]);
    expect([smallMap(el, "z2"), isBlock(el, "z2")]).toEqual([null, true]);
    expect(card(el, "z2").getBoundingClientRect().height).toBeCloseTo(56);
    expect(nameButton(el, "z2")!.textContent).toMatch(/Terrace\s*\S+/);
    expect([smallMap(el, "z3"), isBlock(el, "z3")]).toEqual([null, false]);
    expect(nameButton(el, "z3")!.textContent?.trim()).toBe("Patio");
  });

  it.each([
    ["map card", "z1"],
    ["block", "z2"],
  ])("a tap anywhere on a %s opens its area", async (_, zoneId) => {
    const el = await mount();
    expect(isBlock(el, zoneId)).toBe(zoneId === "z2");
    const { width, height } = card(el, zoneId).getBoundingClientRect();
    await userEvent.click(nameButton(el, zoneId)!, {
      position: { x: width / 2, y: height / 2 },
      force: true,
    });
    await settle(el);
    expect(el.allZones).toBe(false);
    expect(root(el).querySelector<WtFloorMap>("[data-floor-map]")?.fitKey).toBe(zoneId);
  });

  it("turns a map into a block and back as a table moves, keeping focus on the area's name", async () => {
    const el = await mount();
    const button = nameButton(el, "z1")!;
    button.focus();
    expect(smallMap(el, "z1")).not.toBeNull();
    el.tables = [...tables, tableAt("t5", "z1", 80)];
    await settle(el);
    expect([smallMap(el, "z1"), isBlock(el, "z1")]).toEqual([null, true]);
    expect(root(el).activeElement).toBe(button);
    el.tables = tables;
    await settle(el);
    expect([smallMap(el, "z1") !== null, isBlock(el, "z1")]).toEqual([true, false]);
    expect(root(el).activeElement).toBe(button);
  });

  it("keeps measuring when another area becomes the first, and after the screen leaves the page", async () => {
    const el = await mount();
    el.zones = [zones[1]!];
    await settle(el);
    await page.viewport(760, 844);
    await settle(el);
    const before = isBlock(el, "z2");
    expect(before).toBe(true);
    el.tables = [tableAt("t2", "z2", 2, 4), tableAt("t3", "z2", 40, 4)];
    await settle(el);
    expect(smallMap(el, "z2")).not.toBeNull();
    const shell = el.closest("till-shell")!;
    el.remove();
    await page.viewport(390, 844);
    shell.append(el);
    await settle(el);
    expect(isBlock(el, "z2")).toBe(true);
  });

  for (const width of [390, 360]) {
    it(`at ${width} px draws every table at the size that decided between map and block`, async () => {
      const wideRow = [2, 14, 26].map((x, at) => tableAt(`t${at + 6}`, "z2", x, 6));
      const placed: Record<string, TableState[]> = {
        z1: [roomy, tableAt("t5", "z1", 14, 8, 20)],
        z2: wideRow,
      };
      const el = await mount({ tables: Object.values(placed).flat() }, width);
      for (const [zoneId, inArea] of Object.entries(placed)) {
        const map = smallMap(el, zoneId)!;
        const inner = nameButton(el, zoneId)!.getBoundingClientRect().width;
        const placements = inArea.map((one) => one.today!.placement!);
        const fit = fitSmallMap(placements, inner)!;
        const drawn = map.getBoundingClientRect();
        expect(drawn.width).toBeCloseTo(inner, 2);
        expect(Math.abs(drawn.height - fit.height)).toBeLessThan(0.05);
        const xs = placements.map(({ x, width: wide }) => [x, x + wide]).flat();
        const ys = placements.map(({ y, height }) => [y, y + height]).flat();
        const scale = Math.min(
          15,
          inner / (Math.max(...xs) - Math.min(...xs) + 4),
          fit.height / (Math.max(...ys) - Math.min(...ys) + 4),
        );
        for (const { id, today } of inArea) {
          const shape = map.shadowRoot!.querySelector(`[data-table-id="${id}"]`)!;
          const { width: wide } = shape.getBoundingClientRect();
          expect(Math.abs(wide - today!.placement!.width * scale)).toBeLessThan(0.05);
        }
      }
      // Three tables in a row: the map is shorter than a room's own map may be.
      expect(smallMap(el, "z2")!.getBoundingClientRect().height).toBeLessThan(132);
    });
  }
});
