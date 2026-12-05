import type { TillFindBillDialog } from "../src/widgets/find-bill-dialog.js";

/** Drives Find a bill's Cash screen, as a person does it. */
const root = (form: TillFindBillDialog) => form.shadowRoot!;

export const findBillCash = (form: TillFindBillDialog) =>
  root(form).querySelector("[data-cash-pay]");

export const findBillCashFoot = (form: TillFindBillDialog) =>
  root(form).querySelector<HTMLElement & { disabled: boolean; loading: boolean }>(
    "[data-cash-pay] [data-pay-continue]",
  )!;

export const findBillCashField = (form: TillFindBillDialog) =>
  root(form).querySelector<HTMLElement & { value: string; error: string }>(
    "[data-cash-pay] [name=tendered]",
  );

export const findBillCashTiles = (form: TillFindBillDialog) => [
  ...root(form).querySelectorAll<HTMLElement & { label: string; selected: boolean }>(
    "[data-cash-tile]",
  ),
];

async function settle(form: TillFindBillDialog): Promise<void> {
  await form.updateComplete;
  await root(form).querySelector<HTMLElement & { updateComplete: Promise<unknown> }>("wt-dialog")
    ?.updateComplete;
}

/** Collect with Cash chosen: it opens the Cash screen. */
export async function openFindBillCash(form: TillFindBillDialog): Promise<void> {
  root(form).querySelector<HTMLElement>("[data-collect]")!.click();
  await settle(form);
}

export async function chooseFindBillCash(form: TillFindBillDialog, tile: number): Promise<void> {
  findBillCashTiles(form)[tile]!.click();
  await settle(form);
}

export async function pressFindBillCashKeys(
  form: TillFindBillDialog,
  keys: string[],
): Promise<void> {
  const pad = root(form).querySelector("till-numeric-pad")!;
  for (const key of keys) {
    pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
    await settle(form);
  }
}

/** Types into the cash field's own input, as a keyboard does. */
export async function typeFindBillCash(form: TillFindBillDialog, value: string): Promise<void> {
  const input = findBillCashField(form)!.shadowRoot!.querySelector("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await settle(form);
}

export async function pressFindBillCashFoot(form: TillFindBillDialog): Promise<void> {
  findBillCashFoot(form).click();
  await settle(form);
}

/** The Cash screen's on-screen Back. */
export async function backFromFindBillCash(form: TillFindBillDialog): Promise<void> {
  root(form)
    .querySelector("[data-cash-pay] wt-top-bar")!
    .dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));
  await settle(form);
}

/** Collect with Cash, Exact, and the foot: the whole amount owed, in cash. */
export async function collectFindBillCashExact(form: TillFindBillDialog): Promise<void> {
  await openFindBillCash(form);
  await chooseFindBillCash(form, 0);
  await pressFindBillCashFoot(form);
}
