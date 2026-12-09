import type { LitElement } from "lit";
import { expect, vi } from "vitest";
import type { TillApp } from "../src/till-app.js";
import type { TillFindBillDialog } from "../src/widgets/find-bill-dialog.js";
import type { TillPresentedPayDialog } from "../src/widgets/presented-pay-dialog.js";
import { t } from "../src/i18n/t.js";

/** Takes cash in the open Pay window: `tendered` is what the guest hands over. */
export async function takeCash(el: TillApp, { tendered }: { tendered: string }): Promise<void> {
  const { takeBillPaymentFromDialog, type } = await import("./bill-pay-app.js");
  await type(el, "tendered", tendered);
  await takeBillPaymentFromDialog(el);
}

/** Drivers for the shared Cash screen, inside whichever dialog `host` is. */
const root = (host: LitElement) => host.shadowRoot!;

export const cashScreen = (host: LitElement) => root(host).querySelector("[data-cash-pay]");

export const cashFoot = (host: LitElement) =>
  root(host).querySelector<HTMLElement & { disabled: boolean; loading: boolean }>(
    "[data-cash-pay] [data-pay-continue]",
  )!;

export const cashField = (host: LitElement) =>
  root(host).querySelector<HTMLElement & { value: string; error: string }>(
    "[data-cash-pay] [name=tendered]",
  );

export const cashTiles = (host: LitElement) => [
  ...root(host).querySelectorAll<HTMLElement & { label: string; selected: boolean }>(
    "[data-cash-tile]",
  ),
];

async function settle(host: LitElement): Promise<void> {
  await host.updateComplete;
  await root(host).querySelector<HTMLElement & { updateComplete: Promise<unknown> }>("wt-dialog")
    ?.updateComplete;
}

/** Clicks the one tile whose label contains `label`. */
export async function chooseCash(host: LitElement, label: string): Promise<void> {
  const matching = cashTiles(host).filter((tile) => tile.label.includes(label));
  if (matching.length !== 1)
    throw new Error(`${matching.length} cash tiles have a label containing "${label}"`);
  matching[0]!.click();
  await settle(host);
}

export async function pressCashKeys(host: LitElement, keys: string[]): Promise<void> {
  const pad = root(host).querySelector("till-numeric-pad")!;
  for (const key of keys) {
    pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
    await settle(host);
  }
}

/** Sets the cash field's input to `value` and fires its `input` event. */
export async function typeCash(host: LitElement, value: string): Promise<void> {
  const input = cashField(host)!.shadowRoot!.querySelector("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await settle(host);
}

export async function pressCashFoot(host: LitElement): Promise<void> {
  cashFoot(host).click();
  await settle(host);
}

/** The element with focus, found through every open shadow root. */
export function deepActive(): Element | null {
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  return focused;
}

/** The native button inside the Cash screen's top bar Back. */
export const cashBackButton = (host: LitElement) =>
  root(host)
    .querySelector("[data-cash-pay] wt-top-bar")
    ?.shadowRoot!.querySelector("wt-button")
    ?.shadowRoot!.querySelector("button") ?? null;

/** The Cash screen keypad's key grid, the element that holds the keypad's focus. */
export const cashKeypad = (host: LitElement) =>
  root(host).querySelector("[data-cash-pay] till-numeric-pad")?.shadowRoot!.querySelector(".pad") ??
  null;

/** Fires the Cash screen's top bar `wt-back`. */
export async function backFromCash(host: LitElement): Promise<void> {
  root(host)
    .querySelector("[data-cash-pay] wt-top-bar")!
    .dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));
  await settle(host);
}

/** Presses Find a bill's Pay: returns the Pay it opens. */
export async function openFoundPay(form: TillFindBillDialog): Promise<TillPresentedPayDialog> {
  root(form).querySelector<HTMLElement>("[data-pay]")!.click();
  const app = form.getRootNode() as ShadowRoot;
  await vi.waitFor(() => expect(app.querySelector("till-presented-pay-dialog")).not.toBeNull());
  const pay = app.querySelector("till-presented-pay-dialog")!;
  await settle(pay);
  return pay;
}

/** Presses Find a bill's Pay, then Cash on the Pay it opens: returns that Pay, on its Cash screen. */
export async function openFoundCash(form: TillFindBillDialog): Promise<TillPresentedPayDialog> {
  const pay = await openFoundPay(form);
  root(pay).querySelector<HTMLElement>("[data-quiet-pay-cash]")!.click();
  await settle(pay);
  return pay;
}

/** Find a bill's Pay, Cash, Exact and the foot: the whole amount owed, in cash. */
export async function collectFindBillCashExact(form: TillFindBillDialog): Promise<void> {
  const pay = await openFoundCash(form);
  await chooseCash(pay, t("bill_pay.cash_exact"));
  await pressCashFoot(pay);
}
