import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "../widgets/test-helpers.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import "./till-floor-screen.js";
import type { FloorZone, TableState } from "../api/floor-api.js";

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

afterEach(async () => {
  cleanupWidgets();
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

  it("lines All zones' Key up with the room cards' end and off every card, even one with a long name and a badge", async () => {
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
    expect(cards()[1]!.querySelector(".floor-zone-mark")).not.toBeNull();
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
      const room = Array.from({ length: columns * rows }, (_, i) =>
        table(`r${i}`, "z1", 0, true, {
          x: (i % columns) * 10,
          y: Math.floor(i / columns) * 10,
          width: 8,
          height: 8,
          shape: "rect",
          rotation: 0,
        }),
      );
      const el = await mount({ wideFloor: true, tables: room });
      el.style.height = `${height - 138}px`;
      const map = el.shadowRoot!.querySelector("wt-floor-map")!;
      const button = keyButton(keys(el)[0]!);
      const drawn = () => [...map.shadowRoot!.querySelectorAll('[part="table"]')];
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
  ])("beside the map's notices at $width x $height", ({ width, height, wideFloor }) => {
    async function mountSized(props: Partial<TillFloorScreen>) {
      await pageAt(width, height);
      const el = await mount({ wideFloor, ...props });
      el.style.height = `${height - (wideFloor ? 138 : 100)}px`;
      await frames();
      return el;
    }

    it.each(["en", "es-ES"] as const)(
      "leaves Try again and the Key pressable (%s)",
      async (lang) => {
        setLocale(lang);
        const el = await mountSized({ offlineAt: Date.now() });
        const notice = el.shadowRoot!.querySelector(".map-card > .first-read-notice")!;
        const retry = notice.querySelector("[data-floor-retry]")!;
        const button = keyButton(keys(el)[0]!);
        expect(overlaps(notice.getBoundingClientRect(), keys(el)[0]!.getBoundingClientRect())).toBe(
          false,
        );
        expect(pressedAt(retry)).toContain(retry);
        expect(pressedAt(button)).toContain(button);
      },
    );

    it.each([
      "T1 has a booking at 14:30.",
      "The long table beside the winter garden has a booking at 14:30. ".repeat(4),
    ])("keeps the Key off a booking refusal: %s", async (booking) => {
      const el = await mountSized({});
      const map = el.shadowRoot!.querySelector("wt-floor-map")!;
      const before = map.getBoundingClientRect().toJSON();
      Object.assign(el, { refusal: { booking } });
      await el.updateComplete;
      await frames();
      const refusal = el.shadowRoot!.querySelector(".map-card > [data-floor-refusal]")!;
      expect(refusal.getBoundingClientRect().height).toBeGreaterThan(0);
      expect(overlaps(refusal.getBoundingClientRect(), keys(el)[0]!.getBoundingClientRect())).toBe(
        false,
      );
      expect(pressedAt(keyButton(keys(el)[0]!))).toContain(keyButton(keys(el)[0]!));
      expect(map.getBoundingClientRect().toJSON()).toEqual(before);
    });
  });

  it("puts no Key on a list, which draws no table colours", async () => {
    await pageAt(390, 844);
    const listed = await mount({ allZones: true });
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
