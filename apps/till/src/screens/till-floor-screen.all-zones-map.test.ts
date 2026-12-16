import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { table, zone } from "../../test/party-app-fixture.js";
import type { TableState } from "../api/floor-api.js";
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
const roomy = tableAt("t1", "z1", 2);
/** Far enough apart that a phone's card would draw them under 44 px. */
const cramped = [tableAt("t2", "z2", 2, 4), tableAt("t3", "z2", 62, 4)];
const tables = [roomy, ...cramped];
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
const toggle = (el: TillFloorScreen) =>
  el.closest("till-shell")!.shadowRoot!.querySelector<HTMLElement>("[data-view-toggle]");
async function press(el: TillFloorScreen): Promise<void> {
  await userEvent.click(toggle(el)!);
  await settle(el);
}

afterEach(async () => {
  cleanupWidgets();
  await resetPage();
});

it.each(["list", "map"] as const)(
  "shows room rows with %s remembered for All zones and keeps the room's own choice",
  async (view) => {
    const viewMemory = floorViewChoices(store(), identity);
    viewMemory.remember(ALL_ZONES_KEY, view);
    const el = await mount({ viewMemory });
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
    expect(toggle(el)).toBeNull();
    expect(
      root(el).querySelector("wt-floor-map, till-floor-key, [data-floor-job-list]"),
    ).toBeNull();
    await userEvent.click(rows()[0]!);
    await settle(el);
    expect(root(el).querySelector("till-floor-key")).not.toBeNull();
    const title = root(el).querySelector("h1")!;
    expect(title.getBoundingClientRect().height).toBe(60);
    const surface = root(el).appendChild(document.createElement("span"));
    surface.style.background = "var(--wt-color-surface)";
    expect(getComputedStyle(title).backgroundColor).toBe(getComputedStyle(surface).backgroundColor);
    await press(el);
    expect(root(el).querySelector("[data-floor-job-list]")).not.toBeNull();
    expect(viewMemory.read("z1")).toBe("list");
    el.allZones = true;
    el.tables = [];
    await settle(el);
    expect(rows().map((row) => row.hint)).toEqual(["0 free", "0 free"]);
    expect(toggle(el)).toBeNull();
  },
);
