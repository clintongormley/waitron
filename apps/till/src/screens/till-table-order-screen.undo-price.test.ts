import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { daily } from "../../test/set-menu-widgets.js";
import { page } from "vitest/browser";
import type { PendingDiscountView } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { DraftPreview } from "../api/drafts-api.js";
import { DraftStore, DraftSync } from "../state/draft-sync.js";
import type { TillBasket } from "../widgets/basket.js";
import {
  cleanupWidgets,
  draftServer,
  partyBillOf,
  pressTick,
  resizeTestWindow,
} from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { UNDO_SHOWN_MS } from "./draft-undo.js";
import { switcherParty } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { beer, flan, mount, resized } from "./till-table-order-screen.test-helpers.js";
import type { SubmitDraftDetail, TillTableOrderScreen } from "./till-table-order-screen.js";
import { fakeTimersFromNow, usePressClock } from "../widgets/early-press.test-helpers.js";

usePressClock();

beforeEach(async () => {
  setLocale("en");
  await page.viewport(1280, 1800);
});
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
});

const tenPercent: PendingDiscountView = {
  id: "d-10",
  lines: [],
  target: { kind: "bill" },
  action: "discount_percent",
  percentBp: 1000,
  amount: null,
  takes: "0.90",
  holds: "yes",
  origin: "given",
  reasonName: "Regular",
};

const quote = (total: string): DraftPreview => ({
  billId: "wo-4",
  billRevision: 4,
  draftId: "draft-1",
  draftRevision: 2,
  exact: true,
  total,
  discounts: [],
  menus: [],
  copies: [],
  lines: [],
});

/** The order screen with `store`'s draft saved at revision 2: the box prices the saved draft at
 * €8.10 and any lines the till sends at €5.40. */
async function open(store: DraftStore, discounts: PendingDiscountView[], withMenu = false) {
  const getDraftPreview = vi.fn(async () => quote("8.10"));
  const previewDraftLines = vi.fn(async () => quote("5.40"));
  const { el } = await mount({
    draftStore: store,
    setMenuCopies: withMenu ? [{ copy: daily, versionId: "lunch" }] : [],
    revision: 4,
    party: { ...switcherParty, openingBillId: "wo-4" },
    bills: [
      partyBillOf("v1", "wo-4", 1, { revision: 4, total: "2.70", outstanding: "2.70", discounts }),
    ],
    api: { getDraftPreview, previewDraftLines } as unknown as TillApi,
    billEdit: { billId: "wo-4", editorVersion: 0, draftId: "draft-1", draftRevision: 2 },
    routingRevision: 2,
  });
  await resizeTestWindow(1280);
  el.style.width = "1280px";
  await resized(el);
  await settled(el);
  return { el, getDraftPreview, previewDraftLines };
}

async function settled(el: TillTableOrderScreen) {
  await el.updateComplete;
  for (const basket of el.shadowRoot!.querySelectorAll<TillBasket>("till-basket"))
    await basket.updateComplete;
}

const bar = (el: TillTableOrderScreen) => el.shadowRoot!.querySelector("[data-undo-bar]");
const payAmount = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector("[data-pay-sheet] .foot-amount")?.textContent?.trim();

/** Removes line `index`; the till app then routes no revision, as the removal is unsaved. */
async function removeLine(el: TillTableOrderScreen, index: number, beforeRemove = () => {}) {
  await pressTick(el.shadowRoot!.querySelector<HTMLElement>(`[data-draft-select="${index}"]`)!);
  await settled(el);
  beforeRemove();
  el.shadowRoot!.querySelector<HTMLElement>("[data-draft-remove]")!.click();
  el.routingRevision = null;
  await settled(el);
}

function heldStore() {
  const store = new DraftStore();
  store.loadFrom("draft", [
    { product: beer, quantity: "2", draftLineId: "beer-line", place: { kind: "fire" } },
    { product: flan, quantity: "1", draftLineId: "flan-line", place: { kind: "fire" } },
  ]);
  store.holdSaves = () => ({ release: () => {}, pending: true });
  return store;
}

it("prices saved dishes alphabetically within a course", async () => {
  const store = heldStore();
  store.loadFrom("draft", [...store.lines].reverse());
  const { previewDraftLines } = await open(store, [tenPercent]);
  expect(previewDraftLines).toHaveBeenCalledWith(
    "v1",
    "wo-4",
    [expect.objectContaining({ id: "beer-line" }), expect.objectContaining({ id: "flan-line" })],
    expect.anything(),
  );
});

it("prices a later course switched to Fire in the order Send submits", async () => {
  const store = heldStore();
  store.setLinePlaces([0], { kind: "new", slot: 1 });
  store.setLinePlaces([1], { kind: "new", slot: 2 });
  const { el, previewDraftLines } = await open(store, [], true);
  store.setLinePlaces([1], { kind: "new", slot: 2, releaseOverride: "fire" });
  el.requestUpdate();
  await settled(el);
  const sent: string[] = [];
  el.addEventListener("submit-draft", (event) => {
    const { sent: dishes } = (event as CustomEvent<SubmitDraftDetail>).detail;
    sent.push(...dishes.map((line) => line.draftLineId!));
  });
  await pressTick(el.shadowRoot!.querySelector<HTMLElement>('[data-draft-action="send-all"]')!);
  expect(sent).toEqual(["flan-line", "beer-line"]);
  expect(previewDraftLines).toHaveBeenLastCalledWith(
    "v1",
    "wo-4",
    sent.map((id) => expect.objectContaining({ id })),
    expect.anything(),
  );
});

it("prices the remaining dishes in Send order while Undo shows", async () => {
  const store = heldStore();
  store.setLinePlaces([0], { kind: "new", slot: 1 });
  store.appendLines([{ ...store.lines[1]!, draftLineId: "other-flan" }]);
  const { el, previewDraftLines } = await open(store, [tenPercent]);
  await removeLine(el, 2);
  expect(bar(el)).not.toBeNull();
  expect(previewDraftLines).toHaveBeenLastCalledWith(
    "v1",
    "wo-4",
    [expect.objectContaining({ id: "flan-line" }), expect.objectContaining({ id: "beer-line" })],
    expect.anything(),
  );
});

it("on a discount venue, Pay reads the box's price of the held lines while the Undo bar shows", async () => {
  const { el, previewDraftLines } = await open(heldStore(), [tenPercent]);
  await vi.waitFor(() => expect(payAmount(el)).toBe("€8.10"));
  const shownAt = performance.now();

  await removeLine(el, 1);

  await vi.waitFor(() => expect(payAmount(el)).toBe("€5.40"));
  expect(performance.now() - shownAt).toBeLessThan(UNDO_SHOWN_MS);
  expect(bar(el)).not.toBeNull();
  expect(previewDraftLines).toHaveBeenCalledExactlyOnceWith(
    "v1",
    "wo-4",
    [expect.objectContaining({ id: "beer-line", menuItemId: "offer-beer", quantity: "2" })],
    expect.anything(),
  );
});

it("a venue with no set menus or discounts asks the box for no price under the bar", async () => {
  const { el, getDraftPreview, previewDraftLines } = await open(heldStore(), []);
  await removeLine(el, 1);
  expect(bar(el)).not.toBeNull();
  expect(getDraftPreview).not.toHaveBeenCalled();
  expect(previewDraftLines).not.toHaveBeenCalled();
});

it("a tap raising a saved dish, then a removal within 0.4 s, is priced at the raised quantity and saves nothing", async () => {
  const server = draftServer();
  const sync = new DraftSync({
    api: server,
    partyId: "v1",
    billId: "wo-4",
    personId: "p1",
    rebuild: (saved) =>
      saved.map((line) => ({
        product: line.menuItemId === "offer-flan" ? flan : beer,
        quantity: line.quantity.replace(/\.0+$/, ""),
      })),
    onRefused: () => {},
    requestLimitMs: 5_000,
  });
  await sync.load();
  sync.store.addProduct(beer, "2");
  sync.store.addProduct(flan, "1");
  await vi.waitFor(() => expect(sync.lineIds([0, 1])).not.toBeNull());
  server.saveDraft.mockClear();
  const { el, previewDraftLines } = await open(sync.store, [tenPercent]);
  const [beerId] = sync.lineIds([0])!;

  await removeLine(el, 1, () => {
    fakeTimersFromNow();
    sync.store.addMerging(beer, "1");
  });
  await vi.advanceTimersByTimeAsync(400);
  vi.useRealTimers();

  await vi.waitFor(() => expect(payAmount(el)).toBe("€5.40"));
  expect(bar(el)).not.toBeNull();
  expect(server.saveDraft).not.toHaveBeenCalled();
  expect(previewDraftLines).toHaveBeenCalledExactlyOnceWith(
    "v1",
    "wo-4",
    [expect.objectContaining({ id: beerId, quantity: "3" })],
    expect.anything(),
  );
});
