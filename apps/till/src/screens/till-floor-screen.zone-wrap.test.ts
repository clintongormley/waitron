import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import type { WtFloorMap } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import "./till-floor-screen.js";
import "../widgets/till-shell.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import { swipeRooms } from "./floor-zone-paging.js";

function zone(id: string, name: string, displayOrder: number): FloorZone {
  return {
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
  };
}

function table(id: string, zoneId: string): TableState {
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
    today: {
      placement: { x: 2, y: 3, width: 8, height: 8, shape: "rect", rotation: 0 },
      seats: 4,
      fixed: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 0,
    },
    signals: [],
    party: null,
  };
}

const three = [zone("z1", "Terrace", 0), zone("z2", "Bar", 1), zone("z3", "Patio", 2)];
const tables = [table("t1", "z1"), table("t2", "z2"), table("t3", "z3")];

async function mount(zones: FloorZone[] = three): Promise<TillFloorScreen> {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", { zones, tables });
  return el;
}

const shownZone = (el: TillFloorScreen) =>
  el.shadowRoot!.querySelector("[aria-live]")?.textContent?.trim();
const floorMap = (el: TillFloorScreen) => el.shadowRoot!.querySelector<WtFloorMap>("wt-floor-map")!;
const swipeNames = (el: TillFloorScreen) => {
  const zones = floorMap(el).swipeZones;
  return [zones?.previous?.name, zones?.next?.name];
};

afterEach(cleanupWidgets);

describe("till-floor-screen: the zones wrap round", () => {
  it("offers the last zone before the first and the first after the last", () => {
    const rooms = three.map(({ id, name }) => ({ key: id, name }));
    const names = (key: string) => {
      const swipes = swipeRooms(rooms, key, [], () => undefined, 0);
      return [swipes?.previous?.name, swipes?.next?.name];
    };
    expect(names("z1")).toEqual(["Patio", "Bar"]);
    expect(names("z2")).toEqual(["Terrace", "Patio"]);
    expect(names("z3")).toEqual(["Bar", "Terrace"]);
    expect(names("z9")).toEqual([undefined, undefined]);
    expect(swipeRooms(rooms.slice(0, 1), "z1", [], () => undefined, 0)).toEqual({
      previous: undefined,
      next: undefined,
    });
    const two = swipeRooms(rooms.slice(0, 2), "z1", [], () => undefined, 0);
    expect([two?.previous?.name, two?.next?.name]).toEqual(["Bar", "Bar"]);
  });

  it("hands the map the wrapped neighbours of the shown zone", async () => {
    const el = await mount();
    expect(shownZone(el)).toBe("Terrace");
    expect(swipeNames(el)).toEqual(["Patio", "Bar"]);
  });

  it("Left from the first zone shows the last, and Right from the last shows the first", async () => {
    const el = await mount();
    el.shadowRoot!.querySelector<HTMLElement>(".screen")!.focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(shownZone(el)).toBe("Patio");
    await userEvent.keyboard("{ArrowRight}");
    expect(shownZone(el)).toBe("Terrace");
  });

  it("an arrow beside the paging dots changes the zone, wrapping round", async () => {
    const el = await mount();
    const arrow = (side: "previous" | "next") =>
      el.shadowRoot!.querySelector<HTMLButtonElement>(
        `.floor-paging-line > button[data-page-${side}]`,
      )!;
    expect(arrow("previous").getAttribute("aria-label")).toBe("Previous: Patio");
    expect(arrow("next").getAttribute("aria-label")).toBe("Next: Bar");
    arrow("previous").click();
    await el.updateComplete;
    expect(shownZone(el)).toBe("Patio");
    await floorMap(el).updateComplete;
    arrow("next").click();
    await el.updateComplete;
    expect(shownZone(el)).toBe("Terrace");
  });

  it("draws no arrows for a single zone", async () => {
    const el = await mount(three.slice(0, 1));
    expect(el.shadowRoot!.querySelector(".floor-paging-line")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-page-previous], [data-page-next]")).toBeNull();
  });
});
