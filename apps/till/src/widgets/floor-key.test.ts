import { afterEach, describe, expect, it } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import type { FloorMapFill, FloorMapOutline, FloorMapTable, WtFloorMap } from "@waitron/ui";
import "@waitron/ui/src/components/wt-floor-map.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "./test-helpers.js";
import type { TillFloorKey } from "./floor-key.js";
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
}

const rowsOf = (el: TillFloorKey, group: "colours" | "borders") => [
  ...root(el).querySelectorAll(`[data-floor-key-group="${group}"] [data-floor-key-row]`),
];

describe("till-floor-key", () => {
  it("shows a Key button and no sheet until it is pressed", async () => {
    const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
    expect(text(keyButton(el))).toBe("Key");
    expect(sheet(el).open).toBe(false);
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
    ]);
    expect(rowsOf(el, "colours").map(text)).toEqual([
      "Free",
      "Reserved",
      "Seated, nothing needed",
      "Unsent Or dishes to deliver",
      "Bill requested",
      "Collect ready dishes",
      "Needs you Fire the next course, an item sold out, take the order, check the table",
      "Forgotten",
    ]);
    expect(rowsOf(el, "borders").map(text)).toEqual([
      "Waiting",
      "Overdue",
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
    ]);
    expect(rowsOf(el, "borders").map(text)).toEqual([
      "Esperando",
      "Con retraso",
      "Por recoger o mover",
    ]);
  });

  it("divides the rows of a group, inset past the swatch, with no line under a group's last row", async () => {
    const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
    await openKey(el);
    for (const group of ["colours", "borders"] as const) {
      const rows = rowsOf(el, group);
      const line = (row: Element) => getComputedStyle(row, "::before");
      expect(line(rows[0]!).content).toBe("none");
      for (const row of rows.slice(1)) {
        expect(line(row).borderTopStyle).toBe("solid");
        expect(parseFloat(line(row).borderTopWidth)).toBeGreaterThan(0);
        const swatch = row.querySelector(".swatch")!.getBoundingClientRect();
        expect(row.getBoundingClientRect().left + parseFloat(line(row).left)).toBeGreaterThan(
          swatch.right,
        );
      }
      expect(getComputedStyle(rows.at(-1)!).borderBottomStyle).toBe("none");
    }
  });

  it("keeps every row's words clear of the divider lines, with one-line rows at the menu row height", async () => {
    await pageAt(390, 844);
    const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
    await openKey(el);
    const rows = [...rowsOf(el, "colours"), ...rowsOf(el, "borders")];
    for (const row of rows) {
      const box = row.getBoundingClientRect();
      const words = row.lastElementChild!.getBoundingClientRect();
      expect(words.top - box.top, text(row)).toBeGreaterThanOrEqual(6);
      expect(box.bottom - words.bottom, text(row)).toBeGreaterThanOrEqual(6);
    }
    expect(rows[0]!.getBoundingClientRect().height).toBe(
      parseFloat(getComputedStyle(el).getPropertyValue("--wt-menu-row-height")),
    );
  });

  it("outlines every swatch so a pale fill reads on the sheet", async () => {
    const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
    await openKey(el);
    for (const swatch of root(el).querySelectorAll<HTMLElement>(".swatch")) {
      const style = getComputedStyle(swatch);
      expect(parseFloat(style.borderTopWidth), swatch.dataset["fill"]).toBeGreaterThan(0);
      expect(style.borderTopColor, swatch.dataset["fill"]).not.toBe("rgba(0, 0, 0, 0)");
    }
  });

  it("draws Forgotten with its pulse ring, still there under reduced motion", async () => {
    await commands.emulateReducedMotion(true);
    try {
      const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
      await openKey(el);
      const forgotten = root(el).querySelector('[data-floor-key-row="danger"] .pulse')!;
      expect(forgotten).not.toBeNull();
      expect(getComputedStyle(forgotten).display).not.toBe("none");
      expect(getComputedStyle(forgotten).animationName).toBe("none");
    } finally {
      await commands.emulateReducedMotion(false);
    }
  });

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

function mapTable(id: string, x: number, fill: FloorMapFill, outline: FloorMapOutline | null) {
  return {
    id,
    label: id,
    placement: { x, y: 2, width: 2, height: 2, shape: "rect", rotation: 0 },
    fill,
    outline,
    pulse: null,
    cue: null,
    joinId: null,
    description: "",
  } satisfies FloorMapTable;
}

describe("till-floor-key draws what the map draws", () => {
  it("paints each swatch as the map paints a table in that fill and border", async () => {
    const { el } = await mountWidget<TillFloorKey>("till-floor-key", {});
    await openKey(el);
    const swatches = [...root(el).querySelectorAll<HTMLElement>("[data-floor-key-row] .swatch")];
    const tables = swatches.map((swatch, i) =>
      mapTable(
        `t${i}`,
        i * 3,
        swatch.dataset["fill"] as FloorMapFill,
        (swatch.dataset["outline"] as FloorMapOutline | undefined) ?? null,
      ),
    );
    const { el: map } = await mountWidget<WtFloorMap>("wt-floor-map", { tables });
    map.style.cssText = "display:block;inline-size:900px;block-size:200px";
    await expect.poll(() => map.shadowRoot!.querySelectorAll('[part="shape"]').length).toBe(11);
    const shapes = [...map.shadowRoot!.querySelectorAll<HTMLElement>('[part="shape"]')];
    const look = (node: Element) => {
      const style = getComputedStyle(node);
      return [style.backgroundColor, style.color, style.borderTopStyle].join(" ");
    };
    const ring = (node: Element) => {
      const drawn = node.querySelector(".ring");
      return drawn === null ? null : getComputedStyle(drawn).boxShadow;
    };
    swatches.forEach((swatch, i) => {
      const shape = shapes.find(
        (s) => s.closest("[data-table-id]")!.getAttribute("data-table-id") === `t${i}`,
      )!;
      expect(look(swatch), swatch.dataset["fill"]).toBe(look(shape));
      expect(ring(swatch), swatch.dataset["outline"]).toBe(ring(shape));
      if (swatch.dataset["outline"] === "clearing")
        expect(getComputedStyle(swatch).borderTopColor).toBe(
          getComputedStyle(shape).borderTopColor,
        );
    });
  });
});

declare module "vitest/browser" {
  interface BrowserCommands {
    emulateReducedMotion: (reduced: boolean) => Promise<void>;
  }
}
