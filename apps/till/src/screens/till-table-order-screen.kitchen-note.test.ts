import { WorkingOrderStore } from "../state/working-order.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LeaveController } from "@waitron/ui";
import type { TableParty } from "../api/floor-api.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { mount, showView } from "./till-table-order-screen.test-helpers.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import "./till-table-order-screen.js";

const previousLocale = currentLocale();
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale(previousLocale);
});

const party: TableParty = {
  id: "party-a",
  revision: 7,
  guestCount: 3,
  state: "open",
  name: null,
  displayName: "Table 4",
  openingBillId: "bill-a",
  outstanding: "0.00",
  billCount: 2,
  tableIds: ["table-four"],
  unsentDrafts: [],
  reminder: null,
  kitchenNote: { scope: { partyId: "party-a" }, note: "Together", revision: 0, ownerRevision: 7 },
};

const widget = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector("till-order-kitchen-note")!;
const orderNote = (el: TillTableOrderScreen) =>
  widget(el).shadowRoot!.querySelector<HTMLElement>("[data-edit]");
const menuNote = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<HTMLElement>('[data-party-menu] [data-action="kitchen-note"]');

async function openMenu(el: TillTableOrderScreen) {
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-party-menu]")!);
}

it("opens the table-wide note from its menu under Allergies", async () => {
  const { el } = await mount({ party, kitchenNote: "Together", draftStore: null });
  new LeaveController(el);
  await openMenu(el);
  const choice = menuNote(el);
  expect(choice).not.toBeNull();
  expect(choice!.previousElementSibling?.getAttribute("data-action")).toBe("allergy");
  expect(choice!.textContent).toContain("Together");
  await userEvent.click(choice!);
  const dialog = widget(el).shadowRoot!.querySelector("wt-dialog");
  expect(dialog?.hasAttribute("full-screen")).toBe(true);
  const top = dialog!.querySelector("wt-top-bar")!;
  expect(top.heading).toBe("Note for the kitchen");
  expect(top.subtitle).toBe("Table 4 · all bills");
  const field = dialog!.querySelector("wt-textarea")!;
  expect(field.value).toBe("Together");
  expect(dialog!.querySelector("[data-note-label]")?.textContent).toBe("Note for the kitchen");
  const help = dialog!.querySelector("[data-note-guidance]");
  expect(help?.checkVisibility()).toBe(true);
  expect(help?.textContent).toContain("Allergies go in Allergies");
  await userEvent.click(top.shadowRoot!.querySelector("wt-button")!);
  await vi.waitFor(() => expect(widget(el).shadowRoot!.querySelector("wt-dialog")).toBeNull());
  const menu = el.shadowRoot!.querySelector("[data-party-menu]")!;
  expect(menu.shadowRoot!.activeElement).toBe(menu.shadowRoot!.querySelector("button"));
});

it("offers an unseated draft a note through its menu, then draws and clears the saved row", async () => {
  const { el } = await mount();
  await showView(el, "order");
  expect(orderNote(el)).toBeNull();
  await openMenu(el);
  expect(el.shadowRoot!.querySelector('[data-party-menu] [data-action="allergy"]')).toBeNull();
  expect(menuNote(el)).not.toBeNull();
  await userEvent.click(menuNote(el)!);

  const root = widget(el).shadowRoot!;
  const input = root.querySelector("wt-textarea")!;
  const save = () => root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-save]")!;
  expect(save().disabled).toBe(true);
  await userEvent.fill(
    page.elementLocator(input.shadowRoot!.querySelector("textarea")!),
    "Together",
  );
  await userEvent.click(save());
  await vi.waitFor(() => expect(orderNote(el)?.textContent).toContain("Together"));
  expect(widget(el).closest("[data-draft-pane]")).not.toBeNull();

  await userEvent.click(orderNote(el)!);
  await userEvent.click(root.querySelector<HTMLElement>("[data-clear]")!);
  expect(el.draftStore?.kitchenNote).toBe("Together");
  await userEvent.click(save());
  await vi.waitFor(() => expect(orderNote(el)).toBeNull());
  expect(el.draftStore?.kitchenNote).toBeNull();
});

it("shows one note for the table rather than one per draft basket", async () => {
  const draftStore = new WorkingOrderStore();
  draftStore.addProduct(
    {
      id: "dish",
      name: "Dish",
      customerName: { es: "Plato" },
      pricingUnit: "each",
      unitPrice: "1.00",
      category: null,
      allergens: null,
    },
    "1",
  );
  const { el } = await mountWidget<TillTableOrderScreen>("till-table-order-screen", {
    orderId: "bill-a",
    draftStore,
  });
  const baskets = [...el.shadowRoot!.querySelectorAll("till-basket")];
  expect(baskets.length).toBeGreaterThan(0);
  for (const basket of baskets) {
    await basket.updateComplete;
    expect(basket.shadowRoot!.querySelector("till-order-kitchen-note")).toBeNull();
  }
});
