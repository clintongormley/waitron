import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { PartyAllergyRead } from "@waitron/module";
import type { TableParty } from "../api/floor-api.js";
import { DraftStore, DraftSync } from "../state/draft-sync.js";
import type { OrderLine } from "../state/working-order.js";
import type { TillBasket } from "../widgets/basket.js";
import {
  cleanupWidgets,
  draftServer,
  pressTick,
  resizeTestWindow,
} from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { UNDO_LIMIT_MS, UNDO_SHOWN_MS } from "./draft-undo.js";
import {
  beer,
  burger,
  flan,
  lastAddedStep,
  mount,
  resized,
  showView,
} from "./till-table-order-screen.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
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

const lines = (): OrderLine[] => [
  { product: beer, quantity: "2", place: { kind: "fire" } },
  {
    product: burger,
    quantity: "1",
    draftLineId: "burger-line",
    courseId: "course-main",
    note: "No salt",
    options: [{ listId: "list-cooked", labelId: "label-medium" }],
    place: { kind: "new", slot: 1 },
  },
];

async function settled(el: TillTableOrderScreen) {
  await el.updateComplete;
  for (const basket of el.shadowRoot!.querySelectorAll<TillBasket>("till-basket"))
    await basket.updateComplete;
}

async function open(
  draftStore: DraftStore,
  over: Partial<TillTableOrderScreen> = {},
  width = 1280,
) {
  const { el } = await mount({ draftStore, ...over });
  await resizeTestWindow(width);
  el.style.width = `${width}px`;
  await resized(el);
  await settled(el);
  return el;
}

const bar = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-undo-bar]");
const undoButton = (el: TillTableOrderScreen) =>
  bar(el)!.querySelector<HTMLButtonElement>("[data-undo]")!;

async function removeTicked(el: TillTableOrderScreen, index: number, beforeRemove = () => {}) {
  await pressTick(el.shadowRoot!.querySelector<HTMLElement>(`[data-draft-select="${index}"]`)!);
  await settled(el);
  beforeRemove();
  el.shadowRoot!.querySelector<HTMLElement>("[data-draft-remove]")!.click();
  await settled(el);
}

it("Remove shows the bar first in the dock, and Undo puts back the same dish with its options, note, course and place", async () => {
  const draft = new DraftStore();
  draft.loadFrom("draft", lines());
  const before = draft.lines;
  const el = await open(draft);
  await removeTicked(el, 1);
  expect(draft.lines.map((line) => line.product.id)).toEqual(["beer"]);
  expect(bar(el)!.getAttribute("message")).toBe("Burger removed");
  expect(undoButton(el).textContent).toBe("Undo");
  const dock = el.shadowRoot!.querySelector("[data-order-dock]")!;
  expect(bar(el)!.parentElement).toBe(dock);
  expect([...dock.children].find((child) => child.getBoundingClientRect().height > 0)).toBe(
    bar(el),
  );
  const barBox = bar(el)!.getBoundingClientRect();
  const dockBox = dock.getBoundingClientRect();
  expect(barBox.left - dockBox.left - dock.clientLeft).toBe(12);
  expect(bar(el)!.nextElementSibling!.getBoundingClientRect().top - barBox.bottom).toBe(10);
  await userEvent.click(undoButton(el));
  await settled(el);
  expect(draft.lines.every((line, at) => line === before[at])).toBe(true);
  expect(draft.lines[1]).toMatchObject({
    draftLineId: "burger-line",
    courseId: "course-main",
    note: "No salt",
    options: [{ listId: "list-cooked", labelId: "label-medium" }],
    place: { kind: "new", slot: 1 },
  });
  expect(bar(el)).toBeNull();
});

it("keeps the served announcement in place and shows only Undo when the order has no foot actions", async () => {
  const { el } = await mount({ draftStore: null, canSettle: false });
  const served = document.createElement("wt-toast");
  served.slot = "served-undo";
  served.variant = "bar";
  served.duration = 0;
  const undo = document.createElement("button");
  undo.slot = "action";
  undo.textContent = "Undo";
  served.append(undo);
  el.append(served);
  await served.updateComplete;

  const announcement = served.shadowRoot!.querySelector('[role="status"]')!;
  const slot = served.assignedSlot;
  expect.soft(slot).not.toBeNull();
  expect(announcement.textContent).toBe("");
  expect(el.shadowRoot!.querySelector("[data-order-dock]")).toBeNull();

  el.servedUndoPending = true;
  served.message = "Flan · Served";
  served.open = true;
  await el.updateComplete;
  await served.updateComplete;

  const dock = el.shadowRoot!.querySelector("[data-order-dock]")!;
  expect.soft(dock.querySelector("wt-foot-button-bar")).toBeNull();
  expect(served.assignedSlot).toBe(slot);
  expect(announcement.textContent?.trim()).toBe("Flan · Served");
  await expect.element(undo).toBeVisible();
});

it("Remove in the dish sheet offers Undo, in Spanish too", async () => {
  setLocale("es");
  const draft = new DraftStore();
  draft.loadFrom("draft", [
    { product: beer, quantity: "2", place: { kind: "fire" } },
    { product: flan, quantity: "1", place: { kind: "fire" } },
  ]);
  const el = await open(draft);
  const basket = [...el.shadowRoot!.querySelectorAll<TillBasket>("till-basket")].find((one) =>
    one.lineIndexes?.includes(1),
  )!;
  await userEvent.click(basket.shadowRoot!.querySelector<HTMLElement>('[data-draft-row="1"]')!);
  await settled(el);
  const remove = el.shadowRoot!.querySelector<HTMLElement>(
    '[data-draft-open="1"] [data-draft-open-remove]',
  )!;
  expect(remove.getAttribute("aria-label")).toBe("Quitar Flan");
  await userEvent.click(remove);
  await settled(el);
  expect(bar(el)!.getAttribute("message")).toBe("Quitado: Flan");
  expect(undoButton(el).textContent).toBe("Deshacer");
});

it("a dish ticked for a guest's allergy keeps its mark after Undo", async () => {
  const party = {
    id: "party",
    revision: 7,
    guestCount: 1,
    state: "open",
    name: null,
    displayName: "4",
    openingBillId: "wo-4",
    outstanding: "0.00",
    billCount: 1,
    tableIds: ["table"],
    unsentDrafts: [],
    reminder: null,
    kitchenNote: null,
  } as unknown as TableParty;
  const allergyView: PartyAllergyRead = {
    partyId: "party",
    snapshot: {
      answer: "allergies",
      revision: 7,
      changedAt: null,
      changedBy: null,
      guests: [
        { id: "guest", position: 0, who: "Blue shirt", allergens: { milk: {} }, note: null },
      ],
      ticks: [{ guestId: "guest", draftLineId: "burger-line", workingLineId: null }],
    },
    dishes: [],
  };
  const draft = new DraftStore();
  const [beerLine, marked] = lines();
  const original = [
    beerLine!,
    { ...marked!, noMerge: true as const },
    { ...marked!, draftLineId: "burger-other", noMerge: true as const },
  ];
  draft.loadFrom("draft", original);
  const el = await open(draft, {
    party,
    allergyView,
    billEdit: { billId: "wo-4", editorVersion: 1, draftId: "draft", draftRevision: 1 },
  });
  const tag = () => el.shadowRoot!.querySelector('[slot="mark-1"] [data-allergy-tag]');
  expect(tag()?.textContent).toBe("Blue shirt");
  const release = vi.fn();
  draft.holdSaves = () => ({ release, pending: false });
  await removeTicked(el, 1);
  expect(release).not.toHaveBeenCalled();
  expect(tag()).toBeNull();
  await userEvent.click(undoButton(el));
  await settled(el);
  expect(tag()?.textContent).toBe("Blue shirt");
  expect(draft.lines).toEqual(original);
  expect(draft.lines.map(({ draftLineId, place }) => [draftLineId, place])).toEqual([
    [undefined, { kind: "fire" }],
    ["burger-line", { kind: "new", slot: 1 }],
    ["burger-other", { kind: "new", slot: 1 }],
  ]);
});

async function synced(width?: number) {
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
  await vi.waitFor(() => expect(server.saveDraft).toHaveBeenCalled());
  await vi.waitFor(() => expect(sync.saving).toBe(false));
  server.saveDraft.mockClear();
  const el = await open(sync.store, {}, width);
  return { server, sync, el };
}

const savedIds = (server: ReturnType<typeof draftServer>) =>
  server.saveDraft.mock.calls.at(-1)![1].lines.map((line) => line.menuItemId);

it("no draft save goes out while the bar shows; it closes at 5 seconds and the removal saves", async () => {
  const { server, el } = await synced();
  await removeTicked(el, 1, () => fakeTimersFromNow());
  await vi.advanceTimersByTimeAsync(UNDO_SHOWN_MS - 1);
  expect(bar(el)).not.toBeNull();
  expect(server.saveDraft).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await settled(el);
  expect(bar(el)).toBeNull();
  await vi.advanceTimersByTimeAsync(400);
  vi.useRealTimers();
  await vi.waitFor(() => expect(server.saveDraft).toHaveBeenCalledOnce());
  expect(savedIds(server)).toEqual(["offer-beer"]);
});

it("with focus on Undo it still works at 7 seconds", async () => {
  const { server, sync, el } = await synced();
  await removeTicked(el, 1, () => fakeTimersFromNow());
  undoButton(el).focus();
  await vi.advanceTimersByTimeAsync(7_000);
  expect(server.saveDraft).not.toHaveBeenCalled();
  undoButton(el).click();
  await settled(el);
  expect(sync.store.lines.map((line) => line.product.id)).toEqual(["beer", "flan"]);
  expect(bar(el)).toBeNull();
});

it("with focus on Undo the bar ends at 30 seconds and the removal saves", async () => {
  const { server, el } = await synced();
  await removeTicked(el, 1, () => fakeTimersFromNow());
  undoButton(el).focus();
  await vi.advanceTimersByTimeAsync(UNDO_LIMIT_MS - 1);
  expect(bar(el)).not.toBeNull();
  await vi.advanceTimersByTimeAsync(1);
  await settled(el);
  expect(bar(el)).toBeNull();
  await vi.advanceTimersByTimeAsync(400);
  vi.useRealTimers();
  await vi.waitFor(() => expect(server.saveDraft).toHaveBeenCalledOnce());
  expect(savedIds(server)).toEqual(["offer-beer"]);
});

it("another edit ends the bar at once", async () => {
  const draft = new DraftStore();
  draft.loadFrom("draft", lines());
  const el = await open(draft);
  await removeTicked(el, 1);
  expect(bar(el)).not.toBeNull();
  draft.addProduct(flan, "1");
  await settled(el);
  expect(bar(el)).toBeNull();
  expect(draft.lines.map((line) => line.product.id)).toEqual(["beer", "flan"]);
});

it("moving to another bill's draft ends the bar and releases the save it held", async () => {
  const draft = new DraftStore();
  draft.loadFrom("draft", lines());
  const release = vi.fn();
  draft.holdSaves = () => ({ release, pending: false });
  const el = await open(draft);
  await removeTicked(el, 1);
  el.draftStore = new DraftStore();
  await settled(el);
  expect(bar(el)).toBeNull();
  expect(release).toHaveBeenCalledOnce();
});

it("a flush, as Send or a bill switch runs, ends the bar and saves the removal", async () => {
  const { server, sync, el } = await synced();
  await removeTicked(el, 1);
  expect(await sync.flush()).toBe("saved");
  await settled(el);
  expect(bar(el)).toBeNull();
  expect(savedIds(server)).toEqual(["offer-beer"]);
});

it("on a phone, the Menu bin offers Undo in the menu and restores the dish there", async () => {
  await page.viewport(390, 844);
  const draft = new DraftStore();
  draft.loadFrom("draft", [{ product: beer, quantity: "2" }]);
  const el = await open(draft, {}, 390);
  await showView(el, "menu");
  draft.addProduct(burger, "1");
  await settled(el);
  const sheet = el.shadowRoot!.querySelector("[data-menu-sheet]")!;
  await userEvent.click(await lastAddedStep(sheet, -1));
  expect(draft.lines.map(({ product }) => product.id)).toEqual(["beer"]);
  const offer = sheet.querySelector("[data-undo-bar]");
  expect(offer?.getAttribute("message")).toBe("Burger removed");
  const foot = sheet.querySelector("wt-foot-button-bar")!;
  expect(foot.getBoundingClientRect().top - offer!.getBoundingClientRect().bottom).toBe(10);
  await userEvent.click(offer!.querySelector<HTMLButtonElement>("[data-undo]")!);
  expect(draft.lines.map(({ product, quantity }) => [product.id, quantity])).toEqual([
    ["beer", "2"],
    ["burger", "1"],
  ]);
  expect(sheet.querySelector("[data-undo-bar]")).toBeNull();
});

it("disables the phone Menu's quantity and Remove controls when draft edits are blocked", async () => {
  await page.viewport(390, 844);
  const draft = new DraftStore();
  draft.loadFrom("draft", []);
  const el = await open(draft, {}, 390);
  await showView(el, "menu");
  draft.addProduct(burger, "1");
  await settled(el);
  el.draftActionsAllowed = false;
  await settled(el);
  const sheet = el.shadowRoot!.querySelector("[data-menu-sheet]")!;
  expect((await lastAddedStep(sheet, -1)).disabled).toBe(true);
  expect((await lastAddedStep(sheet, 1)).disabled).toBe(true);
});

it("switching from phone Menu to Order ends its Undo offer and saves the removal", async () => {
  await page.viewport(390, 844);
  const { server, sync, el } = await synced(390);
  await showView(el, "menu");
  const sheet = el.shadowRoot!.querySelector("[data-menu-sheet]")!;
  expect(sync.store.lastAdded?.product.id).toBe("flan");
  await userEvent.click(await lastAddedStep(sheet, -1));
  expect(sheet.querySelector("[data-undo-bar]")).not.toBeNull();
  await showView(el, "order");
  await vi.waitFor(() => expect(server.saveDraft).toHaveBeenCalledOnce());
  expect(savedIds(server)).toEqual(["offer-beer"]);
  expect(bar(el)).toBeNull();
});

it("on a phone, Menu hides the dock, so it ends the bar and the removal saves", async () => {
  await page.viewport(390, 844);
  const { server, el } = await synced(390);
  await showView(el, "order");
  await removeTicked(el, 1);
  expect(bar(el)).not.toBeNull();
  await showView(el, "menu");
  await settled(el);
  expect(bar(el)).toBeNull();
  await vi.waitFor(() => expect(server.saveDraft).toHaveBeenCalledOnce());
  expect(savedIds(server)).toEqual(["offer-beer"]);
});

it("withdrawing draft-edit access ends the bar, and an Undo pressed before it redraws does nothing", async () => {
  const draft = new DraftStore();
  draft.loadFrom("draft", lines());
  const release = vi.fn();
  draft.holdSaves = () => ({ release, pending: false });
  const el = await open(draft, { draftActionsAllowed: true });
  await removeTicked(el, 1);
  const button = undoButton(el);
  el.draftActionsAllowed = false;
  button.click();
  await settled(el);
  expect(bar(el)).toBeNull();
  expect(draft.lines.map((line) => line.product.id)).toEqual(["beer"]);
  expect(release).toHaveBeenCalledOnce();
});
