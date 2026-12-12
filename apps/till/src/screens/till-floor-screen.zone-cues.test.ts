import { afterEach, expect, it } from "vitest";
import { cleanupWidgets, floorRoomControls, mountWidget } from "../widgets/test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { seated, table } from "../../test/party-app-fixture.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import type { TillFloorScreen } from "./till-floor-screen.js";
import "./till-floor-screen.js";

const now = Date.parse("2026-09-30T20:00:00Z");
const since = new Date(now - 4 * 60_000).toISOString();
const zones: FloorZone[] = ["Room", "Terrace"].map((name, displayOrder) => ({
  id: name.toLowerCase(),
  name,
  displayOrder,
  active: true,
  closed: false,
  closesAt: null,
  hasPlan: false,
  layoutSetName: null,
  layoutDue: null,
  serviceMode: "table_tab",
}));

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

async function terraceMark(tables: TableState[]): Promise<HTMLElement | null> {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", { now, zones, tables });
  return (await floorRoomControls(el)).querySelector('[data-floor-zone="terrace"] [data-mark]');
}

it.each([
  ["en", "Forgotten 4 min"],
  ["es", "Olvidado 4 min"],
])(
  "marks the most urgent table in another room, including tables off its plan, in %s",
  async (language, forgotten) => {
    setLocale(language);
    const mark = await terraceMark([
      seated({
        id: "waiting-bill",
        zoneId: "terrace",
        signals: [{ kind: "bill_requested", requestedAt: since }],
      }),
      seated({
        id: "late-dish",
        zoneId: "terrace",
        timingBand: "forgotten",
        waitingSince: since,
        today: null,
      }),
    ]);
    expect(mark?.dataset.mark).toBe("forgotten");
    expect(mark?.textContent?.trim()).toBe(forgotten);
  },
);

it("names the due course in another room", async () => {
  setLocale("en");
  const mark = await terraceMark([
    seated(
      { zoneId: "terrace" },
      { reminder: { groupId: "g", dueAt: since, courseName: "Mains" } },
    ),
  ]);
  expect(mark?.dataset.mark).toBe("fire");
  expect(mark?.textContent).toContain("Fire the mains");
});

it("leaves held, seated, reserved and free tables without an urgent cue", async () => {
  const mark = await terraceMark([
    seated(
      { zoneId: "terrace", signals: [{ kind: "held", count: 2 }] },
      {
        reminder: { groupId: "g", dueAt: new Date(now + 60_000).toISOString() },
      },
    ),
    seated({ zoneId: "terrace" }),
    table({ zoneId: "terrace", nextReservation: { time: "21:30" } }),
    table({ zoneId: "terrace" }),
  ]);
  expect(mark).toBeNull();
});
