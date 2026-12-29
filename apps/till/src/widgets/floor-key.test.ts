import { afterEach, describe, expect, it } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import type { WtFloorMap } from "@waitron/ui";
import "@waitron/ui/src/components/wt-floor-map.js";
import { slidIn } from "@waitron/ui/src/test-helpers.js";
import type { TableParty, TableState } from "../api/floor-api.js";
import { setLocale } from "../i18n/t.js";
import { mapTables } from "../state/floor-map.js";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "./test-helpers.js";
import type { TillFloorKey } from "./floor-key.js";
import { dialogOpenUnder } from "./track-dialog.js";
import "./floor-key.js";

afterEach(async () => {
  cleanupWidgets();
  setLocale("en");
  await resetPage();
});

const root = (el: TillFloorKey) => el.shadowRoot!;
const keyButton = (el: TillFloorKey) =>
  root(el).querySelector<HTMLElement>("[data-floor-key-button]")!;
const sheet = (el: TillFloorKey) => root(el).querySelector("wt-step-sheet")!;
const dialogName = (el: TillFloorKey) =>
  sheet(el).shadowRoot!.querySelector('[role="dialog"]')!.getAttribute("aria-label");
const text = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();

async function openKey(el: TillFloorKey): Promise<void> {
  await userEvent.click(page.elementLocator(keyButton(el)));
  await el.updateComplete;
  await sheet(el).updateComplete;
  await expect.poll(() => sheet(el).open).toBe(true);
  await slidIn(sheet(el).shadowRoot!.querySelector('[part="sheet"]')!);
}

const rowsOf = (el: TillFloorKey, group: "colours" | "borders") => [
  ...root(el).querySelectorAll(`[data-floor-key-group="${group}"] [data-floor-key-row]`),
];

/** The row whose first words, above any second line, are `words`. */
const rowSaying = (el: TillFloorKey, words: string) =>
  [...rowsOf(el, "colours"), ...rowsOf(el, "borders")].find(
    (row) => (row.lastElementChild as HTMLElement).innerText.split("\n")[0] === words,
  )!;

const icons = (el: TillFloorKey) =>
  [...root(el).querySelectorAll('[data-floor-key-group="icons"] [data-floor-key-icon]')].map(
    (item) => [item.querySelector("wt-icon")!.getAttribute("name"), text(item)],
  );

describe("till-floor-key", () => {
  it("ends with one Icons line saying what a list row's small grey icons mean", async () => {
    const { el, host } = await mountWidget<TillFloorKey>("till-floor-key", {});
    host.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
    await openKey(el);
    expect(icons(el)).toEqual([
      ["floor-held", "Held"],
      ["floor-unsent", "Not sent"],
    ]);
    const line = root(el).querySelector('[data-floor-key-group="icons"]')!;
    const items = [...line.querySelectorAll("[data-floor-key-icon]")];
    expect(items[0]!.getBoundingClientRect().top).toBe(items[1]!.getBoundingClientRect().top);
    for (const item of items)
      expect(getComputedStyle(item.querySelector("wt-icon")!).color).toBe("rgb(7, 8, 9)");
  });

  it.each([390, 1024])(
    "places the Icons line's words where a2d draws them at %i px",
    async (width) => {
      await pageAt(width, 844);
      const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
      await openKey(el);
      const line = root(el)
        .querySelector('[data-floor-key-group="icons"]')!
        .getBoundingClientRect();
      const [held, unsent] = [
        ...root(el).querySelectorAll('[data-floor-key-group="icons"] [data-floor-key-icon] span'),
      ].map((words) => words.getBoundingClientRect().left - line.left);
      const free = rowSaying(el, "Free").lastElementChild!.getBoundingClientRect().left - line.left;
      expect(held).toBeCloseTo(free, 0);
      expect(held).toBeCloseTo(68, 0);
      // a2d: the second pair starts half the row's words area in, then 12 px; its words 40 px later.
      expect(unsent).toBeCloseTo(20 + (line.width - 36) / 2 + 12 + 40, 0);
    },
  );

  it("shows a Key button and no sheet until it is pressed", async () => {
    const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
    expect(text(keyButton(el))).toBe("Key");
    expect(sheet(el).open).toBe(false);
  });

  it("draws the button's word at the body size, in a 36 px button with a 44 px tap area", async () => {
    const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
    const inner = keyButton(el).shadowRoot!.querySelector("button")!;
    expect(getComputedStyle(inner).fontSize).toBe("14px");
    expect(inner.getBoundingClientRect().height).toBe(36);
    expect(root(el).querySelector(".tap")!.getBoundingClientRect().height).toBe(44);
  });

  it("counts as an open window only while its sheet is open", async () => {
    const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
    expect(dialogOpenUnder(el)).toBe(false);
    await openKey(el);
    expect(dialogOpenUnder(el)).toBe(true);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => sheet(el).open).toBe(false);
    expect(dialogOpenUnder(el)).toBe(false);
  });

  it.each([
    [1024, 600],
    [390, 600],
  ])("keeps its title at the top as the rows scroll at %i x %i", async (width, height) => {
    await pageAt(width, height);
    const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
    await openKey(el);
    await expect.poll(() => sheet(el).hasAttribute("data-placing")).toBe(false);
    await expect.element(page.getByRole("dialog", { name: "Key", exact: true })).toBeVisible();
    const title = root(el).querySelector("[data-floor-key-title]")!;
    expect(page.getByRole("heading", { name: "Key" }).elements()).toEqual([title]);
    const rows = sheet(el).shadowRoot!.querySelector<HTMLElement>('[part="rows"]')!;
    rows.scrollTop = rows.scrollHeight;
    await expect.poll(() => rows.scrollTop).toBeGreaterThan(0);
    const panel = sheet(el).shadowRoot!.querySelector('[part="sheet"]')!;
    const at = title.getBoundingClientRect();
    expect(at.top).toBeGreaterThanOrEqual(panel.getBoundingClientRect().top);
    expect(at.bottom).toBeLessThanOrEqual(rows.getBoundingClientRect().top);
    expect(root(el).elementFromPoint(at.left + at.width / 2, at.top + at.height / 2)).toBe(title);
    const last = rowsOf(el, "borders").at(-1)!.getBoundingClientRect();
    expect(last.bottom).toBeLessThanOrEqual(rows.getBoundingClientRect().bottom);
  });

  it("draws Colours close under the title, as drawn", async () => {
    await pageAt(390, 844);
    const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
    await openKey(el);
    const title = root(el).querySelector("[data-floor-key-title]")!.getBoundingClientRect();
    const colours = root(el).querySelector("[data-sheet-heading]")!;
    const words =
      colours.getBoundingClientRect().top + parseFloat(getComputedStyle(colours).paddingTop);
    expect(words - title.bottom).toBe(16);
  });

  it("opens a sheet headed Key with its Colours and Borders", async () => {
    const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
    await openKey(el);
    expect(dialogName(el)).toBe("Key");
    const title = root(el).querySelector("[data-floor-key-title]")!;
    expect(text(title)).toBe("Key");
    expect(Number(getComputedStyle(title).fontWeight)).toBeGreaterThanOrEqual(600);
    expect(parseFloat(getComputedStyle(title).fontSize)).toBeGreaterThan(
      parseFloat(getComputedStyle(root(el).querySelector("[data-sheet-heading]")!).fontSize),
    );
    expect(getComputedStyle(title).textTransform).toBe("none");
    expect([...root(el).querySelectorAll("[data-sheet-heading]")].map(text)).toEqual([
      "Colours",
      "Borders",
      "Icons",
    ]);
    expect(rowsOf(el, "colours").map(text)).toEqual([
      "Free",
      "Reserved",
      "Seated, nothing needed",
      "Not sent",
      "Wants to pay",
      "Collect ready dishes",
      "Needs you Fire the next course, an item sold out, take the order, check the table, receipt or invoice to correct, invoice to issue. Calling, Allergy alert, Order waiting",
      "Forgotten",
    ]);
    expect(rowsOf(el, "borders").map(text)).toEqual([
      "Food on its way",
      "Late",
      "Needs clearing or moving",
    ]);
  });

  it("says the key in Spanish", async () => {
    setLocale("es-ES");
    const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
    expect(text(keyButton(el))).toBe("Leyenda");
    await openKey(el);
    expect(dialogName(el)).toBe("Leyenda");
    expect([...root(el).querySelectorAll("[data-sheet-heading]")].map(text)).toEqual([
      "Colores",
      "Bordes",
      "Iconos",
    ]);
    expect(icons(el)).toEqual([
      ["floor-held", "En espera"],
      ["floor-unsent", "Sin enviar"],
    ]);
    const colours = rowsOf(el, "colours").map(text);
    expect(colours).toContain("Ocupada, sin tareas");
    expect(colours.at(-1)).toBe("Olvidado");
    expect(rowsOf(el, "borders").map(text)).toEqual([
      "Platos en camino",
      "Retraso",
      "Por recoger o mover",
    ]);
  });

  it.each([390, 1280])(
    "divides a group's rows from edge to edge, with no line above its first or under its last (%i px)",
    async (width) => {
      await pageAt(width, 844);
      const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
      await openKey(el);
      const panel = sheet(el).shadowRoot!.querySelector('[part="sheet"]')!.getBoundingClientRect();
      for (const group of ["colours", "borders"] as const) {
        const rows = rowsOf(el, group);
        expect(getComputedStyle(rows[0]!).borderTopStyle).toBe("none");
        expect(getComputedStyle(rows.at(-1)!).borderBottomStyle).toBe("none");
        for (const row of rows.slice(1)) {
          const { borderTopStyle, borderTopWidth, borderLeftWidth } = getComputedStyle(row);
          expect(borderTopStyle, text(row)).toBe("solid");
          expect([borderTopWidth, borderLeftWidth], text(row)).toEqual(["1px", "0px"]);
          const box = row.getBoundingClientRect();
          // The sheet's own line runs down each side.
          expect([box.left, box.right], text(row)).toEqual([panel.left + 1, panel.right - 1]);
        }
      }
    },
  );

  it("keeps every row's words clear of the divider lines, with one-line rows 44 px tall", async () => {
    await pageAt(390, 844);
    const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
    await openKey(el);
    const panel = sheet(el).shadowRoot!.querySelector('[part="sheet"]')!;
    await Promise.all(panel.getAnimations().map((animation) => animation.finished));
    const rows = [...rowsOf(el, "colours"), ...rowsOf(el, "borders")];
    for (const row of rows) {
      const box = row.getBoundingClientRect();
      const words = row.lastElementChild!.getBoundingClientRect();
      expect(words.top - box.top, text(row)).toBeGreaterThanOrEqual(4);
      expect(box.bottom - words.bottom, text(row)).toBeGreaterThanOrEqual(4);
      for (const line of [row, ...row.querySelectorAll("small")])
        expect(getComputedStyle(line).fontSize, text(row)).toBe("14px");
    }
    for (const words of ["Free", "Reserved", "Forgotten", "Late"])
      expect(rowSaying(el, words).getBoundingClientRect().height, words).toBeCloseTo(44);
  });

  it("edges only the Free swatch in grey, as the map does", async () => {
    const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
    await openKey(el);
    const edge = (row: Element) => {
      const { borderTopWidth, borderTopStyle, borderTopColor } = getComputedStyle(
        row.querySelector(".swatch")!,
      );
      return { borderTopWidth, borderTopStyle, borderTopColor };
    };
    const line = document.createElement("span");
    line.style.color = "var(--wt-color-field-line)";
    root(el).append(line);
    for (const row of rowsOf(el, "colours"))
      expect(edge(row), text(row)).toEqual({
        borderTopWidth: "1px",
        borderTopStyle: "solid",
        borderTopColor: text(row) === "Free" ? getComputedStyle(line).color : "rgba(0, 0, 0, 0)",
      });
    const [waiting, overdue, clearing] = rowsOf(el, "borders").map(edge);
    expect(waiting!.borderTopColor).toBe("rgba(0, 0, 0, 0)");
    expect(overdue!.borderTopColor).toBe("rgba(0, 0, 0, 0)");
    expect(clearing).toMatchObject({ borderTopWidth: "4px", borderTopStyle: "dashed" });
  });

  it.each(["Forgotten", "Late"])(
    "draws %s with its pulse ring, still there under reduced motion",
    async (words) => {
      await commands.emulateReducedMotion(true);
      try {
        const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
        await openKey(el);
        const pulse = rowSaying(el, words).querySelector(".pulse")!;
        expect(pulse).not.toBeNull();
        expect(getComputedStyle(pulse).display).not.toBe("none");
        expect(getComputedStyle(pulse).animationName).toBe("none");
      } finally {
        await commands.emulateReducedMotion(false);
      }
    },
  );

  it("closes on Escape and gives focus back to the Key button", async () => {
    const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
    keyButton(el).focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => sheet(el).open).toBe(true);
    await expect
      .poll(() => sheet(el).shadowRoot!.querySelector(".sheet")!.matches(":focus-within, :focus"))
      .toBe(true);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => sheet(el).open).toBe(false);
    await expect.poll(() => keyButton(el).matches(":focus-within")).toBe(true);
  });

  it("is a bottom sheet on a phone and a panel on a wide screen", async () => {
    await pageAt(390, 844);
    const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
    await openKey(el);
    await expect.poll(() => sheet(el).hasAttribute("data-sheet-panel")).toBe(false);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => sheet(el).open).toBe(false);
    await pageAt(1280, 800);
    await openKey(el);
    await expect.poll(() => sheet(el).hasAttribute("data-sheet-panel")).toBe(true);
  });
});

const now = Date.parse("2026-12-09T20:00:00.000Z");

const party: TableParty = {
  kitchenNote: { scope: { partyId: "p" }, note: null, revision: 0, ownerRevision: 1 },
  id: "p",
  revision: 1,
  guestCount: 2,
  state: "open",
  name: null,
  displayName: "Table 2",
  openingBillId: "b",
  outstanding: "20.00",
  billCount: 1,
  tableIds: ["t"],
  unsentDrafts: [],
  reminder: null,
};
const draft = {
  billId: "b",
  billNumber: 1,
  ownerId: "o",
  ownerName: "Alex",
  lineCount: 1,
  savedAt: "2026-12-09T19:00:00.000Z",
};
const free = { party: null, state: "free", condition: "free", hasOpenTab: false } as const;

/** A table in the state each row's words name, which the floor's own code then paints. */
const TABLE_SAYING: Record<string, Partial<TableState>> = {
  Free: free,
  Reserved: { ...free, nextReservation: { time: "21:00" } },
  "Seated, nothing needed": {},
  "Not sent": { party: { ...party, unsentDrafts: [draft] } },
  "Wants to pay": { signals: [{ kind: "bill_requested", requestedAt: draft.savedAt }] },
  "Collect ready dishes": { readyToServe: 1 },
  "Needs you": { signals: [{ kind: "held_unavailable", groupId: "g", lineNames: ["Steak"] }] },
  Forgotten: { timingBand: "forgotten" },
  "Food on its way": { timingBand: "warm" },
  Late: { timingBand: "overdue" },
  "Needs clearing or moving": { ...free, condition: "needs_clearing" },
};

function tableIn(state: Partial<TableState>, i: number): TableState {
  return {
    id: `t${i}`,
    label: `T${i}`,
    shortName: `T${i}`,
    zoneId: "z1",
    state: "open-tab",
    condition: "held",
    hasOpenTab: true,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: {
      placement: { x: i * 3, y: 2, width: 2, height: 2, shape: "rect", rotation: 0 },
      seats: 2,
      fixed: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 1,
    },
    signals: [],
    ...state,
    party: state.party === null ? null : { ...party, ...state.party, id: `p${i}` },
  };
}

describe("till-floor-key draws what the map draws", () => {
  it("paints each row as the map paints a table in the state its words name", async () => {
    const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
    await openKey(el);
    const said = Object.keys(TABLE_SAYING);
    expect(rowsOf(el, "colours").length + rowsOf(el, "borders").length).toBe(said.length);
    const { el: map } = await mountWidget<WtFloorMap>("wt-floor-map", {
      tables: mapTables(Object.values(TABLE_SAYING).map(tableIn), now),
      reducedMotion: false,
    });
    map.style.cssText = "display:block;inline-size:900px;block-size:200px";
    const shapes = () => [...map.shadowRoot!.querySelectorAll<HTMLElement>('[part="shape"]')];
    await expect.poll(() => shapes().length).toBe(said.length);

    const look = (node: Element) => {
      const { backgroundColor, color, borderTopStyle } = getComputedStyle(node);
      return { backgroundColor, color, borderTopStyle };
    };
    const ring = (node: Element, kind: ".ring" | ".pulse") => {
      const drawn = node.querySelector(kind);
      if (drawn === null) return null;
      const { animationName, animationDuration } = getComputedStyle(drawn);
      for (const animation of drawn.getAnimations()) animation.cancel();
      return { animationName, animationDuration, boxShadow: getComputedStyle(drawn).boxShadow };
    };
    for (const [i, words] of said.entries()) {
      const swatch = rowSaying(el, words).querySelector(".swatch")!;
      const shape = shapes().find(
        (each) => each.closest<HTMLElement>("[data-table-id]")!.dataset["tableId"] === `t${i}`,
      )!;
      expect(look(swatch), words).toEqual(look(shape));
      expect(ring(swatch, ".ring"), words).toEqual(ring(shape, ".ring"));
      expect(ring(swatch, ".pulse"), words).toEqual(ring(shape, ".pulse"));
      if (words === "Needs clearing or moving")
        expect(getComputedStyle(swatch).borderTopColor).toBe(
          getComputedStyle(shape).borderTopColor,
        );
    }
  });
});

declare module "vitest/browser" {
  interface BrowserCommands {
    emulateReducedMotion: (reduced: boolean) => Promise<void>;
  }
}
