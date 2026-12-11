import { openPartyMenu } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LeaveController } from "@waitron/ui";
import type { TableParty } from "../api/floor-api.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import {
  leaveMenuSheet,
  mount,
  resized,
  showView,
} from "./till-table-order-screen.test-helpers.js";
import { cleanupWidgets, mountWidget, tokenColour } from "../widgets/test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import "./till-table-order-screen.js";
import { clearOrderTopOfDock } from "./table-view-scroll.js";

const previousLocale = currentLocale();
beforeEach(() => setLocale("en"));
afterEach(async () => {
  cleanupWidgets();
  setLocale(previousLocale);
  await page.viewport(414, 896);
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
  await openPartyMenu(el);
}

it("opens the table-wide note from its menu under Allergies", async () => {
  const { el } = await mount({ party, kitchenNote: "Together", draftStore: null });
  new LeaveController(el);
  expect(orderNote(el)?.querySelector(".note-label")?.textContent).toBe("Kitchen note");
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
  expect(menu.shadowRoot!.activeElement).toBe(
    menu.shadowRoot!.querySelector("button[part=trigger]"),
  );
});

it("draws the phone Kitchen note strip on the order surface", async () => {
  await page.viewport(390, 844);
  const { el } = await mount({ party, kitchenNote: "Together" });
  await showView(el, "order");
  expect(orderNote(el)?.checkVisibility()).toBe(true);
  expect(getComputedStyle(widget(el)).backgroundColor).toBe(
    tokenColour(el.shadowRoot!, "--wt-color-surface"),
  );
});

it("keeps the editor visible and preserves its draft when the till narrows", async () => {
  await page.viewport(1024, 768);
  const { el, host } = await mount({ party, kitchenNote: "Together" });
  host.style.width = "1024px";
  await resized(el);
  expect(el.orderPaneInset).toBeGreaterThan(0);
  await openMenu(el);
  const choice = page.elementLocator(menuNote(el)!);
  await expect.element(choice).toBeVisible();
  await userEvent.click(choice);
  await vi.waitFor(() => expect(widget(el).shadowRoot!.querySelector("wt-dialog")).not.toBeNull());
  const dialog = widget(el).shadowRoot!.querySelector("wt-dialog")!;
  const field = dialog.querySelector("wt-textarea")!;
  await field.updateComplete;
  const control = field.shadowRoot!.querySelector("textarea")!;
  await userEvent.fill(control, "Together at 14:30");

  host.style.width = "390px";
  await page.viewport(390, 844);
  await resized(el);
  expect(el.orderPaneInset).toBe(0);
  expect(control.getBoundingClientRect().height).toBeGreaterThan(0);
  expect(control.value).toBe("Together at 14:30");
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

it("scrolls Order past an empty note when the first dish would be under the dock", async () => {
  const { el } = await mount();
  const scroller = document.createElement("div");
  scroller.style.cssText = "height: 150px; overflow: auto";
  scroller.innerHTML = `
    <div style="height: 80px"></div>
    <section>
      <div data-draft-pane><div style="height: 100px">First dish</div></div>
    </section>
    <div data-order-dock style="position: sticky; bottom: 0; height: 40px">Dock</div>
    <div style="height: 100px"></div>`;
  const screen = scroller.querySelector("section")!;
  screen.querySelector("[data-draft-pane]")!.prepend(widget(el));
  document.body.append(scroller);
  try {
    clearOrderTopOfDock(screen, scroller);
    expect(scroller.scrollTop).toBe(80);
  } finally {
    scroller.remove();
  }
});

it("keeps focus on a saved note as the till narrows back to Order", async () => {
  await page.viewport(390, 844);
  const { el, host } = await mount();
  el.draftStore!.kitchenNote = "Together";
  await el.updateComplete;
  await leaveMenuSheet(el);
  await page.viewport(1024, 768);
  host.style.width = "1024px";
  await resized(el);
  const note = orderNote(el)!;
  note.focus();
  expect(widget(el).shadowRoot!.activeElement).toBe(note);
  await page.viewport(390, 844);
  host.style.width = "390px";
  await resized(el);
  expect(widget(el).shadowRoot!.activeElement).toBe(note);
});
