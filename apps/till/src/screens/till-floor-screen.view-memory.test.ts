import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import "./till-floor-screen.js";
import "../widgets/till-shell.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import type { FloorView } from "../state/floor-view-memory.js";

function zone(id: string, name: string): FloorZone {
  return {
    id,
    name,
    displayOrder: 0,
    active: true,
    closesAt: null,
    closed: false,
    hasPlan: id === "z1",
    layoutSetName: null,
    layoutDue: null,
    serviceMode: "table_tab",
  };
}

function table(id: string, zoneId: string, placed: boolean): TableState {
  return {
    id,
    label: id.slice(1),
    shortName: id.slice(1),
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
          placement: { x: 2, y: 3, width: 8, height: 8, shape: "rect", rotation: 0 },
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

// z1 has a table on the map, so it defaults to Map; z2 has none, so it defaults to List.
const zones = [zone("z1", "Terrace"), zone("z2", "Bar")];
const tables = [table("t1", "z1", true), table("t5", "z2", false)];

async function mount(props: Record<string, unknown> = {}): Promise<TillFloorScreen> {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    zones,
    tables,
    ...props,
  });
  return el;
}

const viewOf = (el: TillFloorScreen): FloorView =>
  el.shadowRoot!.querySelector("wt-floor-map") === null ? "list" : "map";

afterEach(cleanupWidgets);

describe("till-floor-screen: List or Map for each zone", () => {
  it("uses the plan where available, ignoring a previous List or Map choice", async () => {
    const el = await mount({
      selectedZoneId: "z1",
      viewMemory: { read: (id: string) => (id === "z1" ? "list" : "map") },
    });
    expect(viewOf(el)).toBe("map");
    el.selectedZoneId = "z2";
    await el.updateComplete;
    expect(viewOf(el)).toBe("list");
  });

  it("pages through an unplanned room and an empty room, leaving the view choices alone", async () => {
    const el = await mount({
      zones: [
        zones[0],
        { ...zones[1], displayOrder: 1 },
        { ...zone("z3", "Empty"), displayOrder: 2 },
      ],
    });
    el.shadowRoot!.querySelector<HTMLElement>(".screen")!.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect
      .poll(() => el.shadowRoot!.querySelector("[aria-live]")?.textContent?.trim())
      .toBe("Bar");
    expect(viewOf(el)).toBe("list");
    await userEvent.keyboard("{ArrowRight}");
    expect(el.shadowRoot!.querySelector("[aria-live]")?.textContent?.trim()).toBe("Empty");
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(el.shadowRoot!.querySelector("[aria-live]")?.textContent?.trim()).toBe("Terrace");
    expect(viewOf(el)).toBe("map");
  });

  it("leaves the room alone when the till shell has covered Floor", async () => {
    const { el: shell } = await mountWidget<HTMLElementTagNameMap["till-shell"]>("till-shell", {
      activeScreen: "floor",
    });
    const el = await mount({ selectedZoneId: "z1" });
    const drill = document.createElement("button");
    drill.slot = "drill";
    drill.textContent = "Find a bill";
    shell.append(el, drill);
    await vi.waitFor(() => expect(el.assignedSlot?.parentElement?.inert).toBe(true));
    drill.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(viewOf(el)).toBe("map");
    expect(el.shadowRoot!.querySelector("wt-floor-map")?.fitKey).toBe("z1");
  });
});
