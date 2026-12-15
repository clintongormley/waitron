import type { WtDialog } from "@waitron/ui";
import { afterEach, expect, it } from "vitest";
import { latestWindow, orderWindows } from "./order-windows.js";
import type { RetainedTender } from "./widgets/tender-pay.js";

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

it("counts a window the Counter's payment draws, as one a table's order's payment draws", async () => {
  const counterPay = await openInTender("till-counter-screen");
  const overOrder = await openInTender("till-table-order-screen");

  expect(orderWindows()).toEqual([counterPay, overOrder]);
});

/** Opens a window drawn by a new element named `name`, carrying `attribute` if given, and returns
 * that element. */
async function openHost(name: string, attribute?: string): Promise<HTMLElement> {
  const host = document.createElement(name);
  if (attribute) host.setAttribute(attribute, "");
  document.body.appendChild(host);
  await openIn(host.attachShadow({ mode: "open" }));
  return host;
}

it("over Pay, counts only the windows opened after Pay's own window, also those Pay draws", async () => {
  const beneath = await openIn(document.body);
  const pay = await openHost("till-bill-pay-dialog");
  const insidePay = await openIn(pay.shadowRoot!);
  const overPay = await openIn(document.body);

  expect(orderWindows(true)).toEqual([insidePay, overPay]);
  expect(latestWindow(true)).toBe(overPay);
  expect(shown).toHaveLength(4);
  expect(orderWindows()).toEqual([beneath, overPay]);
});

it("over Pay, a refund opened over Pay moves the cut to the refund's own window", async () => {
  await openHost("till-bill-pay-dialog");
  const overPay = await openIn(document.body);
  const refund = await openHost("till-bill-refund-dialog");
  const overRefund = await openIn(refund.shadowRoot!);

  expect(orderWindows(true)).toEqual([overRefund]);
  expect(shown).toContain(overPay);
});

it("over Pay, the refund approval's PIN is a phase window, and another PIN is a window over Pay", async () => {
  await openHost("till-bill-pay-dialog");
  await openHost("till-supervisor-override-dialog", "data-refund-approval");
  const takeOff = await openHost("till-supervisor-override-dialog");

  expect(orderWindows(true)).toEqual([takeOff.shadowRoot!.querySelector("wt-dialog")]);
});

it("over the receipt, its own first window takes no step and the next one it draws does", async () => {
  const receipt = await openHost("till-settlement-document-dialog");
  const delivery = await openIn(receipt.shadowRoot!);

  expect(orderWindows(true)).toEqual([delivery]);
});

it("over Find a bill's window, the Pay it opens takes a step of its own, and a window over that Pay one more", async () => {
  const found = await openHost("till-find-bill-dialog");
  const reopenQuestion = await openIn(document.body);
  expect(orderWindows(true)).toEqual([reopenQuestion]);
  reopenQuestion.open = false;
  await reopenQuestion.updateComplete;
  const pay = await openHost("till-presented-pay-dialog");
  const payWindow = pay.shadowRoot!.querySelector("wt-dialog");
  expect(orderWindows(true)).toEqual([payWindow]);
  const readers = await openIn(document.body);

  expect(orderWindows(true)).toEqual([payWindow, readers]);
  expect(latestWindow(true)).toBe(readers);
  expect(found.shadowRoot!.querySelector("wt-dialog")!.open).toBe(true);
});

it("Back is not offered Find a bill's Pay while Pay holds a payment the box did not answer", async () => {
  await openHost("till-find-bill-dialog");
  const pay = await openHost("till-presented-pay-dialog");
  expect(latestWindow(true)).toBe(pay.shadowRoot!.querySelector("wt-dialog"));

  Object.assign(pay, {
    confirmation: {
      tender: { method: "cash", amount: "30.00" },
      outstanding: "30.00",
    } satisfies RetainedTender,
  });

  expect(latestWindow(true)).toBeUndefined();
  expect(orderWindows(true)).toEqual([pay.shadowRoot!.querySelector("wt-dialog")]);
});

it("a presented bill's Pay with no Find a bill window beneath it takes no step of its own", async () => {
  const pay = await openHost("till-presented-pay-dialog");
  const overPay = await openIn(document.body);

  expect(orderWindows(true)).toEqual([overPay]);
  expect(shown).toContain(pay.shadowRoot!.querySelector("wt-dialog"));
});

it("over Pay, nothing counts while no window of Pay's own is open", async () => {
  await openIn(document.body);

  expect(orderWindows(true)).toEqual([]);
  expect(latestWindow(true)).toBeUndefined();
});
