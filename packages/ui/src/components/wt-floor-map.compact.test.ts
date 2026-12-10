import { afterAll, afterEach, beforeAll, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, loadPhoneFont, mount, PHONE_FONT, PHONE_FONT_FILE } from "../test-helpers.js";
import type { FloorMapTable, WtFloorMap } from "./wt-floor-map.js";
import "./wt-floor-map.js";

const panCopy = "Drag to see more tables";
const table = (id: string, x: number, y: number, width = 2, height = width): FloorMapTable => ({
  id,
  label: id,
  placement: { x, y, width, height, shape: "rect", rotation: 0 },
  fill: "free",
  outline: null,
  pulse: null,
  cue: null,
  joinId: null,
  description: "Free",
});

afterEach(cleanup);

let phoneFont: FontFace;
beforeAll(async () => {
  phoneFont = await loadPhoneFont();
});
afterAll(() => {
  document.fonts.delete(phoneFont);
});

const button = (map: WtFloorMap, id: string) =>
  map.shadowRoot!.querySelector<HTMLButtonElement>(`button[data-table-id="${id}"]`)!;
const plan = (map: WtFloorMap) => map.shadowRoot!.querySelector<HTMLElement>('[role="group"]')!;
const hint = (map: WtFloorMap) => map.shadowRoot!.querySelector(".pan-hint");

async function compactMap(width: number, height: number, tables: FloorMapTable[], font?: string) {
  const scroller = await mount(`
    <div style="height: ${height}px; overflow: auto">
      <wt-floor-map compact style="width: ${width}px; height: ${height}px"></wt-floor-map>
      <div style="height: ${height}px"></div>
    </div>`);
  const map = scroller.querySelector<WtFloorMap>("wt-floor-map")!;
  map.copy = { pan: panCopy };
  if (font !== undefined) map.style.setProperty("--wt-font-family", font);
  map.tables = tables;
  await map.updateComplete;
  await vi.waitFor(() => expect(button(map, tables[0]!.id)).toBeTruthy());
  if (font !== undefined) {
    await document.fonts.ready;
    const probe = map.shadowRoot!.querySelector(".name-probe")!;
    expect(getComputedStyle(probe).fontFamily).toBe(font);
  }
  return { map, scroller };
}

async function pan(map: WtFloorMap, deltaX: number, deltaY: number) {
  plan(map).dispatchEvent(
    new WheelEvent("wheel", { deltaX, deltaY, bubbles: true, composed: true }),
  );
  await map.updateComplete;
}

async function zoom(map: WtFloorMap, factor: number, anchor = map.getBoundingClientRect()) {
  plan(map).dispatchEvent(
    new WheelEvent("wheel", {
      ctrlKey: true,
      deltaY: -100 * Math.log2(factor),
      clientX: anchor.left + anchor.width / 2,
      clientY: anchor.top + anchor.height / 2,
      bubbles: true,
      composed: true,
      cancelable: true,
    }),
  );
  await map.updateComplete;
}

it("fits both ends of a dense floor and lets staff pan to them after zooming", async () => {
  await page.viewport(390, 700);
  const { map } = await compactMap(260, 340, [table("Near", 5, 7), table("Far", 25, 7)]);
  const near = button(map, "Near");
  const far = button(map, "Far");
  const area = plan(map).getBoundingClientRect();
  expect(near.getBoundingClientRect().left - area.left).toBe(20);
  expect(area.right - far.getBoundingClientRect().right).toBe(20);
  expect(hint(map)).toBeNull();

  await zoom(map, 3);
  expect(far.getBoundingClientRect().left).toBeGreaterThan(plan(map).getBoundingClientRect().right);
  expect(hint(map)?.textContent).toBe(panCopy);
  expect(hint(map)!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    plan(map).getBoundingClientRect().bottom,
  );
  await pan(map, 1000, 0);
  expect(far.getBoundingClientRect().right).toBeCloseTo(plan(map).getBoundingClientRect().right);
  await pan(map, -1000, 0);
  expect(near.getBoundingClientRect().left).toBeCloseTo(plan(map).getBoundingClientRect().left);
});

it("offers the pan hint for vertical overflow until the last table is removed", async () => {
  await page.viewport(390, 700);
  const { map } = await compactMap(260, 340, [table("Near", 5, 0), table("Far", 5, 30)]);
  expect(hint(map)).toBeNull();
  await zoom(map, 2);
  const area = plan(map).getBoundingClientRect();
  const far = button(map, "Far").getBoundingClientRect();
  expect(far.left).toBeGreaterThan(area.left);
  expect(far.right).toBeLessThan(area.right);
  expect(far.bottom).toBeGreaterThan(area.bottom);
  expect(hint(map)?.textContent).toBe(panCopy);
  map.copy = {};
  await map.updateComplete;
  expect(hint(map)).toBeNull();
  map.copy = { pan: panCopy };
  map.tables = [];
  await map.updateComplete;
  expect(hint(map)).toBeNull();
  expect(button(map, "Far")).toBeNull();
});

it("draws its tables at a full-size map's size and leaves out the pan hint once it leaves compact mode, even when zoomed", async () => {
  // The till's floor screen leaves compact mode when the window widens past its breakpoint.
  const tables = [table("Near", 5, 0), table("Far", 5, 30)];
  const { map } = await compactMap(260, 340, tables);
  map.compact = false;
  await map.updateComplete;
  const leftCompact = button(map, "Far").getBoundingClientRect().width;
  await zoom(map, 2);
  expect(button(map, "Far").getBoundingClientRect().bottom).toBeGreaterThan(
    plan(map).getBoundingClientRect().bottom,
  );
  expect(hint(map)).toBeNull();

  const full = (await mount(
    '<wt-floor-map style="width: 260px; height: 340px"></wt-floor-map>',
  )) as WtFloorMap;
  full.tables = tables;
  await full.updateComplete;
  await expect
    .poll(() => button(full, "Far")?.getBoundingClientRect().width)
    .toBeCloseTo(leftCompact, 1);
});

it("uses every table's short name in a room where one full name cannot fit, and keeps the names spoken", async () => {
  await page.viewport(390, 700);
  const { map } = await compactMap(340, 320, [
    { ...table("small", 3, 4), label: "Riverside 12", shortName: "R12" },
    { ...table("large", 5, 8, 8), label: "Riverside 14", shortName: "R14" },
    { ...table("bar", 14, 8, 8), label: "Bar", shortName: "Bar" },
  ]);
  const small = button(map, "small");
  expect(small.querySelector('[part="name"]')?.textContent).toBe("R12");
  expect(small.getAttribute("aria-label")).toBe("Riverside 12, R12, Free");
  const large = button(map, "large");
  expect(large.querySelector('[part="name"]')?.textContent).toBe("R14");
  expect(large.getAttribute("aria-label")).toBe("Riverside 14, R14, Free");
  expect(button(map, "bar").querySelector('[part="name"]')?.textContent).toBe("Bar");
});

it("keeps a table's shown name in a short-name room when its short name is no narrower", async () => {
  await page.viewport(390, 700);
  const { map } = await compactMap(340, 320, [
    { ...table("small", 3, 4), label: "Riverside 12", shortName: "R12" },
    {
      ...table("near", 5, 8, 8),
      name: "Window 12",
      label: "Riverside table",
      shortName: "Riverside table 12",
    },
  ]);
  expect(button(map, "small").querySelector('[part="name"]')?.textContent).toBe("R12");
  expect(button(map, "near").querySelector('[part="name"]')?.textContent).toBe("Window 12");
});

it("keeps every full name in a room where every full name fits", async () => {
  await page.viewport(390, 700);
  const { map } = await compactMap(
    340,
    320,
    [
      { ...table("left", 3, 8, 8), label: "Riverside 12", shortName: "R12" },
      { ...table("right", 14, 8, 8), label: "Riverside 14", shortName: "R14" },
    ],
    PHONE_FONT,
  );
  for (const [id, label] of [
    ["left", "Riverside 12"],
    ["right", "Riverside 14"],
  ] as const) {
    expect(button(map, id).querySelector('[part="name"]')?.textContent).toBe(label);
    expect(button(map, id).getAttribute("aria-label")).toBe(`${label}, Free`);
  }
});

const nameOf = (map: WtFloorMap, id: string) =>
  button(map, id).querySelector('[part="name"]')?.textContent;

it("re-decides the room's name form at the next render once a wider caption font finishes loading", async () => {
  await page.viewport(390, 700);
  // The phone font's file at two and a half times the size; until it loads, the names measure in the phone font.
  // TypeScript's DOM types lack `sizeAdjust`; Chromium honours it.
  const wide = { weight: "100 900", sizeAdjust: "250%" };
  const late = new FontFace("Waitron late wide font", `url(${PHONE_FONT_FILE.href})`, wide);
  onTestFinished(() => {
    document.fonts.delete(late);
  });
  const tables = [
    { ...table("left", 3, 8, 8), label: "Riverside 12", shortName: "R12" },
    { ...table("right", 14, 8, 8), label: "Riverside 14", shortName: "R14" },
  ];
  const { map } = await compactMap(340, 320, tables, `"Waitron late wide font", ${PHONE_FONT}`);
  expect(["left", "right"].map((id) => nameOf(map, id))).toEqual(["Riverside 12", "Riverside 14"]);
  document.fonts.add(late);
  await late.load();
  await document.fonts.ready;
  map.requestUpdate();
  await map.updateComplete;
  expect(["left", "right"].map((id) => nameOf(map, id))).toEqual(["R12", "R14"]);
});

it.each<{
  change: string;
  size: number;
  before: Partial<FloorMapTable>;
  after: Partial<FloorMapTable>;
  subject: readonly [string, string];
}>([
  {
    change: "a job line",
    size: 6.5,
    before: { cue: { icon: "floor-ready", text: "2" } },
    after: {
      cue: { icon: "floor-ready", text: "2" },
      job: { text: "Collect from Bar", time: "9 min", compact: "Bar", compactTime: "9′" },
    },
    subject: ["Window 2", "W2"],
  },
  {
    change: "a delivery cue",
    size: 6.5,
    before: {},
    after: { fill: "seated", cue: { icon: "floor-step", text: "2 to deliver", compact: "2" } },
    subject: ["Window 2", "W2"],
  },
])(
  "keeps one name form for every table, the same before and after $change appears on a table it squeezes",
  async ({ size, before, after, subject: [label, shortName] }) => {
    await page.viewport(390, 700);
    const at = (state: Partial<FloorMapTable>): FloorMapTable[] => [
      {
        ...table("subject", 2, 2, size),
        label,
        shortName,
        ...state,
      },
      { ...table("other", 10, 2, size), label: "Bar 2", shortName: "B2" },
      table("anchor", 18, 2, 8),
    ];
    const { map } = await compactMap(340, 320, at(before), PHONE_FONT);
    const names = () => ["subject", "other", "anchor"].map((id) => nameOf(map, id));
    expect(names()).toEqual([shortName, "B2", "anchor"]);
    map.tables = at(after);
    await map.updateComplete;
    expect(names()).toEqual([shortName, "B2", "anchor"]);
  },
);

it("keeps every full name, before and after a job line appears, in a room where each fits beside one", async () => {
  await page.viewport(390, 700);
  const at = (job: FloorMapTable["job"]): FloorMapTable[] => [
    {
      ...table("subject", 2, 2, 8),
      label: "Bar 3",
      shortName: "B3",
      cue: { icon: "floor-ready", text: "2" },
      job,
    },
    { ...table("other", 12, 2, 8), label: "Bar 2", shortName: "B2" },
  ];
  const { map } = await compactMap(340, 320, at(null), PHONE_FONT);
  const names = () => ["subject", "other"].map((id) => nameOf(map, id));
  expect(names()).toEqual(["Bar 3", "Bar 2"]);
  map.tables = at({ text: "Collect from Bar", time: "9 min", compact: "Bar", compactTime: "9′" });
  await map.updateComplete;
  expect(button(map, "subject").querySelector('[part="job"]')?.textContent).toBe(
    "Collect from Bar",
  );
  expect(names()).toEqual(["Bar 3", "Bar 2"]);
});

const terrace = (id: string, x: number, width: number, height: number): FloorMapTable => ({
  ...table(id, x, 2, width, height),
  label: `Terrace ${id}`,
  shortName: `T${id}`,
  joinId: "party",
});

it("names a joined party in full in a room where every full name fits", async () => {
  await page.viewport(390, 700);
  const { map } = await compactMap(
    340,
    320,
    [
      terrace("4", 1, 6, 6),
      terrace("5", 7, 6, 6),
      terrace("7", 13, 6, 6),
      { ...table("other", 1, 10, 6), label: "Bar 2", shortName: "B2" },
    ],
    PHONE_FONT,
  );
  expect(nameOf(map, "4")).toBe("Terrace 4+5+7");
  expect(nameOf(map, "other")).toBe("Bar 2");
});

it("names a joined party by its tables' short names in a short-name room, and counts its own box", async () => {
  await page.viewport(390, 700);
  const { map } = await compactMap(
    340,
    320,
    [
      terrace("4", 1, 1.5, 2),
      terrace("5", 2.5, 1.5, 2),
      terrace("7", 4, 1.5, 2),
      { ...table("other", 1, 10, 8), label: "Bar 2", shortName: "B2" },
    ],
    PHONE_FONT,
  );
  expect(nameOf(map, "4")).toBe("T4+T5+T7");
  expect(button(map, "4").getAttribute("aria-label")).toBe("Terrace 4+5+7, T4+T5+T7, Free");
  expect(nameOf(map, "other")).toBe("B2");
});

it("names each table of a linked party by its own short name in a short-name room, its job on the first and its party in each spoken name", async () => {
  await page.viewport(390, 700);
  const busy = {
    fill: "seated",
    cue: { icon: "floor-timer", text: "1 min ago" },
    job: { text: "Take the order", time: "1 min ago", compact: "Order", compactTime: "1′" },
  } as const;
  const linked = (id: string, x: number, y: number): FloorMapTable => ({
    ...table(id, x, y, 5),
    ...busy,
    label: `Terrace ${id}`,
    shortName: `T${id}`,
    linkId: "party",
  });
  const { map } = await compactMap(
    340,
    320,
    [linked("3", 1, 1), linked("4", 8, 1), linked("5", 8, 8)],
    PHONE_FONT,
  );
  expect(["3", "4", "5"].map((id) => nameOf(map, id))).toEqual(["T3", "T4", "T5"]);
  expect(button(map, "3").querySelector('[part="caption"]')).not.toBeNull();
  expect(button(map, "3").getAttribute("aria-label")).toBe(
    "Terrace 3, T3, Terrace 3+4+5, Take the order, 1 min ago, Free",
  );
  for (const id of ["4", "5"]) {
    expect(button(map, id).querySelector('[part="caption"]')).toBeNull();
    expect(button(map, id).getAttribute("aria-label")).toBe(
      `Terrace ${id}, T${id}, Terrace 3+4+5, Free`,
    );
  }
});

it("keeps a short-name room short when a cue gives a round table room for its full name", async () => {
  await page.viewport(390, 700);
  const at = (cue: FloorMapTable["cue"]): FloorMapTable[] => [
    {
      ...table("round", 2, 2, 6),
      placement: { x: 2, y: 2, width: 6, height: 6, shape: "round", rotation: 0 },
      label: "Window 2",
      shortName: "W2",
      cue,
    },
    { ...table("other", 9, 2, 5), label: "Bar 2", shortName: "B2" },
    table("anchor", 14, 2, 8),
  ];
  const { map } = await compactMap(340, 320, at(null), PHONE_FONT);
  map.fitRoundCaptions = true;
  await map.updateComplete;
  expect(nameOf(map, "round")).toBe("W2");
  expect(nameOf(map, "other")).toBe("B2");
  map.tables = at({ icon: "floor-check", text: "" });
  await map.updateComplete;
  expect(nameOf(map, "round")).toBe("W2");
  expect(nameOf(map, "other")).toBe("B2");
});

it("uses its members' short names for a merge in a short-name room, a member without one keeping its label", async () => {
  // The till sends every table's short name (floor-map.ts); one equal to the label is no short name.
  await page.viewport(390, 700);
  const { map } = await compactMap(340, 320, [
    { ...table("bar", 3, 4), label: "Bar", shortName: "Bar", joinId: "j" },
    { ...table("r12", 5, 4), label: "Riverside 12", shortName: "R12", joinId: "j" },
    { ...table("large", 9, 8, 8), label: "Riverside 14", shortName: "R14" },
  ]);
  expect(button(map, "bar").querySelector('[part="name"]')?.textContent).toBe("Bar+R12");
});

it("keeps a named merge's name however narrow when its members have no short names", async () => {
  // The till names a join for today (joinName, floor-map.ts) and sends short names equal to labels.
  await page.viewport(390, 700);
  const { map } = await compactMap(340, 320, [
    { ...table("B4", 3, 4), shortName: "B4", joinId: "j", groupName: "Taylor birthday party" },
    { ...table("B5", 5, 4), shortName: "B5", joinId: "j", groupName: "Taylor birthday party" },
    { ...table("large", 9, 8, 8), label: "Riverside 14", shortName: "R14" },
  ]);
  const name = button(map, "B4").querySelector<HTMLElement>('[part="name"]')!;
  expect(name.textContent).toBe("Taylor birthday party");
  expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
});

it("keeps today's name if the saved fallback is wider", async () => {
  await page.viewport(390, 700);
  const { map } = await compactMap(260, 340, [
    {
      ...table("near", 5, 7),
      name: "Window 12",
      label: "Riverside table",
      shortName: "Riverside table 12",
    },
  ]);
  const name = button(map, "near").querySelector<HTMLElement>('[part="name"]')!;
  expect(name.textContent).toBe("Window 12");
  expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
});

it("does not replace a daily name with the saved full name", async () => {
  await page.viewport(390, 700);
  const { map } = await compactMap(260, 340, [
    {
      ...table("near", 5, 7),
      name: "Birthday at the window",
      label: "Table 12",
      shortName: "Table 12",
    },
  ]);
  const near = button(map, "near");
  expect(near.querySelector('[part="name"]')?.textContent).toBe("Birthday at the window");
  expect(near.getAttribute("aria-label")).toBe("Birthday at the window, Free");
});

it("uses the compact job when the whole action would take more than two lines", async () => {
  await page.viewport(390, 700);
  const job = {
    text: "Collect from the upstairs cocktail station beside the very far end of the terrace",
    time: "9 min",
    compact: "Bar 9′",
  };
  const { map } = await compactMap(250, 210, [
    {
      ...table("T12", 2, 2, 8),
      cue: { icon: "floor-ready", text: "2" },
      job,
    },
  ]);
  const target = button(map, "T12");
  expect(target.getBoundingClientRect().width).toBeGreaterThan(90);
  expect(target.querySelector('[part="cue"]')?.textContent?.trim()).toBe("Bar 9′");
  expect(target.getAttribute("aria-label")).toBe(`T12, ${job.text}, 9 min, Free`);
});

it("shows a whole short job with its wait or leaves the narrow table in its job colour", async () => {
  await page.viewport(390, 700);
  const { map } = await compactMap(260, 340, [
    {
      ...table("T1", 5, 7),
      fill: "danger",
      cue: { icon: "floor-timer", text: "Forgotten" },
      job: {
        text: "Chase the downstairs kitchen",
        time: "11 min",
        compact: "Chase",
        compactTime: "11′",
      },
    },
    {
      ...table("T2", 11, 7, 2.7, 2),
      cue: { icon: "floor-ready", text: "2" },
      job: { text: "Collect from Bar", time: "9 min", compact: "Bar", compactTime: "9′" },
    },
    {
      ...table("T4", 17, 7, 3.5, 4),
      cue: { icon: null, text: "Reserved" },
      job: { text: "Reserved", time: "21:30", compact: "21:30" },
    },
    table("T3", 25, 7),
  ]);
  await zoom(map, 2.2);
  map.style.fontSize = "20px";
  map.style.fontFamily = "monospace";
  map.requestUpdate();
  await map.updateComplete;
  const narrow = button(map, "T1");
  expect(narrow.querySelector('[part="cue"]')).toBeNull();
  expect(narrow.getAttribute("aria-label")).toContain("Chase the downstairs kitchen, 11 min");
  expect(narrow.querySelector('[part="shape"]')?.getAttribute("data-fill")).toBe("danger");

  const cue = button(map, "T2").querySelector<HTMLElement>('[part="cue"]');
  expect(cue?.textContent?.trim()).toBe("Bar 9′");
  expect(cue!.scrollWidth).toBeLessThanOrEqual(cue!.clientWidth);
  expect(getComputedStyle(cue!).fontWeight).toBe("600");
  const reservation = button(map, "T4");
  expect(reservation.querySelector('[part="job"]')?.textContent).toBe("Reserved");
  expect(reservation.querySelector('[part="time"]')?.textContent).toBe("21:30");
});

it("shows the delivery count beside the icon when the full label does not fit", async () => {
  await page.viewport(390, 700);
  const delivery = { icon: "floor-step", text: "2 to deliver", compact: "2" } as const;
  const { map } = await compactMap(260, 340, [
    { ...table("T1", 5, 7, 3.8, 2), cue: delivery },
    { ...table("T2", 11, 7, 6, 2), cue: delivery },
    table("T3", 25, 7),
  ]);
  await zoom(map, 2.2);
  const narrow = button(map, "T1");
  const wide = button(map, "T2");
  expect(narrow.querySelector("wt-icon")?.getAttribute("name")).toBe("floor-step");
  expect(narrow.querySelector('[part="cue"]')?.textContent?.trim()).toBe("2");
  expect(narrow.getAttribute("aria-label")).toContain("2 to deliver");
  expect(wide.querySelector('[part="cue"]')?.textContent?.trim()).toBe("2 to deliver");
});

it("keeps the delivery name and status clear of both edges of a small table", async () => {
  await page.viewport(390, 700);
  const { map } = await compactMap(260, 340, [
    {
      ...table("Window", 5, 7, 7),
      label: "Veranda",
      cue: { icon: "floor-step", text: "1 to be delivered", compact: "1" },
    },
    table("T2", 25, 7),
  ]);
  map.style.setProperty("--wt-floor-map-name-wrap", "wrap");
  const tile = button(map, "Window");
  const tileBox = tile.getBoundingClientRect();
  const name = tile.querySelector('[part="name"]')!;
  const cue = tile.querySelector('[part="cue"]')!;
  expect(cue.textContent?.trim()).toBe("1");
  const range = document.createRange();
  range.selectNodeContents(name.querySelector("span") ?? name);
  expect(range.getClientRects()).toHaveLength(1);
  for (const box of [...range.getClientRects(), cue.getBoundingClientRect()]) {
    expect(box.left - tileBox.left).toBeGreaterThanOrEqual(11.9);
    expect(tileBox.right - box.right).toBeGreaterThanOrEqual(11.9);
  }
  expect(tile.getAttribute("aria-label")).toContain("Veranda, 1 to be delivered");

  await zoom(map, 130 / tileBox.width);
  expect(tile.getBoundingClientRect().width).toBeCloseTo(130, 0);
  expect(tile.querySelector('[part="cue"]')?.textContent?.trim()).toBe("1");
});

it("keeps the full collection job when three lines fit inside the table", async () => {
  await page.viewport(390, 700);
  const cue = { icon: "floor-ready", text: "2" } as const;
  const job = {
    text: "Collect from Kitchen",
    time: "2 min",
    compact: "Kitchen",
    compactTime: "2′",
  };
  const { map } = await compactMap(260, 340, [
    { ...table("T1", 5, 7, 4), cue, job },
    { ...table("T2", 14, 7, 4, 3), cue, job },
    table("T3", 25, 7),
  ]);
  await zoom(map, 2.2);
  map.style.fontFamily = "monospace";
  map.style.fontSize = "12px";
  map.requestUpdate();
  await map.updateComplete;
  const target = button(map, "T1");
  expect(target.querySelector('[part="job"]')?.textContent).toBe("Collect from Kitchen");
  expect(target.querySelector('[part="time"]')?.textContent).toBe("2 min");
  expect(button(map, "T2").querySelector('[part="cue"]')?.textContent?.trim()).toBe("Kitchen 2′");
});

it("uses the short job inside a round table while keeping its full name for speech", async () => {
  const cue = { icon: "floor-ready", text: "2" } as const;
  const job = {
    text: "Collect from Kitchen",
    time: "4 min ago",
    compact: "Kitchen",
    compactTime: "4′",
  };
  const round = table("Round", 5, 7, 4);
  const { map } = await compactMap(260, 340, [
    { ...round, placement: { ...round.placement, shape: "round" }, cue, job },
    { ...table("Square", 14, 7, 4), cue, job },
    table("End", 25, 7),
  ]);
  map.setAttribute("fit-round-captions", "");
  await zoom(map, 2.4);
  map.style.fontFamily = "sans-serif";
  map.style.fontSize = "12px";
  map.requestUpdate();
  await map.updateComplete;
  const target = button(map, "Round");
  expect(button(map, "Square").querySelector('[part="job"]')?.textContent).toBe(
    "Collect from Kitchen",
  );
  expect(target.querySelector('[part="cue"]')?.textContent?.trim()).toBe("Kitchen 4′");
  expect(target.getAttribute("aria-label")).toBe("Round, Collect from Kitchen, 4 min ago, Free");
});

it("leaves an inset beside a full job and wraps whole words", async () => {
  await page.viewport(390, 700);
  const { map } = await compactMap(250, 210, [
    {
      ...table("T1", 2, 2, 9, 8),
      label: "Riverside 1234",
      shortName: "R12",
      cue: { icon: "floor-ready", text: "2" },
      job: {
        text: "Collect from Bar",
        time: "9 min",
        compact: "Bar",
        compactTime: "9′",
      },
    },
  ]);
  map.style.fontFamily = "monospace";
  map.requestUpdate();
  await map.updateComplete;
  const target = button(map, "T1");
  expect(target.querySelector('[part="name"]')?.textContent).toBe("R12");
  const job = target.querySelector('[part="job"]')!;
  expect(job.textContent).toBe("Collect from Bar");
  const tile = target.getBoundingClientRect();
  const label = document.createRange();
  label.selectNodeContents(job);
  const lines = [...label.getClientRects()];
  expect(lines).toHaveLength(2);
  for (const line of lines) {
    expect(line.left - tile.left).toBeGreaterThanOrEqual(10);
    expect(tile.right - line.right).toBeGreaterThanOrEqual(10);
  }
});

it("uses the compact wait if the allergy mark leaves too little height for a full job", async () => {
  await page.viewport(390, 700);
  const { map } = await compactMap(340, 280, [
    {
      ...table("T1", 5, 7, 3),
      allergy: true,
      cue: { icon: "floor-timer", text: "Forgotten" },
      job: { text: "Chase the Bar", time: "17 min", compact: "Bar", compactTime: "17′" },
    },
    table("T2", 14, 7, 3),
  ]);
  await zoom(map, 1.6);
  map.style.fontSize = "17px";
  map.requestUpdate();
  await map.updateComplete;
  const target = button(map, "T1");
  const box = target.getBoundingClientRect();
  expect(box.height).toBeGreaterThanOrEqual(68);
  expect(box.height).toBeLessThan(80);
  const cue = target.querySelector<HTMLElement>('[part="cue"]');
  expect(cue?.textContent?.trim()).toContain("17′");
  expect(cue!.getBoundingClientRect().bottom).toBeLessThanOrEqual(box.bottom);
});

/** A map whose names are sized as the till sizes them on a wide screen: from the tree outside it. */
async function tillMap(tables: FloorMapTable[]) {
  await page.viewport(390, 700);
  const style = document.createElement("style");
  style.textContent = `
    wt-floor-map { --wt-floor-map-name-wrap: wrap; }
    wt-floor-map::part(name), wt-floor-map::part(name-probe) { font-size: 17px; font-weight: 700; }
    wt-floor-map::part(name) { text-wrap: wrap; }`;
  document.head.append(style);
  onTestFinished(() => style.remove());
  return (await compactMap(260, 340, tables, PHONE_FONT)).map;
}

function drawnName(map: WtFloorMap, id: string) {
  const name = button(map, id).querySelector<HTMLElement>('[part="name"]')!;
  const drawn = name.querySelector("span") ?? name;
  const range = document.createRange();
  range.selectNodeContents(drawn);
  return {
    text: range.getBoundingClientRect(),
    lines: new Set([...range.getClientRects()].map(({ top }) => top)).size,
    size: parseFloat(getComputedStyle(drawn).fontSize),
    whole: name.scrollWidth <= name.clientWidth && name.scrollHeight <= name.clientHeight,
  };
}

it("draws a name too wide for a 30 px table whole and smaller, beside one that fits at its size", async () => {
  const tables = [table("B1", 5, 7, 3), table("B10", 14, 7, 3), table("C104", 24, 7, 3)];
  const map = await tillMap(tables);
  const sizes = tables.map(({ id }) => {
    expect(button(map, id).getBoundingClientRect().width).toBe(30);
    expect(nameOf(map, id)).toBe(id);
    const { size, whole, lines } = drawnName(map, id);
    expect([whole, lines], id).toEqual([true, 1]);
    return size;
  });
  expect(sizes[0]).toBe(17);
  expect(sizes[1]).toBeLessThan(17);
  expect(sizes[2]).toBeLessThan(sizes[1]!);
  expect(sizes[2]).toBeGreaterThanOrEqual(10);
});

it.each(["rect", "round"] as const)(
  "centres a name alone on a 30 px %s table, 2 px clear of its outline",
  async (shape) => {
    const tables = ["B1", "C4", "B10", "B11", "T12", "C104"].map((id, i) => {
      const t = table(id, [5, 9, 13, 17, 21, 24][i]!, 7, 3);
      return { ...t, placement: { ...t.placement, shape } };
    });
    const map = await tillMap(tables);
    for (const { id } of tables) {
      const box = button(map, id).getBoundingClientRect();
      expect([box.width, box.height]).toEqual([30, 30]);
      const { text, size } = drawnName(map, id);
      if (id.length === 2) expect(size, id).toBe(17);
      else expect(size, id).toBeLessThan(17);
      expect(Math.abs(text.top + text.bottom - box.top - box.bottom) / 2, id).toBeLessThan(1);
      // Noto Sans draws capitals and digits under 0.73 of its size tall.
      const across = shape === "round" ? 2 * Math.sqrt(15 ** 2 - (0.365 * size) ** 2) : 30;
      expect((across - text.width) / 2, id).toBeGreaterThanOrEqual(2);
    }
  },
);

it("keeps a name alone on a ringed 30 px round table inside its ring", async () => {
  const stool = (id: string, x: number, outline: FloorMapTable["outline"]): FloorMapTable => {
    const t = table(id, x, 7, 3);
    return { ...t, label: "B2", outline, placement: { ...t.placement, shape: "round" } };
  };
  const map = await tillMap([stool("late", 5, "overdue"), stool("plain", 24, null)]);
  const box = button(map, "late").getBoundingClientRect();
  expect([box.width, box.height]).toEqual([30, 30]);
  const { text, size, lines, whole } = drawnName(map, "late");
  expect([whole, lines]).toEqual([true, 1]);
  expect(Math.abs(text.left + text.right - box.left - box.right) / 2).toBeLessThan(1);
  expect(Math.abs(text.top + text.bottom - box.top - box.bottom) / 2).toBeLessThan(1);
  // The ring is drawn inside the table's border: a 4 px band, then a 1 px line.
  const ring = button(map, "late").querySelector(".ring")!.getBoundingClientRect();
  const across = 2 * Math.sqrt((ring.width / 2 - 5) ** 2 - (0.365 * size) ** 2);
  expect((across - text.width) / 2).toBeGreaterThanOrEqual(1);
  expect(drawnName(map, "plain").size).toBe(17);
});

it("draws a one-word name smaller on one line of a 42 px table, not broken onto two", async () => {
  const map = await tillMap([
    table("C1042", 5, 7, 4.2),
    table("C 1042", 12, 7, 4.2),
    table("Riverside", 22.8, 7, 4.2),
  ]);
  expect(button(map, "C1042").getBoundingClientRect().height).toBeCloseTo(42);
  const { size, lines, whole } = drawnName(map, "C1042");
  expect([lines, whole]).toEqual([1, true]);
  expect(size).toBeLessThan(17);
  // A name with a space, and one too wide at the smallest size, still wrap at full size.
  for (const id of ["C 1042", "Riverside"]) {
    expect(drawnName(map, id).size, id).toBe(17);
    expect(drawnName(map, id).lines, id).toBeGreaterThan(1);
  }
});

it("draws a smaller name clear of the cue or job below it", async () => {
  const cue = { icon: null, text: "2" };
  const job = { text: "Bar", time: "9′", compact: "Bar" };
  const tables: [FloorMapTable, string][] = [
    [{ ...table("Bgy10", 5, 7, 4.4), cue }, "cue"],
    [{ ...table("Bgy11", 10.8, 7, 4.4), cue: { ...cue, compact: "2" } }, "cue"],
    [{ ...table("Bgy12", 16.6, 7, 4.4), cue, job }, "cue"],
    [{ ...table("Bgy13", 22.6, 7, 4.4, 8.8), cue, job }, "job"],
  ];
  const map = await tillMap(tables.map(([t]) => t));
  const canvas = document.createElement("canvas").getContext("2d")!;
  /** The top and bottom of the letters themselves, not of their line. */
  const ink = (element: Element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const { fontWeight, fontSize, fontFamily } = getComputedStyle(element);
    canvas.font = `${fontWeight} ${fontSize} ${fontFamily}`;
    const m = canvas.measureText(element.textContent.trim());
    const baseline = range.getBoundingClientRect().top + m.fontBoundingBoxAscent;
    return [baseline - m.actualBoundingBoxAscent, baseline + m.actualBoundingBoxDescent] as const;
  };
  for (const [{ id }, below] of tables) {
    const { size, lines, whole } = drawnName(map, id);
    expect(size, id).toBeLessThan(17);
    expect([lines, whole], id).toEqual([1, true]);
    const name = ink(button(map, id).querySelector('[part="name"] > span')!);
    const part = button(map, id).querySelector(`[part="${below}"]`)!;
    const next = ink(part.querySelector(".cue-text") ?? part);
    expect(name[1], id).toBeLessThanOrEqual(next[0]);
  }
});

it("fits a landscape floor by its height and leaves room at its edges", async () => {
  await page.viewport(700, 390);
  const { map } = await compactMap(400, 200, [table("Near", 5, 7, 4), table("Far", 13, 15, 4)]);
  const area = plan(map).getBoundingClientRect();
  const near = button(map, "Near").getBoundingClientRect();
  const far = button(map, "Far").getBoundingClientRect();
  expect(near.width).toBeCloseTo(53.33, 1);
  expect(near.top - area.top).toBeCloseTo(20, 1);
  expect(area.bottom - far.bottom).toBeCloseTo(20, 1);
  expect(near.left - area.left).toBeCloseTo(area.right - far.right, 1);
  expect(hint(map)).toBeNull();
});

it("centres a sparse small-stool map under the fit cap", async () => {
  await page.viewport(820, 1180);
  const { map } = await compactMap(796, 1039, [
    table("B1", 17, 59),
    table("B2", 22, 59),
    table("B3", 19, 65),
  ]);
  const area = plan(map).getBoundingClientRect();
  for (const label of ["B1", "B2", "B3"]) {
    const stool = button(map, label).getBoundingClientRect();
    expect(stool.width).toBe(30);
    expect(stool.left).toBeGreaterThan(area.left);
    expect(stool.right).toBeLessThan(area.right);
    expect(stool.top).toBeGreaterThan(area.top);
    expect(stool.bottom).toBeLessThan(area.bottom);
  }
  expect(hint(map)).toBeNull();
});

it("leaves an inset on both sides of a floor fitted to a portrait screen", async () => {
  await page.viewport(390, 700);
  const { map } = await compactMap(340, 500, [table("Near", 5, 7), table("Far", 29, 11)]);
  const area = plan(map).getBoundingClientRect();
  const near = button(map, "Near").getBoundingClientRect();
  const far = button(map, "Far").getBoundingClientRect();
  expect(near.left - area.left).toBeCloseTo(20, 1);
  expect(area.right - far.right).toBeCloseTo(20, 1);
  expect(near.top - area.top).toBeCloseTo(area.bottom - far.bottom, 1);
  expect(hint(map)).toBeNull();
});

it("reveals the last table with End while keeping the scroll position of the till", async () => {
  await page.viewport(700, 390);
  const { map, scroller } = await compactMap(400, 195, [table("Near", 5, 7), table("Far", 21, 16)]);
  const near = button(map, "Near");
  const far = button(map, "Far");
  await zoom(map, 2, near.getBoundingClientRect());
  const area = plan(map).getBoundingClientRect();
  expect(near.getBoundingClientRect().width).toBeCloseTo(56.36, 1);
  expect(far.getBoundingClientRect().bottom).toBeGreaterThan(area.bottom);
  expect(far.getBoundingClientRect().right).toBeGreaterThan(area.right);
  expect(hint(map)?.textContent).toBe(panCopy);
  expect(hint(map)!.getBoundingClientRect().left).toBeGreaterThanOrEqual(area.right);
  expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);

  near.focus();
  await userEvent.keyboard("{End}");
  expect(map.shadowRoot!.activeElement).toBe(far);
  expect(far.getBoundingClientRect().bottom).toBeCloseTo(area.bottom, 1);
  expect(Math.abs(far.getBoundingClientRect().right - area.right)).toBeLessThanOrEqual(1);
  expect(scroller.scrollTop).toBe(0);
  await pan(map, 0, 1000);
  expect(far.getBoundingClientRect().bottom).toBeCloseTo(area.bottom, 1);
  await pan(map, 0, -1000);
  expect(near.getBoundingClientRect().top).toBeCloseTo(area.top, 1);
});

it("refits a changed floor at fit and keeps a zoomed view through a re-read", async () => {
  await page.viewport(390, 700);
  const near = table("Near", 5, 7);
  const far = table("Far", 25, 7);
  const { map } = await compactMap(260, 340, [near, far]);
  const original = button(map, "Near").getBoundingClientRect();
  map.tables = [near, table("Far", 10, 7)];
  await map.updateComplete;
  const fitted = button(map, "Near").getBoundingClientRect();
  expect(fitted.width).toBeGreaterThan(original.width);
  expect(hint(map)).toBeNull();

  await zoom(map, 3);
  await pan(map, -100, 0);
  const panned = button(map, "Near").getBoundingClientRect();
  expect(panned.width).toBeGreaterThan(fitted.width);
  map.tables = [near, far];
  await map.updateComplete;
  expect(button(map, "Near").getBoundingClientRect().left).toBeCloseTo(panned.left);
  expect(button(map, "Near").getBoundingClientRect().width).toBeCloseTo(panned.width);

  await zoom(map, 1 / 4);
  expect(button(map, "Near").getBoundingClientRect().width).toBe(original.width);
});
