import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import {
  cleanupWidgets,
  floorRoomControls,
  mountWidget,
  pageAt,
  resetPage,
} from "../widgets/test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { seated, table } from "../../test/party-app-fixture.js";
import type { FloorZone, TableState } from "../api/floor-api.js";
import type { TillShell } from "../widgets/till-shell.js";
import "../widgets/till-shell.js";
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
afterEach(async () => {
  cleanupWidgets();
  setLocale(locale);
  await resetPage();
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

it.each(["light", "dark"] as const)(
  "draws a room's dot in its state's colour, or ringed in dashes, in the zone list and on its All zones card (%s)",
  async (theme) => {
    setLocale("en");
    await pageAt(1280, 800);
    const draft = {
      billId: "wo-4",
      billNumber: 1,
      ownerId: "p1",
      ownerName: "Ana",
      lineCount: 2,
      savedAt: since,
    };
    const today = {
      placement: null,
      seats: 4,
      fixed: false,
      hidden: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 0,
      needsMoving: true,
    };
    const rooms: [string, TableState, string?][] = [
      ["overdue", seated({ timingBand: "overdue", waitingSince: since }), "--wt-color-warning"],
      ["waiting", seated({ timingBand: "warm", waitingSince: since }), "--wt-color-text-muted"],
      ["not-sent", seated({}, { unsentDrafts: [draft] }), "--wt-color-table-seated"],
      [
        "delivery",
        table({ state: "delivery-pending", pendingDeliveries: 1 }),
        "--wt-color-table-seated",
      ],
      ["clearing", table({ condition: "needs_clearing" })],
      ["moving", table({ today })],
    ];
    const { el: shell, host } = await mountWidget<TillShell>(
      "till-shell",
      { activeScreen: "floor" },
      theme,
    );
    const floor = document.createElement("till-floor-screen");
    Object.assign(floor, {
      now,
      useFloorFooter: true,
      tablesAnswered: true,
      setAllZones: () => undefined,
      zones: rooms.map(([id], displayOrder) => ({ ...zones[0]!, id, name: id, displayOrder })),
      tables: rooms.map(([id, state]) => ({ ...state, id, zoneId: id })),
    } satisfies Partial<TillFloorScreen>);
    shell.append(floor);
    const probe = host.appendChild(document.createElement("span"));
    const expected = rooms.map(([id, , token]) => {
      if (token === undefined) return [id, "rgba(0, 0, 0, 0)", "dashed"];
      probe.style.color = `var(${token})`;
      return [id, getComputedStyle(probe).color, "none"];
    });
    expect(new Set(expected.map(([, colour]) => colour)).size).toBe(4);
    const dots = (root: ParentNode, key: string) =>
      [...root.querySelectorAll(`[${key}]`)].map((row) => {
        if (row.matches("wt-choice-tile")) {
          const dot = getComputedStyle(row.shadowRoot!.querySelector('[part="hint"]')!, "::before");
          expect(dot.width).toBe("12px");
          return [row.getAttribute("data-mark"), dot.backgroundColor, dot.outlineStyle];
        }
        const dot = row.querySelector<HTMLElement>("[data-floor-alert-dot]")!;
        const { backgroundColor, outlineStyle } = getComputedStyle(dot);
        return [dot.dataset.mark, backgroundColor, outlineStyle];
      });

    await page.getByRole("button", { name: "overdue", exact: true }).click();
    await expect.element(page.getByRole("menuitemradio", { name: /^waiting/ })).toBeVisible();
    expect.soft(dots(shell.shadowRoot!, "data-floor-zone")).toEqual(expected);

    floor.allZones = true;
    await floor.updateComplete;
    expect.soft(dots(floor.shadowRoot!, "data-floor-overview-zone")).toEqual(expected);
  },
);
