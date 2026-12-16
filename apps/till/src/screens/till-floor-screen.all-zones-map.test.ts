import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import { page, userEvent } from "vitest/browser";
import { fitSmallMap, type WtFloorMap } from "@waitron/ui";
import { focusByKeyboard } from "@waitron/ui/src/test-helpers.js";
import { seated, table, zone } from "../../test/party-app-fixture.js";
import { noOrderWarning } from "../../test/table-warning.js";
import { pendingTransfer } from "../../test/department-transfer.js";
import type { TableState } from "../api/floor-api.js";
import type { CounterZoneSummary } from "../state/counter-zone-summaries.js";
import { floorViewChoices } from "../state/floor-view-memory.js";
import { floorToastStyles } from "../widgets/floor-bar-styles.js";
import {
  cleanupWidgets,
  distance,
  drawnLines,
  expectNoA11yViolations,
  floorRoomControls,
  mountWidget,
  pageAt,
  paintedPoints,
  resetPage,
  rgb,
  rgbContrast,
  tokenColour,
  tokenLength,
} from "../widgets/test-helpers.js";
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
const body = (el: TillFloorScreen) =>
  el.closest("till-shell")!.shadowRoot!.querySelector<HTMLElement>(".body")!;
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

/** Every uncaught error on the page. Chromium reports a ResizeObserver loop as one, which fails no
 * test by itself, and Vitest stops failing on the rest while this listener is on. */
const pageErrors: string[] = [];
const onPageError = (event: ErrorEvent) => void pageErrors.push(event.message);
beforeAll(() => window.addEventListener("error", onPageError));
afterAll(() => window.removeEventListener("error", onPageError));

beforeEach(() => vi.restoreAllMocks());
afterEach(async () => {
  cleanupWidgets();
  await resetPage();
  expect(pageErrors.splice(0), "uncaught page errors").toEqual([]);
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

  it("fades a small map whole, and a block's fill alone, while the box can't be reached", async () => {
    const late = { ...cramped[0]!, timingBand: "overdue" as const };
    const el = await mount({ tables: [roomy, late, cramped[1]!] });
    const faded = () =>
      [smallMap(el, "z1")!, card(el, "z2"), card(el, "z1")].map(
        (piece) => getComputedStyle(piece).opacity,
      );
    expect(isBlock(el, "z2")).toBe(true);
    expect(faded()).toEqual(["1", "1", "1"]);
    el.offlineAt = now;
    await settle(el);
    expect(faded()).toEqual(["0.55", "1", "1"]);
  });

  describe("held sideways", () => {
    const tall = [tableAt("t5", "z1", 2, 5), tableAt("t6", "z1", 2, 5, 40)];
    const squarish = [tableAt("t5", "z1", 2), tableAt("t6", "z1", 14, 8, 20)];
    const wideRow = [2, 14, 26].map((x, at) => tableAt(`t${at + 5}`, "z1", x, 6));
    const onlyRoom = (inRoom: TableState[]) => ({ zones: [zones[0]!], tables: inRoom });

    it("draws a room as a block when its whole map would not show, and as a map again upright", async () => {
      const el = await mount(onlyRoom(tall), 667, 900);
      const shown = () => [smallMap(el, "z1") !== null, isBlock(el, "z1")];
      expect(shown()).toEqual([true, false]);
      await page.viewport(667, 375);
      await settle(el);
      expect(shown()).toEqual([false, true]);
      await page.viewport(667, 900);
      await settle(el);
      expect(shown()).toEqual([true, false]);
    });

    it("shrinks a room's map until its card just fills the page", async () => {
      const el = await mount(onlyRoom(squarish), 667, 375);
      const inner = nameButton(el, "z1")!.getBoundingClientRect().width;
      const free = fitSmallMap(
        squarish.map(({ today }) => today!.placement!),
        inner,
      )!;
      expect(free.height).toBeGreaterThan(body(el).clientHeight);
      expect(smallMap(el, "z1")).not.toBeNull();
      expect(
        Math.abs(card(el, "z1").getBoundingClientRect().height - body(el).clientHeight),
      ).toBeLessThan(0.05);
    });

    it("keeps a short wide room's map at its own height, whole on the page", async () => {
      const el = await mount(onlyRoom(wideRow), 667, 375);
      expect(smallMap(el, "z1")!.getBoundingClientRect().height).toBeCloseTo(150, 1);
      expect(card(el, "z1").getBoundingClientRect().height).toBeLessThan(body(el).clientHeight);
    });

    it("changes no card when the notice or a transfer arrives", async () => {
      const el = await mount({ zones, tables: [...squarish, ...cramped], counterCards }, 667, 375);
      const cards = () =>
        ["z1", "z2"].map((id) => [isBlock(el, id), card(el, id).getBoundingClientRect().height]);
      const before = cards();
      expect(before.map(([block]) => block)).toEqual([false, true]);
      const shown = body(el).clientHeight;
      Object.assign(el, { offlineAt: now, incomingTransfers: [pendingTransfer] });
      await settle(el);
      expect(root(el).querySelector(".first-read-notice")!.checkVisibility()).toBe(true);
      expect(root(el).querySelectorAll("[data-transfer-job]")).toHaveLength(1);
      expect([body(el).clientHeight, cards()]).toEqual([shown, before]);
    });

    it("leaves the page the same height whether its rooms are maps or blocks", async () => {
      const el = await mount(onlyRoom(squarish), 667, 375);
      const shown = body(el).clientHeight;
      expect(body(el).scrollHeight).toBeGreaterThan(shown);
      el.tables = tall;
      await settle(el);
      expect(isBlock(el, "z1")).toBe(true);
      expect(body(el).scrollHeight).toBe(shown);
      expect(body(el).clientHeight).toBe(shown);
    });
  });

  describe("its blocks side by side when held sideways, one to a row upright", () => {
    const sizes = [
      [667, 375],
      [780, 360],
    ] as const;
    const names = ["Dining room", "Terrace", "Bar seating", "Patio", "Garden"];
    const block = (zoneId: string) => [
      tableAt(`a${zoneId}`, zoneId, 2, 4),
      tableAt(`b${zoneId}`, zoneId, 2, 4, 62),
    ];
    const map = (zoneId: string) =>
      [2, 14, 26].map((x, at) => tableAt(`${at}${zoneId}`, zoneId, x, 6));
    /** One room for each kind given, `z1` onwards. */
    const rooms = (kinds: readonly (typeof block)[], first = names[0]!) => ({
      zones: kinds.map((_, at) => ({
        ...zone,
        id: `z${at + 1}`,
        name: at === 0 ? first : names[at]!,
        displayOrder: at,
        hasPlan: true,
      })),
      tables: kinds.flatMap((kind, at) => kind(`z${at + 1}`)),
    });
    const drawnPieces = (el: TillFloorScreen) =>
      [...root(el).querySelectorAll(".overview-stack > :not(.overview-name-probe)")].map(
        (piece) => ({
          name:
            piece
              .querySelector("[data-floor-overview-zone]")
              ?.getAttribute("data-floor-overview-zone") ??
            (piece.matches(".floor-counter-cards") ? "counters" : piece.localName),
          box: piece.getBoundingClientRect(),
        }),
      );
    /** What is drawn, a list for each row from the top, each row from its start. */
    const rows = (el: TillFloorScreen) => {
      const byTop = new Map<number, ReturnType<typeof drawnPieces>>();
      for (const piece of drawnPieces(el))
        byTop.set(piece.box.top, [...(byTop.get(piece.box.top) ?? []), piece]);
      return [...byTop]
        .sort(([a], [b]) => a - b)
        .map(([, row]) => row.sort((a, b) => a.box.left - b.box.left).map(({ name }) => name));
    };
    /** Passes when nothing moves and no room changes between map and block for 24 frames. */
    async function expectStill(el: TillFloorScreen) {
      const drawn = () =>
        JSON.stringify(
          drawnPieces(el).map(({ name, box }) => [
            name,
            name.startsWith("z") && isBlock(el, name),
            box,
          ]),
        );
      const first = drawn();
      for (let frame = 0; frame < 24; frame += 1) {
        await new Promise(requestAnimationFrame);
        expect(drawn(), `frame ${frame}`).toBe(first);
      }
    }

    describe.each(sizes)("at %i x %i", (width, height) => {
      it.each([
        [1, [["z1"]]],
        [2, [["z1", "z2"]]],
        [3, [["z1", "z2", "z3"]]],
        [4, [["z1", "z2", "z3"], ["z4"]]],
        [
          5,
          [
            ["z1", "z2", "z3"],
            ["z4", "z5"],
          ],
        ],
      ])("fills its rows with %i blocks, three at most", async (count, expected) => {
        const el = await mount(
          {
            ...rooms(Array(count).fill(block)),
            counterCards,
            incomingTransfers: [pendingTransfer],
          },
          width,
          height,
        );
        const drawn = rows(el);
        expect(drawn.slice(2, -1)).toEqual(expected);
        expect([drawn[1], drawn.at(-1)]).toEqual([["till-floor-key"], ["counters"]]);
        const stack = root(el).querySelector(".overview-stack")!.getBoundingClientRect();
        for (const row of expected) {
          const boxes = row.map((id) => card(el, id).getBoundingClientRect());
          expect(boxes[0]!.left).toBeCloseTo(stack.left, 1);
          expect(Math.abs(boxes.at(-1)!.right - stack.right)).toBeLessThan(0.1);
          for (const box of boxes) {
            expect(Math.abs(box.width - boxes[0]!.width)).toBeLessThan(0.1);
            expect(box.width).toBeGreaterThanOrEqual(176);
            expect(box.height).toBe(56);
          }
        }
        for (const { name, box } of drawnPieces(el))
          if (name === "ul" || name === "counters")
            expect(box.width, name).toBeCloseTo(stack.width, 1);
        const button = root(el)
          .querySelector("till-floor-key")!
          .shadowRoot!.querySelector("wt-button")!
          .getBoundingClientRect();
        expect(button.right).toBeCloseTo(stack.right, 1);
        await expectStill(el);
      });

      it("gives a map its whole row and lets no block jump ahead of it", async () => {
        const el = await mount(rooms([block, map, block, block, map]), width, height);
        expect(rows(el)).toEqual([["till-floor-key"], ["z1"], ["z2"], ["z3", "z4"], ["z5"]]);
        expect(["z1", "z2", "z3", "z4", "z5"].map((id) => isBlock(el, id))).toEqual([
          true,
          false,
          true,
          true,
          false,
        ]);
        await expectStill(el);
      });

      it("keeps a full row for a room with no placed tables, between blocks", async () => {
        const bare = (zoneId: string) => [unplaced(`a${zoneId}`, zoneId)];
        const el = await mount(rooms([block, bare, block, block]), width, height);
        expect([smallMap(el, "z2"), isBlock(el, "z2")]).toEqual([null, false]);
        expect(["z1", "z3", "z4"].map((id) => isBlock(el, id))).toEqual([true, true, true]);
        expect(rows(el)).toEqual([["till-floor-key"], ["z1"], ["z2"], ["z3", "z4"]]);
        const stack = root(el).querySelector(".overview-stack")!.getBoundingClientRect();
        expect(card(el, "z2").getBoundingClientRect().width).toBeCloseTo(stack.width, 1);
        await expectStill(el);
      });

      it("decides each room from a whole row's width, however narrow the first block is", async () => {
        const el = await mount(rooms([block, block, block, map]), width, height);
        expect(card(el, "z1").getBoundingClientRect().width).toBeLessThan(260);
        expect(isBlock(el, "z4")).toBe(false);
        const inner = nameButton(el, "z4")!.getBoundingClientRect().width;
        const fit = fitSmallMap(
          map("z4").map(({ today }) => today!.placement!),
          inner,
        )!;
        expect(
          Math.abs(smallMap(el, "z4")!.getBoundingClientRect().height - fit.height),
        ).toBeLessThan(0.05);
        await expectStill(el);
      });

      it("limits a map's height by one line of a name, however the first block's name wraps", async () => {
        const pageTall = (zoneId: string) => [
          tableAt(`a${zoneId}`, zoneId, 2),
          tableAt(`b${zoneId}`, zoneId, 14, 8, 16),
        ];
        const long = "The covered terrace beside the old harbour wall and the lighthouse";
        const el = await mount(rooms([block, block, block, pageTall], long), width, height);
        expect(drawnLines(nameButton(el, "z1")!.querySelector("span")!).length).toBeGreaterThan(1);
        expect(isBlock(el, "z4")).toBe(false);
        expect(
          Math.abs(card(el, "z4").getBoundingClientRect().height - body(el).clientHeight),
        ).toBeLessThan(0.05);
        await expectStill(el);
      });

      it.each([
        ["phone turns", height, width],
        ["page gets shorter", width, 900],
      ])("turns maps into blocks as the %s, and back", async (_, uprightWidth, uprightHeight) => {
        const tall = (zoneId: string) => [
          tableAt(`a${zoneId}`, zoneId, 2, 5),
          tableAt(`b${zoneId}`, zoneId, 2, 5, 28),
        ];
        const el = await mount(rooms([tall, tall, tall]), uprightWidth, uprightHeight);
        const upright = [["till-floor-key"], ["z1"], ["z2"], ["z3"]];
        const areBlocks = () => ["z1", "z2", "z3"].map((id) => isBlock(el, id));
        expect([rows(el), areBlocks()]).toEqual([upright, [false, false, false]]);
        await expectStill(el);
        const heights = () => drawnPieces(el).map(({ box }) => box.height);
        const before = heights();
        await page.viewport(width, height);
        await settle(el);
        expect([rows(el), areBlocks()]).toEqual([
          [["till-floor-key"], ["z1", "z2", "z3"]],
          [true, true, true],
        ]);
        await expectStill(el);
        await page.viewport(uprightWidth, uprightHeight);
        await settle(el);
        expect([rows(el), areBlocks(), heights()]).toEqual([
          upright,
          [false, false, false],
          before,
        ]);
        await expectStill(el);
      });

      it.each([
        ["English", "The covered terrace beside the old harbour wall and the lighthouse"],
        ["Spanish", "Terraza cubierta junto a la antigua muralla del puerto y el faro"],
      ])("at large text keeps its row equally tall round a long %s name", async (_, long) => {
        const el = await mount(rooms([block, block, block], long), width, height, { scale: 130 });
        expect(rows(el)).toEqual([["till-floor-key"], ["z1", "z2", "z3"]]);
        const boxes = ["z1", "z2", "z3"].map((id) => card(el, id).getBoundingClientRect());
        expect(new Set(boxes.map((box) => box.height)).size).toBe(1);
        const label = nameButton(el, "z1")!.querySelector("span")!;
        expect(drawnLines(label).length).toBeGreaterThan(1);
        const inner = label.getBoundingClientRect();
        const padding = tokenLength(root(el), "--wt-space-3");
        expect(inner.top - boxes[0]!.top).toBeGreaterThanOrEqual(padding);
        expect(boxes[0]!.bottom - inner.bottom).toBeGreaterThanOrEqual(padding);
        expect(inner.right).toBeLessThanOrEqual(boxes[0]!.right - padding);
        expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
        // The short name's block is as tall, and takes a tap over all of it.
        const { left, right, top, bottom } = boxes[1]!;
        for (const [x, y] of [
          [left + 0.5, (top + bottom) / 2],
          [right - 0.5, (top + bottom) / 2],
          [(left + right) / 2, top + 0.5],
          [(left + right) / 2, bottom - 0.5],
        ] as const)
          expect(root(el).elementFromPoint(x, y)).toBe(nameButton(el, "z2"));
        await expectStill(el);
      });
    });

    it("puts three to a row in a 799 px window with the usual page padding", async () => {
      const el = await mount(rooms([block, block, block, block, block]), 799, 375);
      expect(rows(el)).toEqual([["till-floor-key"], ["z1", "z2", "z3"], ["z4", "z5"]]);
    });

    it("never puts four to a row on a page with room for four", async () => {
      // As the page's own phone rule does here under a 20 px browser default font.
      document.body.style.setProperty("--wt-page-padding", "var(--wt-space-2)");
      onTestFinished(() => void document.body.style.removeProperty("--wt-page-padding"));
      const el = await mount(rooms([block, block, block, block, block]), 799, 430);
      const stack = root(el).querySelector(".overview-stack")!.getBoundingClientRect();
      expect(stack.width).toBeGreaterThanOrEqual(752);
      expect(rows(el)).toEqual([["till-floor-key"], ["z1", "z2", "z3"], ["z4", "z5"]]);
      await expectStill(el);
    });

    it("puts two to a row where a third would be too narrow", async () => {
      const el = await mount(rooms([block, block, block]), 568, 320);
      expect(rows(el)).toEqual([["till-floor-key"], ["z1", "z2"], ["z3"]]);
      await expectStill(el);
    });

    it.each([
      [1, false],
      [2, false],
      [3, false],
      [1, true],
      [2, true],
      [3, true],
    ])(
      "keeps one full row a piece upright with two counters, %i rooms and a transfer: %s",
      async (count, transfer) => {
        const el = await mount({
          ...rooms(Array(count).fill(block)),
          counterCards: [counterCards[0]!, { ...counterCards[0]!, id: "c2", name: "Back" }],
          incomingTransfers: transfer ? [pendingTransfer] : [],
        });
        const ids = ["z1", "z2", "z3"].slice(0, count);
        expect(rows(el).slice(transfer ? 2 : 1)).toEqual([...ids.map((id) => [id]), ["counters"]]);
        const stack = root(el).querySelector(".overview-stack")!.getBoundingClientRect();
        for (const { name, box } of drawnPieces(el))
          if (name !== "till-floor-key") expect([name, box.width]).toEqual([name, stack.width]);
      },
    );

    it.each([
      [390, 844],
      [667, 900],
      [768, 1024],
    ])("keeps one block to a row upright at %i x %i", async (width, height) => {
      const el = await mount(rooms([block, block, block]), width, height);
      expect(["z1", "z2", "z3"].map((id) => isBlock(el, id))).toEqual([true, true, true]);
      expect(rows(el)).toEqual([["till-floor-key"], ["z1"], ["z2"], ["z3"]]);
    });
  });

  it.each([
    [360, 780],
    [390, 844],
    [640, 900],
    [641, 900],
    [667, 375],
    [768, 1024],
    [799, 900],
  ])("keeps the offline notice off the Key and the cards at %i x %i", async (width, height) => {
    const el = await mount({ offlineAt: now }, width, height);
    const notice = root(el).querySelector(".first-read-notice")!.getBoundingClientRect();
    const key = root(el).querySelector("till-floor-key")!.getBoundingClientRect();
    expect(notice.height).toBeGreaterThan(0);
    expect(key.height).toBeGreaterThan(0);
    expect(key.top).toBeGreaterThanOrEqual(notice.bottom);
    expect(card(el, "z1").getBoundingClientRect().top).toBeGreaterThanOrEqual(key.bottom);
  });

  it("leaves the offline notice floating over the List of a small tablet", async () => {
    const el = await mount({ offlineAt: now }, 768, 1024);
    await press(el);
    expect(viewOf(el)).toBe("list");
    const anchor = root(el).querySelector(".offline-notice-anchor")!;
    expect(anchor.getBoundingClientRect().height).toBe(0);
    expect(getComputedStyle(anchor.firstElementChild!).position).toBe("absolute");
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

  const CLASSIC_SCROLLBAR = 15;
  function adoptInDocument(sheet: CSSStyleSheet): () => void {
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    const drop = () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((one) => one !== sheet);
    };
    onTestFinished(drop);
    return drop;
  }
  function giveClassicScrollbar(el: TillFloorScreen): HTMLElement {
    const shell = el.closest("till-shell")!.shadowRoot!;
    const classic = new CSSStyleSheet();
    classic.replaceSync(`.body::-webkit-scrollbar { width: ${CLASSIC_SCROLLBAR}px; }`);
    shell.adoptedStyleSheets = [...shell.adoptedStyleSheets, classic];
    return body(el);
  }

  it("keeps a classic scrollbar's room free on the Map alone", async () => {
    adoptInDocument(floorToastStyles.styleSheet!);
    const el = await mount();
    const scroller = giveClassicScrollbar(el);
    const kept = () => scroller.offsetWidth - scroller.clientWidth;
    expect(kept()).toBe(15);
    await press(el);
    expect(kept()).toBe(0);
    await press(el);
    expect(kept()).toBe(15);
    el.allZones = false;
    await settle(el);
    expect(kept()).toBe(0);
  });

  /** Headless Chromium hides a scrollbar and gives it no room unless a gutter is kept: this border
   * takes what is missing. */
  function drawStandInScrollbar(scroller: HTMLElement): void {
    scroller.style.borderInlineEnd = "";
    const kept = scroller.offsetWidth - scroller.clientWidth;
    if (scroller.scrollHeight > scroller.clientHeight)
      scroller.style.borderInlineEnd = `${CLASSIC_SCROLLBAR - kept}px solid transparent`;
  }

  it("never turns a map into a block and back as a classic scrollbar comes and goes", async () => {
    adoptInDocument(floorToastStyles.styleSheet!);
    const noRoomKept = new CSSStyleSheet();
    noRoomKept.replaceSync("till-shell { --till-body-scrollbar-gutter: auto !important; }");
    const keepRoom = adoptInDocument(noRoomKept);
    const atCutoff = [tableAt("t2", "z2", 2, 6), tableAt("t3", "z2", 36, 6, 30)];
    const el = await mount({ zones: [zones[1]!], tables: atCutoff }, 390, 470);
    const scroller = giveClassicScrollbar(el);
    const cardWidth = () => nameButton(el, "z2")!.getBoundingClientRect().width;
    const isMapAt = (width: number) =>
      fitSmallMap(
        atCutoff.map(({ today }) => today!.placement!),
        width,
      )!.isMap;
    expect(isMapAt(cardWidth())).toBe(true);
    expect(isMapAt(cardWidth() - CLASSIC_SCROLLBAR)).toBe(false);
    expect(isBlock(el, "z2"), "the page is tall enough for the map").toBe(false);
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);

    const changes = async () => {
      let [count, before] = [0, isBlock(el, "z2")];
      for (let frame = 0; frame < 24; frame += 1) {
        drawStandInScrollbar(scroller);
        await new Promise(requestAnimationFrame);
        const block = isBlock(el, "z2");
        if (block !== before) count += 1;
        before = block;
      }
      return count;
    };
    expect(await changes(), "changes with no room kept").toBeGreaterThan(5);
    keepRoom();
    await settle(el);
    expect(await changes(), "changes with the room kept").toBe(0);
  });

  it("draws one ring round a focused block, the card's own", async () => {
    const el = await mount();
    const rings = (zoneId: string) =>
      [card(el, zoneId), nameButton(el, zoneId)!].map(
        (piece) => getComputedStyle(piece).outlineStyle,
      );
    await focusByKeyboard(nameButton(el, "z2")!);
    expect(isBlock(el, "z2")).toBe(true);
    expect(rings("z2")).toEqual(["solid", "none"]);
    await focusByKeyboard(nameButton(el, "z1")!);
    expect(isBlock(el, "z1")).toBe(false);
    expect(rings("z1")).toEqual(["solid", "solid"]);
  });

  for (const width of [390, 360]) {
    it(`at ${width} px draws every table at the size that decided between map and block`, async () => {
      const wideRow = [2, 14, 26].map((x, at) => tableAt(`t${at + 6}`, "z2", x, 6));
      const placed: Record<string, TableState[]> = {
        z1: [roomy, tableAt("t5", "z1", 14, 8, 20)],
        z2: wideRow,
        z3: [tableAt("t9", "z3", 2)],
      };
      const el = await mount(
        {
          zones: [...zones, { ...zone, id: "z3", name: "Patio", displayOrder: 2, hasPlan: true }],
          tables: Object.values(placed).flat(),
        },
        width,
      );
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
      // One table, as large as it is ever drawn, with two squares above and below.
      expect(smallMap(el, "z3")!.getBoundingClientRect().height).toBeCloseTo(180, 1);
    });
  }
});

describe("All zones on a phone: a block's colours", () => {
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const ready = (minutes: number): Partial<TableState> => ({
    signals: [
      {
        kind: "ready",
        byStation: [
          {
            stationId: "bar",
            stationName: "Bar",
            count: 2,
            oldestReadyAt: ago(minutes),
            readyWarningAfterMinutes: 3,
          },
        ],
      },
    ],
  });
  const draft = {
    billId: "wo-4",
    billNumber: 1,
    ownerId: "p1",
    ownerName: "Ana",
    lineCount: 2,
    savedAt: ago(4),
  };
  it.each([true, false])(
    "restores the pencil without a new read (all zones %s)",
    async (allZones) => {
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
      onTestFinished(() => {
        vi.useRealTimers();
      });
      vi.setSystemTime(now + 59_000);
      const row = {
        ...seated({ today: roomy.today }, { unsentDrafts: [{ ...draft, savedAt: ago(0) }] }),
        floorPerson: "p2",
      };
      const el = await mount({ allZones, selectedZoneId: "z1", tables: [row, ...cramped] });
      Object.assign(el, { now: undefined });
      await settle(el);
      const map = () =>
        (allZones ? smallMap(el, "z1") : root(el).querySelector<WtFloorMap>("wt-floor-map"))!;
      const look = () => [
        map().tables[0]!.fill,
        !!map().shadowRoot!.querySelector('[part="unsent"]'),
      ];
      expect(look()).toEqual(["calm", false]);
      await vi.advanceTimersByTimeAsync(2_000);
      await settle(el);
      expect(look()).toEqual(["seated", true]);
      const room = allZones
        ? card(el, "z1")
        : (await floorRoomControls(el)).querySelector('[data-floor-zone="z1"]')!;
      expect(room.querySelector('[data-mark="not-sent"]')).not.toBeNull();
    },
  );
  it("uses a small pencil on an All zones map", async () => {
    const el = await mount({
      tables: [seated({ today: roomy.today }, { unsentDrafts: [draft] }), ...cramped],
    });
    const mark = smallMap(el, "z1")!.shadowRoot!.querySelector('[part="unsent"]')!;
    expect(mark.getBoundingClientRect().width).toBe(14);
    expect(mark.querySelector("wt-icon")!.getBoundingClientRect().width).toBe(8);
  });
  const moving = { today: { ...cramped[0]!.today!, needsMoving: true } };
  const filled: [area: string, state: Partial<TableState>, fill: string, text: string][] = [
    ["ready", ready(1), "success", "on-success"],
    ["late collect", ready(9), "success", "on-success"],
    ["forgotten", { timingBand: "forgotten" }, "danger", "on-danger"],
    ["overdue", { timingBand: "overdue" }, "warning", "on-warning"],
    [
      "unavailable",
      { signals: [{ kind: "held_unavailable", groupId: "g2", lineNames: ["Flan"] }] },
      "warning",
      "on-warning",
    ],
    [
      "fire",
      seated({}, { reminder: { groupId: "g", dueAt: ago(1), courseName: "Mains" } }),
      "warning",
      "on-warning",
    ],
    ["table-warning", { signals: [noOrderWarning()] }, "warning", "on-warning"],
    [
      "bill",
      { signals: [{ kind: "bill_requested", requestedAt: ago(4) }] },
      "table-bill",
      "on-table-bill",
    ],
    ["not-sent", seated({}, { unsentDrafts: [draft] }), "table-seated", "on-table-seated"],
    [
      "delivery",
      { state: "delivery-pending", pendingDeliveries: 1 },
      "table-seated",
      "on-table-seated",
    ],
    ["waiting", { timingBand: "warm" }, "text-muted", "surface"],
  ];
  const plain: [area: string, state: Partial<TableState>][] = [
    ["clearing", { condition: "needs_clearing" }],
    ["moving", moving],
    ["quiet", {}],
  ];

  /** One cramped area for each row, named and keyed by its state. */
  function blocks(
    rows: readonly (readonly [string, Partial<TableState>, ...string[]])[],
  ): Partial<TillFloorScreen> {
    return {
      zones: rows.map(([id], displayOrder) => ({ ...zone, id, name: id, displayOrder })),
      tables: rows.flatMap(([id, state]) => {
        const first = tableAt(`1${id}`, id, 2, 4);
        return [
          { ...first, ...state, id: first.id, zoneId: id, today: state.today ?? first.today },
          tableAt(`2${id}`, id, 62, 4),
        ];
      }),
    };
  }

  it.each(["light", "dark"] as const)(
    "fills the block in its dot's colour with readable text, and leaves a quiet one plain (%s)",
    async (theme) => {
      const el = await mount(blocks([...filled, ...plain]), 390, 844, { theme });
      const colour = (name: string) => tokenColour(root(el), `--wt-color-${name}`);
      const drawn = (id: string) => {
        expect(isBlock(el, id), id).toBe(true);
        const { backgroundColor } = getComputedStyle(card(el, id));
        return [id, backgroundColor, getComputedStyle(nameButton(el, id)!).color];
      };
      expect(filled.map(([id]) => drawn(id))).toEqual(
        filled.map(([id, , fill, text]) => [id, colour(fill), colour(text)]),
      );
      expect(plain.map(([id]) => drawn(id))).toEqual(
        plain.map(([id]) => [id, colour("surface"), colour("text")]),
      );
      for (const [id] of [...filled, ...plain]) {
        const [, back, text] = drawn(id);
        expect(rgbContrast(text!, back!), id).toBeGreaterThanOrEqual(4.5);
      }
      await expectNoA11yViolations(root(el).querySelector<HTMLElement>(".overview-stack")!);
    },
  );

  it.each(["light", "dark"] as const)(
    "fades only the fill while the box can't be reached, the name still readable (%s)",
    async (theme) => {
      const el = await mount(blocks([...filled, ...plain]), 390, 1400, { theme });
      const states = [...filled, ...plain].map(([id]) => id);
      const string = (colour: number[]) => `rgb(${colour.join(", ")})`;
      const fills = async () => {
        const at = await paintedPoints(root(el).querySelector<HTMLElement>(".overview-stack")!);
        return new Map(
          states.map((id) => {
            const { right, top, bottom } = card(el, id).getBoundingClientRect();
            return [id, at(right - 12, (top + bottom) / 2)];
          }),
        );
      };
      const before = await fills();
      el.offlineAt = now;
      await settle(el);
      const after = await fills();
      const text = tokenColour(root(el), "--wt-color-text");
      const surface = rgb(tokenColour(root(el), "--wt-color-surface"));
      for (const id of states) {
        const name = getComputedStyle(nameButton(el, id)!).color;
        expect([name, getComputedStyle(card(el, id)).opacity], id).toEqual([text, "1"]);
        expect(rgbContrast(name, string(after.get(id)!)), id).toBeGreaterThanOrEqual(4.5);
      }
      for (const [id] of filled) {
        const half = before.get(id)!.map((part, i) => (part + surface[i]!) / 2);
        expect(distance(after.get(id)!, half), id).toBeLessThan(3);
        expect(distance(after.get(id)!, before.get(id)!), id).toBeGreaterThan(20);
      }
      for (const [id] of plain) expect(after.get(id)!, id).toEqual(before.get(id)!);
      for (const [id, line] of [
        ["late collect", "solid"],
        ["clearing", "dashed"],
        ["moving", "dashed"],
      ] as const) {
        const { outlineStyle, opacity } = getComputedStyle(card(el, id), "::before");
        expect([outlineStyle, opacity], id).toEqual([line, "0.5"]);
        expect(getComputedStyle(card(el, id)).outlineStyle, id).toBe("none");
      }
    },
  );

  it("keeps a block's focus ring at full strength while the box can't be reached", async () => {
    const el = await mount(blocks([...filled, ...plain]));
    const ring = (id: string) => {
      const { outlineStyle, outlineColor, outlineWidth, opacity } = getComputedStyle(card(el, id));
      return [outlineStyle, outlineColor, outlineWidth, opacity];
    };
    const rings = async () => {
      const all = [];
      for (const id of ["late collect", "clearing", "quiet"]) {
        await focusByKeyboard(nameButton(el, id)!);
        all.push([...ring(id), getComputedStyle(card(el, id), "::before").outlineStyle]);
      }
      return all;
    };
    const before = await rings();
    expect(before[0]![0]).toBe("solid");
    el.offlineAt = now;
    await settle(el);
    expect(await rings()).toEqual(before);
  });

  it("edges clearing and moving in amber dashes and a collect that has waited too long in solid amber", async () => {
    const el = await mount(blocks([...filled, ...plain]));
    const amber = tokenColour(root(el), "--wt-color-warning");
    const edge = (id: string) => {
      const { outlineStyle, outlineColor, outlineWidth, borderTopColor } = getComputedStyle(
        card(el, id),
      );
      return outlineStyle === "none"
        ? "none"
        : [outlineStyle, outlineColor, parseFloat(outlineWidth), borderTopColor];
    };
    const width = tokenLength(root(el), "--wt-field-line-width-active");
    const none = "rgba(0, 0, 0, 0)";
    expect(edge("clearing")).toEqual(["dashed", amber, width, none]);
    expect(edge("moving")).toEqual(["dashed", amber, width, none]);
    expect(edge("late collect")).toEqual(["solid", amber, width, none]);
    expect(edge("ready")).toBe("none");
    expect(edge("quiet")).toBe("none");
    expect(getComputedStyle(card(el, "quiet")).borderTopColor).toBe(
      tokenColour(root(el), "--wt-color-border"),
    );
    nameButton(el, "waiting")!.focus();
    await userEvent.tab();
    expect(root(el).activeElement).toBe(nameButton(el, "clearing"));
    expect(getComputedStyle(card(el, "clearing")).outlineStyle).toBe("solid");
  });

  it("draws no dot on a block, keeping its words for a screen reader", async () => {
    const el = await mount({ ...blocks(filled.slice(2, 3)) });
    const button = nameButton(el, "forgotten")!;
    expect(root(el).querySelector("[data-floor-alert-dot]")).toBeNull();
    await expect
      .element(page.getByRole("button", { name: "forgotten Forgotten", exact: true }))
      .toBe(button);
    const words = button.querySelector(".floor-alert-text")!.getBoundingClientRect();
    expect([words.width, words.height]).toEqual([1, 1]);
    el.tables = [{ ...tableAt("t1", "forgotten", 2), timingBand: "forgotten" }];
    await settle(el);
    expect(isBlock(el, "forgotten")).toBe(false);
    expect(nameButton(el, "forgotten")!.querySelector("[data-floor-alert-dot]")).not.toBeNull();
    expect(getComputedStyle(card(el, "forgotten")).backgroundColor).toBe(
      tokenColour(root(el), "--wt-color-surface"),
    );
  });

  it.each(["overdue", "quiet"])("opens from the very edge of a block (%s)", async (id) => {
    const el = await mount(blocks([...filled, ...plain].filter(([area]) => area === id)));
    const { left, right, top, bottom } = card(el, id).getBoundingClientRect();
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];
    for (const [across, down] of [
      [left + 0.5, y],
      [right - 0.5, y],
      [x, top + 0.5],
      [x, bottom - 0.5],
    ] as const)
      expect(root(el).elementFromPoint(across, down)).toBe(nameButton(el, id));
  });

  it("wraps a long name at 130% text inside its block", async () => {
    const over = blocks(filled.slice(2, 3));
    const name = "The covered terrace beside the old harbour wall and the lighthouse";
    const el = await mount({ ...over, zones: [{ ...over.zones![0]!, name }] }, 360, 844, {
      scale: 130,
    });
    const block = card(el, "forgotten");
    const label = nameButton(el, "forgotten")!.querySelector("span")!;
    expect(isBlock(el, "forgotten")).toBe(true);
    expect(drawnLines(label).length).toBeGreaterThan(1);
    const [outer, inner] = [block.getBoundingClientRect(), label.getBoundingClientRect()];
    const padding = tokenLength(root(el), "--wt-space-3");
    expect(inner.top - outer.top).toBeGreaterThanOrEqual(padding);
    expect(outer.bottom - inner.bottom).toBeGreaterThanOrEqual(padding);
    expect(inner.right).toBeLessThanOrEqual(outer.right - padding);
    expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
  });
});
