import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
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

function table(id: string, zoneId: string, x: number, placed = true): TableState {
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
          placement: { x, y: 3, width: 2, height: 2, shape: "round", rotation: 0 },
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

const zones = [zone("z1", "Comedor", 0), zone("z2", "Terraza", 1)];
const tables = [table("t1", "z1", 2), table("t2", "z1", 6), table("t3", "z2", 2)];

afterEach(async () => {
  cleanupWidgets();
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
    expect(sheet.heading).toBe("Key");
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
