import { render } from "lit";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import {
  cleanupWidgets,
  expectActionsSideBySide,
  expectLoneActionAtLeft,
  mountWidget,
  pageAt,
  resetPage,
  sizeActionsAsTheTill,
  usePhoneFont,
} from "./test-helpers.js";
import { es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import "./floor-zone-menu.js";
import type { TillFloorZoneMenu } from "./floor-zone-menu.js";
import type { FloorZone, TableState, TableToday } from "../api/floor-api.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

const terrace: FloorZone = {
  id: "z1",
  name: "Terrace",
  displayOrder: 0,
  active: true,
  closesAt: null,
  closed: false,
  hasPlan: false,
  layoutSetName: "Dinner",
  layoutDue: null,
  serviceMode: "table_tab",
};

function table(id: string, over: Partial<TableToday> = {}): TableState {
  return {
    id,
    label: id.slice(1),
    shortName: id.slice(1),
    zoneId: "z1",
    state: "free",
    condition: "free",
    hasOpenTab: false,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: {
      placement: { x: 2, y: 2, width: 8, height: 8, shape: "rect", rotation: 0 },
      seats: 4,
      fixed: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 0,
      ...over,
    },
    signals: [],
    party: null,
  };
}

const placed = table("t1");
const spare = table("t9", { placement: null });
const fixedSpare = table("t8", { placement: null, fixed: true });
const takenOff = table("t3", { placement: null, takenOff: true });

async function mount(tables: TableState[] = [placed, spare, fixedSpare, takenOff]) {
  const { el } = await mountWidget<TillFloorZoneMenu>("till-floor-zone-menu", {
    zone: terrace,
    tables,
    canChangeToday: true,
  });
  return el;
}

function captured(el: TillFloorZoneMenu): unknown[] {
  const seen: unknown[] = [];
  for (const type of ["zone-place-spare", "zone-put-back", "zone-reset"])
    el.addEventListener(type, (event) => {
      const custom = event as CustomEvent;
      seen.push({
        type,
        detail: custom.detail,
        bubbles: custom.bubbles,
        composed: custom.composed,
      });
    });
  return seen;
}

const root = (el: TillFloorZoneMenu) => el.shadowRoot!;
const dialogOf = (el: TillFloorZoneMenu, name: string) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-dialog"]>(`wt-dialog[data-dialog="${name}"]`)!;
const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, " ").trim();

async function choose(el: TillFloorZoneMenu, item: string): Promise<void> {
  root(el).querySelector<HTMLElement>(`[data-menu-item="${item}"]`)!.click();
  await el.updateComplete;
}

it("is a menu named Today's plan holding the three actions", async () => {
  const el = await mount();
  const menu = root(el).querySelector("wt-row-actions")!;
  expect(menu.getAttribute("label")).toBe("Today's plan");
  expect([...menu.querySelectorAll("wt-button")].map(text)).toEqual([
    "Add a spare table",
    "Taken off",
    "Reset to Dinner plan",
  ]);
  expect(dialogOf(el, "spares").open).toBe(false);
  expect(dialogOf(el, "taken-off").open).toBe(false);
  expect(dialogOf(el, "reset").open).toBe(false);
});

it("draws nothing without a zone", async () => {
  const { el } = await mountWidget<TillFloorZoneMenu>("till-floor-zone-menu", {
    zone: null,
    tables: [spare],
  });
  expect(root(el).querySelector("wt-row-actions")).toBeNull();
});

it("lists the movable spares in number order, and places the one picked", async () => {
  const el = await mount([
    placed,
    table("t10", { placement: null }),
    table("t2", { placement: null }),
    spare,
    fixedSpare,
    takenOff,
  ]);
  const seen = captured(el);
  await choose(el, "spares");

  const dialog = dialogOf(el, "spares");
  expect(dialog.open).toBe(true);
  expect(dialog.heading).toBe("Add a spare table");
  expect(
    [...dialog.querySelectorAll<HTMLElement>("[data-spare]")].map((row) => [
      row.dataset.spare,
      text(row),
    ]),
  ).toEqual([
    ["t2", "2"],
    ["t9", "9"],
    ["t10", "10"],
  ]);

  dialog.querySelector<HTMLElement>('[data-spare="t10"]')!.click();
  await el.updateComplete;

  expect(seen).toEqual([
    { type: "zone-place-spare", detail: { tableId: "t10" }, bubbles: true, composed: true },
  ]);
  expect(dialog.open).toBe(false);
});

it("says there are no spares", async () => {
  const el = await mount([placed, fixedSpare, takenOff]);
  await choose(el, "spares");
  const dialog = dialogOf(el, "spares");
  expect(dialog.querySelectorAll("[data-spare]")).toHaveLength(0);
  expect(text(dialog.querySelector('[role="status"]'))).toBe("No spare tables");
});

it("lists the tables taken off today in number order, each with Put back", async () => {
  const el = await mount([
    placed,
    spare,
    table("t10", { takenOff: true }),
    table("t2", { takenOff: true }),
    table("x9", { takenOff: true }),
  ]);
  const seen = captured(el);
  await choose(el, "taken-off");

  const dialog = dialogOf(el, "taken-off");
  expect(dialog.open).toBe(true);
  expect(dialog.hasAttribute("full-screen")).toBe(true);
  const topBar = dialog.querySelector("wt-top-bar")!;
  expect(topBar.heading).toBe("Taken off");
  expect(topBar.subtitle).toBe("Terrace");
  expect(
    [...dialog.querySelectorAll<HTMLElement>("[data-taken-off]")].map((row) => [
      row.dataset.takenOff,
      text(row.querySelector("[data-label]")),
      text(row.querySelector("[data-put-back]")),
    ]),
  ).toEqual([
    ["t2", "2", "Put back"],
    ["x9", "9", "Put back"],
    ["t10", "10", "Put back"],
  ]);

  dialog.querySelector<HTMLElement>('[data-taken-off="t10"] [data-put-back]')!.click();
  await el.updateComplete;

  expect(seen).toEqual([
    { type: "zone-put-back", detail: { tableId: "t10" }, bubbles: true, composed: true },
  ]);
  expect(dialog.open).toBe(false);
});

it("gives the Taken off row the drawing's height and surface", async () => {
  const el = await mount([takenOff]);
  await choose(el, "taken-off");
  const row = dialogOf(el, "taken-off").querySelector<HTMLElement>("[data-taken-off]")!;
  await expect.poll(() => row.getBoundingClientRect().height).toBeGreaterThanOrEqual(64);
  const surface = document.createElement("span");
  surface.style.backgroundColor = "var(--wt-color-surface)";
  row.append(surface);
  expect(getComputedStyle(row).backgroundColor).toBe(getComputedStyle(surface).backgroundColor);
});

it("says None when no table is taken off", async () => {
  const el = await mount([placed, spare]);
  await choose(el, "taken-off");
  const dialog = dialogOf(el, "taken-off");
  expect(dialog.querySelectorAll("[data-taken-off]")).toHaveLength(0);
  expect(text(dialog.querySelector('[role="status"]'))).toBe("None");
});

it("asks before resetting the zone, and sends nothing on Cancel", async () => {
  const el = await mount();
  const seen = captured(el);
  await choose(el, "reset");

  const dialog = dialogOf(el, "reset");
  expect(dialog.open).toBe(true);
  expect(dialog.heading).toBe("Reset Terrace?");
  expect(text(dialog.querySelector("[data-reset-body]"))).toBe(
    "Free tables go back now; tables with guests or still to clear show Needs moving once free.",
  );
  const confirm = dialog.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-reset-confirm]")!;
  expect(text(confirm)).toBe("Reset");
  expect(confirm.variant).toBe("danger");

  dialog.querySelector<HTMLElement>("[data-cancel]")!.click();
  await el.updateComplete;
  expect(dialog.open).toBe(false);
  expect(seen).toEqual([]);

  await choose(el, "reset");
  expect(dialog.open).toBe(true);
  confirm.click();
  await el.updateComplete;
  expect(seen).toEqual([
    { type: "zone-reset", detail: { zoneId: "z1" }, bubbles: true, composed: true },
  ]);
  expect(dialog.open).toBe(false);
});

it("Cancel or Back closes a list without sending anything", async () => {
  const el = await mount();
  const seen = captured(el);
  for (const name of ["spares", "taken-off"]) {
    await choose(el, name);
    const dialog = dialogOf(el, name);
    if (name === "taken-off")
      dialog
        .querySelector("wt-top-bar")!
        .dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));
    else dialog.querySelector<HTMLElement>("[data-cancel]")!.click();
    await el.updateComplete;
    expect(dialogOf(el, name).open).toBe(false);
  }
  expect(seen).toEqual([]);
});

it("closes on Escape", async () => {
  const el = await mount();
  const seen = captured(el);
  await choose(el, "reset");
  const dialog = dialogOf(el, "reset");
  const closed = new Promise((resolve) =>
    dialog.addEventListener("wt-close", resolve, { once: true }),
  );
  await userEvent.keyboard("{Escape}");
  await closed;
  await el.updateComplete;
  expect(dialog.open).toBe(false);
  expect(seen).toEqual([]);
});

it("speaks Spanish", async () => {
  setLocale("es-ES");
  const el = await mount();
  const menu = root(el).querySelector("wt-row-actions")!;
  expect(menu.getAttribute("label")).toBe("Plano de hoy");
  expect([...menu.querySelectorAll("wt-button")].map(text)).toEqual([
    "Añadir mesa de reserva",
    "Quitadas",
    "Volver al plano Dinner",
  ]);
  await choose(el, "reset");
  expect(dialogOf(el, "reset").heading).toBe("¿Restablecer Terrace?");
  expect(text(dialogOf(el, "reset").querySelector("[data-reset-body]"))).toBe(
    "Las libres vuelven ya; las que tienen clientes o están por recoger aparecen Por mover al quedar libres.",
  );
  expect(text(dialogOf(el, "reset").querySelector("[data-reset-confirm]"))).toBe("Restablecer");
  expect(text(dialogOf(el, "reset").querySelector("[data-cancel]"))).toBe("Cancelar");
  expect(text(dialogOf(el, "taken-off").querySelector("[data-put-back]"))).toBeUndefined();

  el.tables = [placed];
  dialogOf(el, "reset").querySelector<HTMLElement>("[data-cancel]")!.click();
  await choose(el, "spares");
  expect(text(dialogOf(el, "spares").querySelector('[role="status"]'))).toBe(
    "No hay mesas de reserva",
  );
  dialogOf(el, "spares").querySelector<HTMLElement>("[data-cancel]")!.click();
  await choose(el, "taken-off");
  expect(text(dialogOf(el, "taken-off").querySelector('[role="status"]'))).toBe("Ninguna");

  el.tables = [takenOff];
  await el.updateComplete;
  expect(text(dialogOf(el, "taken-off").querySelector("[data-put-back]"))).toBe("Volver a poner");
});

it("lists spares and tables taken off by their names for today, in that name's order", async () => {
  const el = await mount([
    placed,
    table("t2", { placement: null, name: "Window" }),
    table("t10", { placement: null }),
    spare,
    table("t4", { takenOff: true, name: "Window" }),
    table("t5", { takenOff: true }),
  ]);
  await choose(el, "spares");
  expect(
    [...dialogOf(el, "spares").querySelectorAll<HTMLElement>("[data-spare]")].map((row) => [
      row.dataset.spare,
      text(row),
    ]),
  ).toEqual([
    ["t9", "9"],
    ["t10", "10"],
    ["t2", "Window"],
  ]);
  dialogOf(el, "spares").querySelector<HTMLElement>("[data-cancel]")!.click();
  await el.updateComplete;
  await choose(el, "taken-off");
  expect(
    [...dialogOf(el, "taken-off").querySelectorAll<HTMLElement>("[data-taken-off]")].map((row) => [
      row.dataset.takenOff,
      text(row.querySelector("[data-label]")),
    ]),
  ).toEqual([
    ["t5", "5"],
    ["t4", "Window"],
  ]);
});

it("counts a taken-off group once and puts it back from one row", async () => {
  const joined = {
    takenOff: true,
    placement: null,
    joinId: "joined",
    joinSeats: 8,
    joinName: "Window pair",
  };
  const el = await mount([
    table("t2", joined),
    table("t3", joined),
    table("t9", { takenOff: true }),
  ]);
  const seen = captured(el);
  const layout = document.createElement("div");
  el.append(layout);
  render(el.layoutLayer()!.rows, layout);
  expect(
    layout.querySelector<HTMLElementTagNameMap["wt-menu-row"]>(
      '[data-menu-item="taken-off"] wt-menu-row',
    )!.value,
  ).toBe(2);
  await choose(el, "taken-off");

  const controls = [...dialogOf(el, "taken-off").querySelectorAll<HTMLElement>("[data-taken-off]")];
  expect(controls.map((row) => text(row.querySelector("[data-label]")))).toEqual([
    "9",
    "Window pair",
  ]);
  expect(text(controls[1]!.querySelector(".taken-swatch"))).toBe("2 + 3");
  expect(text(controls[1]!.querySelector("[data-taken-detail]"))).toBe("8 seats");
  controls[1]!.querySelector<HTMLElement>("[data-put-back]")!.click();
  expect(seen).toEqual([
    { type: "zone-put-back", detail: { tableId: "t2" }, bubbles: true, composed: true },
  ]);
});

it("names an unnamed group in the list as its tables' names, and keeps the swatch's plus", async () => {
  const joined = { takenOff: true, placement: null, joinId: "joined", joinSeats: 8 };
  const el = await mount([
    table("t10", { ...joined, name: "Window 10" }),
    table("t2", { ...joined, name: "Window 2" }),
  ]);
  await choose(el, "taken-off");
  expect(text(dialogOf(el, "taken-off").querySelector("[data-label]"))).toBe(
    "Window 2 and Window 10",
  );
  expect(text(dialogOf(el, "taken-off").querySelector(".taken-swatch"))).toBe("2 + 10");
});

it.each([
  ["en", "8 seats · taken off at 19:40", "taken off at 19:40"],
  ["es-ES", "8 plazas · fuera del plano desde las 19:40", "fuera del plano desde las 19:40"],
])("shows the take-off time for joined and single tables in %s", async (locale, pair, single) => {
  setLocale(locale);
  const off = {
    placement: null,
    takenOff: true,
    takenOffAt: new Date(2026, 9, 14, 19, 40).toISOString(),
  };
  const joined = { ...off, joinId: "joined", joinSeats: 8 };
  const el = await mount([
    table("t2", joined),
    table("t3", joined),
    table("t9", { ...off, seats: null }),
  ]);
  await choose(el, "taken-off");

  const dialog = dialogOf(el, "taken-off");
  expect(text(dialog.querySelector('[data-taken-off="t2"] [data-taken-detail]'))).toBe(pair);
  expect(text(dialog.querySelector('[data-taken-off="t9"] [data-taken-detail]'))).toBe(single);
});

it.each([390, 1024])(
  "puts the spares window's lone Cancelar at its left on the shared row, at %i px",
  async (width) => {
    onTestFinished(resetPage);
    onTestFinished(() => setLocale("en"));
    await usePhoneFont();
    setLocale("es");
    await pageAt(width, 844);
    const el = await mount();
    sizeActionsAsTheTill(el);
    await choose(el, "spares");
    const row = dialogOf(el, "spares").querySelector('wt-form-actions[slot="footer"]')!;
    expect(row).not.toBeNull();
    await vi.waitFor(() => expectLoneActionAtLeft(row, es["action.cancel"]), 5_000);
    expect(row.querySelector('[slot="cancel"]')).toBe(row.querySelector("[data-cancel]"));
  },
);

it.each([390, 1024])(
  "puts Cancelar at the reset window's left and Restablecer at its right on the shared row, at %i px",
  async (width) => {
    onTestFinished(resetPage);
    onTestFinished(() => setLocale("en"));
    await usePhoneFont();
    setLocale("es");
    await pageAt(width, 844);
    const el = await mount();
    sizeActionsAsTheTill(el);
    await choose(el, "reset");
    const row = dialogOf(el, "reset").querySelector('wt-form-actions[slot="footer"]')!;
    expect(row).not.toBeNull();
    await vi.waitFor(
      () => expectActionsSideBySide(row, [es["action.cancel"], es["floor.reset_confirm"]]),
      5_000,
    );
    expect(row.querySelector('[slot="cancel"]')).toBe(row.querySelector("[data-cancel]"));
  },
);
