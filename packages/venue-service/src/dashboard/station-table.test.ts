import "@waitron/dashboard-kit/src/testing/page-language.js";
import { tableDefaultWords } from "@waitron/ui/src/i18n/table-strings.js";
import { VENUE_SERVICE_STRINGS } from "./strings.js";
import { page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, expect, it } from "vitest";
import { html } from "lit";
import { applyTokens } from "@waitron/ui";
import { setLocale } from "@waitron/dashboard-kit";
import type { PrepStation } from "./routing-client.js";
import "./prep-stations-screen.js";

const hosts: HTMLElement[] = [];
let viewport: { width: number; height: number };
beforeEach(async () => {
  viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1280, 844);
  setLocale("en");
});
afterEach(async () => {
  hosts.splice(0).forEach((host) => host.remove());
  setLocale("en");
  await page.viewport(viewport.width, viewport.height);
});
function station(overrides: Partial<PrepStation> & Pick<PrepStation, "id" | "name">) {
  return {
    active: true,
    isDefault: false,
    colour: "blue",
    waitsForPass: false,
    ...overrides,
  } as PrepStation;
}
const bar = station({ id: "bar", name: "Bar", isDefault: true });
type StationTable = HTMLElement & {
  disabled: boolean;
  updateComplete: Promise<boolean>;
  stations: readonly PrepStation[];
  statusNotes: Record<string, string>;
  actions: Record<string, unknown>;
  outputs: Record<string, { printedOn: unknown; shownOn: unknown }>;
};
async function mount(stations: readonly PrepStation[] = [bar], theme: "light" | "dark" = "light") {
  const host = document.createElement("div");
  applyTokens(host);
  host.setAttribute("data-theme", theme);
  host.style.background = "var(--wt-color-bg)";
  host.style.color = "var(--wt-color-text)";
  hosts.push(host);
  document.body.append(host);
  const el = document.createElement("prep-station-table") as StationTable;
  el.stations = stations;
  el.statusNotes = { bar: "Closed for today → Grill" };
  host.append(el);
  await new Promise((resolve) => setTimeout(resolve, 0));
  return el;
}
function table(el: HTMLElement) {
  return el.shadowRoot?.querySelector("wt-data-table")?.shadowRoot;
}
it("draws its rows from the stations list, with its daily status beside Name", async () => {
  const el = await mount();
  expect(
    [...(table(el)?.querySelectorAll("thead th") ?? [])].map((th) =>
      (th.getAttribute("aria-label") ?? th.textContent)?.trim(),
    ),
  ).toEqual(["Name", "Tickets printed on", "Shown on", "Held at the pass", "Actions"]);
  const rows = [...(table(el)?.querySelectorAll("tbody tr") ?? [])];
  expect(rows).toHaveLength(1);
  expect(rows[0]!.textContent).toContain("Bar");
  expect(rows[0]!.textContent).not.toContain("Default");
  expect(rows[0]!.textContent).toContain("Closed for today → Grill");
  expect(table(el)?.querySelector("tbody button:not(.row-activate)")).toBeNull();
  expect(el.shadowRoot?.textContent).not.toContain("Loading station health");
});
it("activates a station row with the station to edit", async () => {
  const el = await mount([bar, station({ id: "grill", name: "Grill" })]);
  expect(
    [...table(el)!.querySelectorAll(".row-activate")].map((button) =>
      button.getAttribute("aria-label"),
    ),
  ).toEqual(["Edit station: Bar", "Edit station: Grill"]);
  const opener = table(el)!.querySelector(".row-activate")!;
  const edits: unknown[] = [];
  el.parentElement!.addEventListener("station-edit", (event) => {
    edits.push((event as CustomEvent).detail);
  });
  await userEvent.click(table(el)!.querySelector("tbody tr td")!);
  expect(edits).toEqual([{ station: bar, opener }]);
  el.disabled = true;
  await el.updateComplete;
  await userEvent.click(table(el)!.querySelector("tbody tr td")!);
  expect(edits).toEqual([{ station: bar, opener }]);
});
it("puts the row menu in its own Actions column, pinned to the end, without a grip", async () => {
  const el = await mount();
  el.actions = { bar: html`<button type="button" data-test="menu-bar">⋮</button>` };
  await new Promise((resolve) => setTimeout(resolve, 0));
  const cells = [...table(el)!.querySelectorAll("tbody tr td")];
  expect(cells[0]!.querySelector("button:not(.row-activate)")).toBeNull();
  expect(cells[0]!.querySelector('[data-test="menu-bar"]')).toBeNull();
  const last = cells.at(-1)!;
  expect(last.getAttribute("data-pinned")).toBe("end");
  expect(last.querySelector('[data-test="menu-bar"]')).not.toBeNull();
  expect(table(el)!.querySelectorAll("tbody tr button:not(.row-activate)")).toHaveLength(1);
});
it("names its columns in Spanish, and says so when there are no stations", async () => {
  setLocale("es");
  const el = await mount();
  expect(
    [...(table(el)?.querySelectorAll("thead th") ?? [])].map((th) =>
      (th.getAttribute("aria-label") ?? th.textContent)?.trim(),
    ),
  ).toEqual([
    VENUE_SERVICE_STRINGS.es["prep.name"],
    VENUE_SERVICE_STRINGS.es["prep.printed_on"],
    VENUE_SERVICE_STRINGS.es["prep.shown_on"],
    VENUE_SERVICE_STRINGS.es["prep.waits_for_pass"],
    VENUE_SERVICE_STRINGS.es["prep.actions"],
  ]);
  const empty = await mount([]);
  expect(table(empty)?.textContent).toContain(VENUE_SERVICE_STRINGS.es["prep.stations_empty"]);
});
it("omits deleted stations and their supplied status while preserving Default", async () => {
  const el = await mount([
    station({ id: "disabled", name: "Old kitchen", active: false }),
    station({ id: "bar", name: "Bar", isDefault: true }),
  ]);
  expect(
    [...table(el)!.querySelectorAll("tbody tr")].map((row) => row.textContent?.trim()),
  ).toEqual([expect.stringContaining("Bar")]);
  expect(table(el)?.textContent).not.toContain("Default");
  el.statusNotes = { disabled: "Switched off" };
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(table(el)?.textContent).not.toContain("Switched off");
  expect(table(el)?.textContent).not.toContain("Old kitchen");
});
it("orders stations by name despite legacy positions", async () => {
  const el = await mount([
    station({ id: "zulu", name: "Zulu" }),
    station({ id: "alpha", name: "Alpha" }),
    station({ id: "first", name: "Yankee" }),
  ]);
  expect(
    [...table(el)!.querySelectorAll("tbody tr")].map((row) => row.textContent?.trim()),
  ).toEqual([
    expect.stringContaining("Alpha"),
    expect.stringContaining("Yankee"),
    expect.stringContaining("Zulu"),
  ]);
});

it.each([
  ["en", "light", 390],
  ["en", "dark", 390],
  ["es", "light", 390],
  ["es", "dark", 390],
  ["en", "light", 1280],
  ["en", "dark", 1280],
  ["es", "light", 1280],
  ["es", "dark", 1280],
] as const)("keeps the table inside %s %s %ipx", async (locale, theme, width) => {
  const frame = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(width, 844);
  try {
    setLocale(locale);
    const el = await mount([bar], theme);
    const summary = el.shadowRoot!.querySelector("wt-data-table")!;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(table(el)!.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(summary.getBoundingClientRect().right).toBeLessThanOrEqual(width);
  } finally {
    await page.viewport(frame.width, frame.height);
  }
});

const outputs = {
  bar: {
    printedOn: "Epson, Star",
    shownOn: html`<span data-test="screen-device">Bar display</span>`,
  },
};
function headings(el: HTMLElement) {
  return [...(table(el)?.querySelectorAll("thead th") ?? [])].map((th) =>
    (th.getAttribute("aria-label") ?? th.textContent)?.trim(),
  );
}
it("reads each station's printers and screens in Printed on and Shown on, beside its status", async () => {
  const el = await mount();
  el.outputs = outputs;
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(headings(el)).toEqual([
    "Name",
    "Tickets printed on",
    "Shown on",
    "Held at the pass",
    "Actions",
  ]);
  const row = table(el)!.querySelector("tbody tr")!;
  expect(row.querySelector('[data-test="printed-on-bar"]')!.textContent?.trim()).toBe(
    "Epson, Star",
  );
  expect(row.querySelector('[data-test="screens-bar"] [data-test="screen-device"]')).not.toBeNull();
  const note = row.querySelectorAll("td")[0]!.querySelector('[part="station-status"]')!;
  expect(note.textContent?.trim()).toBe("Closed for today → Grill");
  expect(getComputedStyle(note).marginBlockStart).toBe("0px");
});
it("names the read-out columns in Spanish", async () => {
  setLocale("es");
  const el = await mount();
  el.outputs = outputs;
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(headings(el)).toEqual([
    VENUE_SERVICE_STRINGS.es["prep.name"],
    VENUE_SERVICE_STRINGS.es["prep.printed_on"],
    VENUE_SERVICE_STRINGS.es["prep.shown_on"],
    VENUE_SERVICE_STRINGS.es["prep.waits_for_pass"],
    VENUE_SERVICE_STRINGS.es["prep.actions"],
  ]);
});
async function mountPhone(...args: Parameters<typeof mount>) {
  await page.viewport(390, 844);
  const el = await mount(...args);
  await expect
    .poll(() => el.shadowRoot!.querySelector("wt-data-table")!.hasAttribute("phone-rows"))
    .toBe(true);
  return el;
}
const phonePart = (el: HTMLElement, id: string, part: string) =>
  table(el)!.querySelector(`tr[data-row-key="${id}"] [part="phone-row-${part}"]`)!;
const words = (node: Element) => node.textContent!.replace(/[ \n]+/g, " ").trim();
it("shows printers, screens and a held station inside the phone row, with the note below them", async () => {
  const el = await mountPhone([
    { ...bar, waitsForPass: true },
    station({ id: "grill", name: "Upstairs bar" }),
  ]);
  el.outputs = { ...outputs, grill: outputs.bar };
  await el.updateComplete;
  await expect.poll(() => words(phonePart(el, "bar", "detail"))).toContain("Epson, Star");
  const read =
    "Tickets\u00a0printed\u00a0on:\u00a0Epson, Star\u00a0· Shown\u00a0on:\u00a0Bar display";
  expect(words(phonePart(el, "bar", "title"))).toBe("Bar");
  expect(phonePart(el, "bar", "title").querySelector("[data-station-colour=blue]")).not.toBeNull();
  expect(words(phonePart(el, "grill", "detail"))).toBe(read);
  const detail = phonePart(el, "bar", "detail");
  expect(words(detail)).toBe(
    `${read}\u00a0· Held\u00a0at\u00a0the\u00a0pass:\u00a0Yes Closed for today → Grill`,
  );
  const note = detail.querySelector<HTMLElement>('[part="station-status"]')!;
  expect(note.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    detail.querySelector('[data-test="waits-for-pass-bar"]')!.getBoundingClientRect().bottom,
  );
  const halfStep = document.createElement("div");
  halfStep.style.height = "calc(var(--wt-space-1) / 2)";
  el.parentElement!.append(halfStep);
  expect(halfStep.offsetHeight).toBeGreaterThan(0);
  expect(getComputedStyle(note).marginBlockStart).toBe(`${halfStep.offsetHeight}px`);
  const type = (node: Element) => {
    const { color, fontSize, lineHeight } = getComputedStyle(node);
    return { color, fontSize, lineHeight };
  };
  expect(type(note)).toEqual(type(detail));
});

it("keeps the shared phone row's spacing", async () => {
  const el = await mountPhone();
  const reference = document.createElement("wt-data-table");
  reference.columns = [{ key: "name", label: "Name", cell: () => "Bar" }];
  reference.phoneRow = () => ({ title: "Bar" });
  reference.rows = [{}];
  el.parentElement!.append(reference);
  await expect.poll(() => reference.shadowRoot!.querySelector('[part="phone-row"]')).not.toBeNull();
  const styles = (root: ParentNode) => {
    const cell = getComputedStyle(root.querySelector("tbody td")!);
    const top = getComputedStyle(root.querySelector('[part="phone-row-top"]')!);
    const heading = getComputedStyle(root.querySelector("thead th")!);
    return [cell.paddingInline, top.paddingInline, heading.paddingInline];
  };
  expect(styles(table(el)!)).toEqual(styles(reference.shadowRoot!));
});

it.each([
  ["en", 800],
  ["es", 800],
] as const)("keeps the table with its read-outs inside %s %ipx", async (locale, width) => {
  const frame = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(width, 844);
  try {
    setLocale(locale);
    const el = await mount([
      bar,
      station({ id: "grill", name: "Upstairs bar", waitsForPass: true }),
    ]);
    const long = {
      printedOn: "Epson upstairs kitchen, Star terrace counter",
      shownOn: html`<span data-test="screen-device">Upstairs kitchen display</span>`,
    };
    el.outputs = { bar: long, grill: long };
    el.actions = {
      bar: html`<button type="button">Menu</button>`,
      grill: html`<button type="button">Menu</button>`,
    };
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const summary = el.shadowRoot!.querySelector("wt-data-table")!;
    const root = table(el)!;
    const scroll = root.querySelector<HTMLElement>(".scroll")!;
    expect(headings(el)).toHaveLength(5);
    const actionsHeading = root.querySelector("th[data-actions]")!;
    await expect
      .element(page.elementLocator(actionsHeading))
      .toHaveAccessibleName(VENUE_SERVICE_STRINGS[locale]["prep.actions"]);
    expect(summary.getBoundingClientRect().right).toBeLessThanOrEqual(width);
    const heading = root.querySelectorAll("th")[3]!;
    const range = document.createRange();
    range.selectNodeContents(heading);
    expect(
      new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size,
    ).toBeGreaterThan(1);
    for (const cell of root.querySelectorAll("th, td")) {
      const bounds = cell.getBoundingClientRect();
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const textNode = walker.currentNode;
        const text = textNode.textContent!;
        if (!text.trim() || textNode.parentElement?.closest(".visually-hidden")) continue;
        range.selectNodeContents(textNode);
        for (const box of range.getClientRects()) {
          expect(box.left, text).toBeGreaterThanOrEqual(bounds.left - 1);
          expect(box.right, text).toBeLessThanOrEqual(bounds.right + 1);
        }
      }
    }
    expect(root.textContent).toContain("Epson upstairs kitchen, Star terrace counter");
    expect(root.textContent).toContain("Upstairs kitchen display");
    const wrapped = scroll.scrollWidth;
    summary.wrapToFit = false;
    await summary.updateComplete;
    await new Promise(requestAnimationFrame);
    expect(wrapped).toBeLessThan(scroll.scrollWidth);
    scroll.scrollLeft = scroll.scrollWidth;
    await new Promise(requestAnimationFrame);
    for (const button of root.querySelectorAll<HTMLButtonElement>("td[data-pinned=end] button"))
      expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(
        scroll.getBoundingClientRect().right,
      );
  } finally {
    await page.viewport(frame.width, frame.height);
  }
});

it.each(["light", "dark"] as const)(
  "A725 paints every station swatch through the table parts in %s",
  async (theme) => {
    const colours = [
      "red",
      "orange",
      "amber",
      "yellow",
      "lime",
      "green",
      "teal",
      "cyan",
      "sky",
      "blue",
      "indigo",
      "purple",
      "magenta",
      "pink",
      "brown",
      "grey",
    ] as const;
    const el = await mount(
      colours.map((colour) => station({ id: colour, name: colour, colour })),
      theme,
    );
    const squares = [...table(el)!.querySelectorAll<HTMLElement>('[part~="station-colour"]')];
    expect(squares).toHaveLength(colours.length);
    for (const colour of colours) {
      const square = squares.find((node) => node.dataset.stationColour === colour)!;
      const probe = document.createElement("span");
      probe.style.backgroundColor =
        colour === "grey"
          ? "var(--wt-color-palette-grey)"
          : `var(--wt-color-station-${colour}-dot)`;
      el.parentElement!.append(probe);
      const actual = getComputedStyle(square);
      expect(actual.backgroundColor).toBe(getComputedStyle(probe).backgroundColor);
      expect(square.getAttribute("aria-hidden")).toBe("true");
      expect(square.getBoundingClientRect().width).toBeGreaterThan(0);
      expect(square.getBoundingClientRect().width).toBe(square.getBoundingClientRect().height);
      expect(square.closest("td")).toBe(square.closest("tr")!.querySelector("td"));
      probe.remove();
    }
  },
);

it("A725 leaves station names and status without a retired Times link", async () => {
  const el = await mount([bar, station({ id: "grill", name: "Grill" })]);
  const rows = [...table(el)!.querySelectorAll("tbody tr")];
  expect(rows).toHaveLength(2);
  expect(rows[0]!.textContent).not.toContain("Default");
  expect(rows[0]!.textContent).toContain("Closed for today → Grill");
  expect(rows[1]!.textContent).toContain("Grill");
  expect(rows.flatMap((row) => [...row.querySelectorAll('a[href*="/view/times"]')])).toEqual([]);
});

it("A773 station policy: shows whether each station waits for the pass", async () => {
  const stations = [
    station({ id: "bar", name: "Bar", waitsForPass: false }),
    station({ id: "grill", name: "Grill", waitsForPass: true }),
  ];
  const cell = (el: HTMLElement, id: string) =>
    table(el)!.querySelector(`[data-test="waits-for-pass-${id}"]`)?.textContent?.trim();
  const el = await mount(stations);
  expect(cell(el, "grill")).toBe("Yes");
  expect(cell(el, "bar")).toBe("No");
  const column = el
    .shadowRoot!.querySelector("wt-data-table")!
    .columns.find(({ key }) => key === "waitsForPass")!;
  expect(column.help?.text).toBe(
    "Its dishes wait on the station’s screen until the pass fires them.",
  );
  setLocale("es");
  const es = await mount(stations);
  expect(cell(es, "grill")).toBe("Sí");
  expect(cell(es, "bar")).toBe("No");
});

it("offers localized column choices and restores a hidden station output", async () => {
  setLocale("es-ES");
  localStorage.setItem("waitron.prep-stations.table:columns", '{"printedOn":false}');
  try {
    const el = await mount();
    const root = table(el)!;
    const chooser = root.querySelector<HTMLElement>(".columns-trigger");
    expect(chooser?.getAttribute("aria-label")).toBe(tableDefaultWords("es-ES").customiseColumns);
    await userEvent.click(chooser!);
    expect(root.querySelector('input[data-column="printedOn"]')).toHaveProperty("checked", false);
    expect(root.querySelector("wt-dialog")).toHaveProperty(
      "heading",
      tableDefaultWords("es-ES").customise,
    );
  } finally {
    localStorage.removeItem("waitron.prep-stations.table:columns");
  }
});
