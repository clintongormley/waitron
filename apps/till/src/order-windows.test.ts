import type { WtDialog } from "@waitron/ui";
import { afterEach, expect, it } from "vitest";
import { orderWindows } from "./order-windows.js";

const shown: WtDialog[] = [];

afterEach(async () => {
  for (const dialog of shown.splice(0)) {
    dialog.open = false;
    await dialog.updateComplete;
  }
  document.body.replaceChildren();
});

async function openIn(parent: Node): Promise<WtDialog> {
  const dialog: WtDialog = document.createElement("wt-dialog");
  parent.appendChild(dialog);
  shown.push(dialog);
  dialog.open = true;
  await dialog.updateComplete;
  return dialog;
}

it("leaves out a window drawn anywhere inside Pay, also with Pay's own window closed", async () => {
  const pay = document.createElement("till-bill-pay-dialog");
  const part = document.createElement("div");
  pay.attachShadow({ mode: "open" }).append(part);
  document.body.append(pay);
  const insidePay = await openIn(part.attachShadow({ mode: "open" }));
  const overOrder = await openIn(document.body);

  expect(orderWindows()).toEqual([overOrder]);
  expect(shown).toEqual([insidePay, overOrder]);
});

/** Opens a window inside a `till-tender-pay` drawn by an element named `screen`. */
async function openInTender(screen: string): Promise<WtDialog> {
  const host = document.createElement(screen);
  const tender = document.createElement("till-tender-pay");
  host.attachShadow({ mode: "open" }).append(tender);
  document.body.append(host);
  return openIn(tender.attachShadow({ mode: "open" }));
}

it("leaves out a window the Counter's payment draws, and keeps one a table's order's payment draws", async () => {
  const counterPay = await openInTender("till-counter-screen");
  const overOrder = await openInTender("till-table-order-screen");

  expect(orderWindows()).toEqual([overOrder]);
  expect(shown).toEqual([counterPay, overOrder]);
});
