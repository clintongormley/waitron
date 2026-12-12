import { expect, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
import type { PartyBill, TableParty } from "../api/floor-api.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";
import { leaveMenuSheet } from "./till-table-order-screen.test-helpers.js";

export const switcherParty: TableParty = {
  kitchenNote: { scope: { partyId: "v1" }, note: null, revision: 0, ownerRevision: 4 },
  id: "v1",
  revision: 4,
  guestCount: 3,
  state: "open",
  name: null,
  displayName: "4",
  openingBillId: "wo-1",
  outstanding: "38.50",
  billCount: 1,
  tableIds: ["t4"],
  unsentDrafts: [],
  reminder: null,
};

/** A bill of {@link switcherParty} owing `outstanding`. */
export function partyBill(
  workingOrderId: string,
  billNumber: number | null,
  outstanding: string,
  over: Partial<PartyBill> = {},
): PartyBill {
  return {
    dining: "eat_in",
    diningChoice: "none",
    discounts: [],
    workingOrderId,
    revision: 0,
    invoiceType: "F2",
    recipient: null,
    partyId: "v1",
    label: null,
    billNumber,
    billName: null,
    status: "open",
    total: outstanding,
    outstanding,
    hasPayments: false,
    receiptAvailable: false,
    ...over,
  };
}

const tableMenu = (el: TillTableOrderScreen) => el.shadowRoot!.querySelector("[data-table-menu]")!;

const tableMenuIsOpen = (el: TillTableOrderScreen) =>
  tableMenu(el).shadowRoot!.querySelector("[popover]")?.matches(":popover-open") ?? false;

async function tapTableMenu(el: TillTableOrderScreen): Promise<void> {
  await leaveMenuSheet(el);
  await userEvent.click(tableMenu(el).shadowRoot!.querySelector<HTMLElement>("button")!);
  await el.updateComplete;
}

/** Opens the ⋮'s list, and fails unless it is open afterwards. */
export async function openTableMenu(el: TillTableOrderScreen): Promise<void> {
  expect(tableMenuIsOpen(el)).toBe(false);
  await tapTableMenu(el);
  expect(tableMenuIsOpen(el)).toBe(true);
  // Fake timers hold the frames the sheet waits for before it is placed.
  if (!vi.isFakeTimers()) await slidIn(actionSheetPart(tableMenu(el).shadowRoot!));
}

export async function chooseInvoiceFromTableMenu(el: TillTableOrderScreen): Promise<void> {
  await openTableMenu(el);
  await userEvent.click(
    el.shadowRoot!.querySelector<HTMLElement>("[data-table-menu] [data-choose-bill-invoice]")!,
  );
}

/** Closes the ⋮'s list, and fails unless it is closed afterwards. */
export async function closeTableMenu(el: TillTableOrderScreen): Promise<void> {
  expect(tableMenuIsOpen(el)).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect(tableMenuIsOpen(el)).toBe(false);
}

const partyMenu = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>("[data-party-menu]")!;

export async function openPartyMenu(el: TillTableOrderScreen): Promise<void> {
  await leaveMenuSheet(el);
  const menu = partyMenu(el);
  const opener = menu.querySelector<HTMLElement>("[data-open-table-menu]");
  if (opener !== null && !tableMenuIsOpen(el)) await openTableMenu(el);
  await menu.updateComplete;
  await menu.shadowRoot!.querySelector("wt-step-sheet")?.updateComplete;
  await userEvent.click(opener ?? menu.shadowRoot!.querySelector("button")!);
  await expect
    .poll(() => menu.shadowRoot!.querySelector("[popover]")!.matches(":popover-open"))
    .toBe(true);
  if (!vi.isFakeTimers()) await slidIn(actionSheetPart(menu.shadowRoot!));
}

export async function closePartyMenu(el: TillTableOrderScreen): Promise<void> {
  const popup = partyMenu(el).shadowRoot!.querySelector("[popover]")!;
  expect(popup.matches(":popover-open")).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect(popup.matches(":popover-open")).toBe(false);
  if (el.shadowRoot!.querySelector("[data-table-menu]") && tableMenuIsOpen(el))
    await closeTableMenu(el);
}

export function billChoiceText(row: Element, part: "label" | "value"): string {
  const menuRow = row.querySelector("wt-menu-row")!;
  return menuRow.shadowRoot!.querySelector(`.${part}`)?.textContent?.trim() ?? "";
}

const billSwitcher = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector("[data-bill-switcher]")!;

const billSwitcherIsOpen = (el: TillTableOrderScreen) =>
  billSwitcher(el).shadowRoot!.querySelector("[popover]")?.matches(":popover-open") ?? false;

/** Opens the bill switcher's list, and fails unless it is open afterwards. */
export async function openBillSwitcher(el: TillTableOrderScreen): Promise<void> {
  expect(billSwitcherIsOpen(el)).toBe(false);
  await leaveMenuSheet(el);
  await userEvent.click(billSwitcher(el).shadowRoot!.querySelector<HTMLElement>("button")!);
  await el.updateComplete;
  expect(billSwitcherIsOpen(el)).toBe(true);
}

/**
 * Opens the bill switcher, failing unless its list opens, and taps the bill's row. Fails if that
 * bill is the one already on screen, whose row ignores a tap.
 */
export async function switchToBill(
  el: TillTableOrderScreen,
  workingOrderId: string,
): Promise<void> {
  await openBillSwitcher(el);
  const row = billSwitcher(el).querySelector<HTMLElement>(
    `[data-switch-bill="${workingOrderId}"]`,
  )!;
  expect(row.getAttribute("aria-checked")).toBe("false");
  await userEvent.click(row);
  await el.updateComplete;
}

/** The text in both action lists and the bill switcher. */
export const tableMenuAndSwitcherText = (el: TillTableOrderScreen): string =>
  [...el.shadowRoot!.querySelectorAll("[data-party-menu], [data-table-menu], [data-bill-switcher]")]
    .flatMap((node) => [
      node.textContent ?? "",
      ...[...node.querySelectorAll("wt-menu-row")].map((row) => row.shadowRoot?.textContent ?? ""),
    ])
    .join("\n");
