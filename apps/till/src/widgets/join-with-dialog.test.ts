import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  PHONE_FONT,
  cleanupWidgets,
  drawnLines,
  expectLoneActionAtLeft,
  loadPhoneFont,
  mountWidget,
  pageAt,
  resetPage,
  sizeActionsAsTheTill,
  usePhoneFont,
} from "./test-helpers.js";
import { es } from "../i18n/strings.js";
import { fill, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import "./join-with-dialog.js";
import type { TillJoinWithDialog } from "./join-with-dialog.js";
import type { TableParty, TableState } from "../api/floor-api.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

function table(id: string, over: Partial<TableState> = {}): TableState {
  return {
    id,
    label: id.slice(1),
    zoneId: "z1",
    state: "free",
    condition: "free",
    hasOpenTab: false,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: null,
    signals: [],
    party: null,
    shortName: over.label ?? id.slice(1),
    ...over,
  };
}

const ana: TableParty = {
  kitchenNote: { scope: { partyId: "P" }, note: null, revision: 0, ownerRevision: 1 },
  id: "P",
  revision: 1,
  guestCount: 2,
  state: "open",
  name: "Ana",
  displayName: "Ana",
  openingBillId: null,
  outstanding: "0.00",
  billCount: 1,
  tableIds: ["t3"],
  unsentDrafts: [],
  reminder: null,
};

async function mount(over: Partial<TillJoinWithDialog> = {}): Promise<TillJoinWithDialog> {
  const { el } = await mountWidget<TillJoinWithDialog>("till-join-with-dialog", {
    table: table("t1"),
    heading: "Join 1 with",
    targets: [
      table("t2"),
      table("t3", { label: "3", state: "open-tab", condition: "held", party: ana }),
      table("t4", { label: "4+5" }),
      table("t6", { condition: "needs_clearing" }),
    ],
    ...over,
  });
  return el;
}

const dialogOf = (el: TillJoinWithDialog) => el.shadowRoot!.querySelector("wt-dialog")!;
const tiles = (el: TillJoinWithDialog) => {
  const drawn = [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-target]")];
  expect(drawn.every((each) => each.localName === "wt-choice-tile")).toBe(true);
  return drawn as HTMLElementTagNameMap["wt-choice-tile"][];
};
const part = (tile: HTMLElementTagNameMap["wt-choice-tile"], name: string) =>
  tile.shadowRoot!.querySelector(`[part=${name}]`)!.textContent!.trim();
const rows = async (el: TillJoinWithDialog) =>
  Promise.all(
    tiles(el).map(async (tile) => {
      await tile.updateComplete;
      return {
        id: tile.dataset.target,
        text: `${part(tile, "label")} ${part(tile, "hint")}`,
        disabled: tile.disabled,
      };
    }),
  );

function captured(el: TillJoinWithDialog) {
  const seen: unknown[] = [];
  el.addEventListener("join-with-pick", (event) =>
    seen.push({ pick: (event as CustomEvent).detail }),
  );
  el.addEventListener("join-with-close", () => seen.push("close"));
  return seen;
}

it("lists the zone's other tables with their condition and sends the pick", async () => {
  const el = await mount();
  const seen = captured(el);
  expect(dialogOf(el).open).toBe(true);
  expect(dialogOf(el).heading).toBe("Join 1 with");
  expect(await rows(el)).toEqual([
    { id: "t2", text: "2 Free", disabled: false },
    { id: "t3", text: "3 Seated: Ana", disabled: false },
    { id: "t4", text: "4+5 Free", disabled: false },
    { id: "t6", text: "6 Needs clearing", disabled: true },
  ]);

  el.shadowRoot!.querySelector<HTMLElement>('[data-target="t3"]')!.click();

  expect(seen).toEqual([{ pick: { tableId: "t1", targetId: "t3" } }, "close"]);
});

it("lists a table that needs moving but cannot pick it, showing only its state, and Needs clearing first", async () => {
  const today = {
    placement: { x: 0, y: 0, width: 2, height: 2, shape: "round" as const, rotation: 0 },
    seats: 2,
    fixed: false,
    takenOff: false,
    joinId: null,
    joinSeats: null,
    zoneRevision: 0,
    needsMoving: true,
  };
  const el = await mount({
    targets: [table("t7", { today }), table("t8", { today, condition: "needs_clearing" })],
  });
  const seen = captured(el);

  expect(await rows(el)).toEqual([
    { id: "t7", text: "7 Needs moving", disabled: true },
    { id: "t8", text: "8 Needs clearing", disabled: true },
  ]);
  expect(el.shadowRoot!.querySelector("[data-target-reason]")).toBeNull();
  const [moving, clearing] = tiles(el);
  expect(part(moving!, "hint")).toBe(t("floor.needs_moving"));
  expect(part(clearing!, "hint")).toBe(t("floor.needs_clearing"));
  expect(el.shadowRoot!.textContent).not.toContain(codeMessage("table.needs_moving"));
  expect(el.shadowRoot!.textContent).not.toContain(codeMessage("table.needs_clearing"));
  el.shadowRoot!.querySelector<HTMLElement>('[data-target="t7"]')!.click();
  expect(seen).toEqual([]);
});

it("says so when there is no other table", async () => {
  const el = await mount({ targets: [] });
  expect(await rows(el)).toEqual([]);
  expect(el.shadowRoot!.querySelector('[role="status"]')?.textContent?.trim()).toBe(
    "No other tables",
  );
});

it("Cancel asks to close", async () => {
  const el = await mount();
  const seen = captured(el);
  el.shadowRoot!.querySelector<HTMLElement>("[data-join-with-cancel]")!.click();
  expect(seen).toEqual(["close"]);
});

it("closes on Escape", async () => {
  const el = await mount();
  const seen = captured(el);
  const closed = new Promise((resolve) =>
    dialogOf(el).addEventListener("wt-close", resolve, { once: true }),
  );
  await userEvent.keyboard("{Escape}");
  await closed;
  expect(seen).toEqual(["close"]);
});

it("asks nothing when its table is taken away", async () => {
  const el = await mount();
  const seen = captured(el);
  const closed = new Promise((resolve) =>
    dialogOf(el).addEventListener("wt-close", resolve, { once: true }),
  );
  el.table = null;
  await closed;
  expect(dialogOf(el).open).toBe(false);
  expect(seen).toEqual([]);
});

it("stays closed, and asks nothing, without a table", async () => {
  const el = await mount({ table: null });
  const seen = captured(el);
  expect(dialogOf(el).open).toBe(false);
  expect(await rows(el)).toEqual([]);
  expect(seen).toEqual([]);
});

it("never breaks a tile's name or hint inside a word on a phone, from a short-named table, in English and Spanish", async () => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  const phoneFont = await loadPhoneFont();
  await page.viewport(390, 844);
  const unnamed = { ...ana, name: null, displayName: "B2", tableIds: ["b2"] };
  const named = { ...ana, name: "Luis", displayName: "Luis", tableIds: ["b2"] };
  try {
    for (const locale of ["en", "es"] as const) {
      for (const party of [unnamed, named]) {
        setLocale(locale);
        const el = await mount({
          table: table("b1", { label: "B1" }),
          heading: fill(t("floor.join_with_title"), { table: "B1" }),
          targets: [table("b2", { label: "B2", party }), table("b3", { label: "B3" })],
        });
        el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
        const drawn = tiles(el);
        await Promise.all(drawn.map((tile) => tile.updateComplete));
        const seen = `${locale}, ${party.name ?? "unnamed"}`;
        expect(part(drawn[0]!, "hint"), seen).toBe(
          party.name === null
            ? t("floor.status_seated")
            : fill(t("table.held_by"), { party: party.name }),
        );
        for (const tile of drawn) {
          for (const name of ["label", "hint"]) {
            const text = tile.shadowRoot!.querySelector(`[part=${name}]`)!;
            const lines = drawnLines(text);
            const words = text.textContent!.trim().split(/\s+/);
            expect(
              words.filter((word) => !lines.some((line) => line.includes(word))),
              `${seen}: ${tile.dataset.target} ${name} drawn as ${JSON.stringify(lines)}`,
            ).toEqual([]);
          }
        }
        cleanupWidgets();
      }
    }
  } finally {
    document.fonts.delete(phoneFont);
    await page.viewport(before.width, before.height);
  }
});

it.each([390, 1024])(
  "puts its lone Cancelar at the window's left on the shared row, at %i px",
  async (width) => {
    onTestFinished(resetPage);
    onTestFinished(() => setLocale("en"));
    await usePhoneFont();
    setLocale("es");
    await pageAt(width, 844);
    const el = await mount();
    sizeActionsAsTheTill(el);
    const row = el.shadowRoot!.querySelector('wt-form-actions[slot="footer"]')!;
    expect(row).not.toBeNull();
    await vi.waitFor(() => expectLoneActionAtLeft(row, es["action.cancel"]), 5_000);
    expect(row.querySelector('[slot="cancel"]')).toBe(row.querySelector("wt-button"));
  },
);
