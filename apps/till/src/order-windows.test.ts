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
