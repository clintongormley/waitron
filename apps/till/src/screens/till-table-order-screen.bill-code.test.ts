import { qrSvg } from "@waitron/shared/src/qr.js";
import { slideOf, slidIn } from "@waitron/ui/src/test-helpers.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { zone } from "../../test/party-app-fixture.js";
import { READ_LIMIT_MS } from "../api/till-request.js";
import { fill, setLocale, t } from "../i18n/t.js";
import { DraftStore } from "../state/draft-sync.js";
import type { TillBillCodeSheet } from "../widgets/bill-code-sheet.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import {
  billScreen,
  box,
  codeRow,
  codeSheet,
  failedLine,
  guestLink,
  showCode,
  tryAgain,
  twoBills,
} from "./till-table-order-screen.bill-code.test-helpers.js";
import { openTableMenu } from "./till-table-order-screen.bill-switcher.test-helpers.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

const size = [innerWidth, innerHeight] as const;
beforeEach(async () => {
  setLocale("en");
  await page.viewport(1280, 1000);
});
afterEach(async () => {
  vi.useRealTimers();
  cleanupWidgets();
  await page.viewport(...size);
});

const code = (bill = "Bill 2") => page.getByRole("img", { name: `QR code for ${bill}` });
const drawn = (bill?: string) => code(bill).element().querySelector("svg")!.innerHTML;
const drawingOf = (address: string) =>
  new DOMParser().parseFromString(qrSvg(address), "text/html").querySelector("svg")!.innerHTML;
const window = (el: TillTableOrderScreen) =>
  el.shadowRoot!.querySelector<TillBillCodeSheet>("till-bill-code-sheet")!;
const buttons = (el: TillTableOrderScreen) =>
  window(el).shadowRoot!.querySelectorAll("wt-button, button").length;
const menuHasFocus = (el: TillTableOrderScreen) => () =>
  el.shadowRoot!.activeElement?.matches("[data-table-menu]") ?? false;
it("offers Show QR code after Print the receipt and before New bill", async () => {
  const receipt = { status: "placed" as const, receiptAvailable: true, hasPayments: true };
  const [first, second] = twoBills();
  const el = await billScreen({ bills: [first!, { ...second!, ...receipt }] });
  await openTableMenu(el);
  const rows = [...el.shadowRoot!.querySelectorAll("[data-table-menu-bill] wt-menu-row")];
  const names = rows.map((row) => row.getAttribute("label"));
  const at = names.indexOf("Show QR code");
  expect(names.slice(at - 1, at + 2)).toEqual(["Print the receipt", "Show QR code", "New bill"]);
  expect(rows[at]!.hasAttribute("chevron")).toBe(true);
  expect(rows[at]!.querySelector("wt-icon")!.getAttribute("name")).toBe("menu-qr");
});

it("does not offer it where the room's table ordering is Off", async () => {
  const el = await billScreen({
    zones: [zone, { ...zone, id: "terrace", showsBillCodes: true }],
  });
  await openTableMenu(el);
  expect(codeRow.query()).toBeNull();
});

it.each([
  ["paid", { bills: [{ ...twoBills()[1]!, status: "settled" as const }] }],
  ["cancelled", { bills: [{ ...twoBills()[1]!, cancelled: true as const }] }],
  ["closed-without-paying", { bills: [{ ...twoBills()[1]!, leftUnpaid: true }] }],
  ["empty", { bills: [{ ...twoBills()[1]!, total: "0.00" }], lines: [] }],
])("does not offer it on a bill: %s", async (_why, over) => {
  const el = await billScreen({ draftStore: new DraftStore(), ...over });
  await openTableMenu(el);
  expect(codeRow.query()).toBeNull();
});

it("draws the code for the link the box gave, under the table and the bill", async () => {
  const { api, asked } = box();
  const el = await billScreen({ api });
  await showCode(el);
  await expect.element(code()).toBeVisible();
  expect(asked.map(({ path }) => path)).toEqual(["POST /api/parties/v1/bills/wo-2/link"]);
  expect(drawn()).toBe(drawingOf(guestLink("wo-2")));
  expect(window(el).shadowRoot!.querySelector("strong")!.textContent).toBe("4 · Bill 2");
  const named = page.getByRole("dialog", { name: "Show QR code 4 · Bill 2", exact: true });
  await expect.element(named).toBeVisible();
  expect(buttons(el)).toBe(0);
});

it("draws nothing for 0.3 seconds, then a grey square, then the slow notice", async () => {
  const el = await billScreen({ api: box("silent").api });
  await openTableMenu(el);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  codeRow.element().dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
  await el.updateComplete;
  const shown = () => {
    const root = window(el).shadowRoot!;
    return [!!root.querySelector("wt-placeholder"), root.textContent!.includes("Still waiting")];
  };
  await vi.advanceTimersByTimeAsync(299);
  expect(shown()).toEqual([false, false]);
  await vi.advanceTimersByTimeAsync(1);
  expect(shown()).toEqual([true, false]);
  await vi.advanceTimersByTimeAsync(4_700);
  expect(shown()).toEqual([true, true]);
  expect(buttons(el)).toBe(0);
});

it("says it failed when the box refuses or never answers, with one Try again that asks again", async () => {
  const { api, asked } = box("refused", "silent");
  const el = await billScreen({ api });
  await showCode(el);
  await expect.element(failedLine).toBeVisible();
  expect(buttons(el)).toBe(1);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  window(el).shadowRoot!.querySelector("wt-button")!.click();
  await vi.advanceTimersByTimeAsync(READ_LIMIT_MS - 1);
  expect([asked.length, failedLine.query()]).toEqual([2, null]);
  await vi.advanceTimersByTimeAsync(1);
  expect(failedLine.query()).not.toBeNull();
  vi.useRealTimers();
  await slidIn(slideOf(window(el)).sheet);
  await tryAgain.click();
  await expect.element(code()).toBeVisible();
  expect(asked).toHaveLength(3);
  expect(failedLine.query()).toBeNull();
  expect(window(el).shadowRoot!.activeElement?.localName).toBe("wt-step-sheet");
});

it("never shows a late answer for Bill 1 under Bill 2", async () => {
  const { api, asked } = box("silent", "silent");
  const el = await billScreen({ api, orderId: "wo-1" });
  await showCode(el);
  await expect.poll(() => asked.length).toBe(1);
  Object.assign(window(el), { billId: "wo-2", bill: "Bill 2" });
  await expect.poll(() => asked.length).toBe(2);
  expect([asked[0]!.signal!.aborted, failedLine.query()]).toEqual([true, null]);
  Object.assign(window(el), { billId: "wo-3", bill: "Bill 3" });
  await expect.element(code("Bill 3")).toBeVisible();
  expect(drawn("Bill 3")).toBe(drawingOf(guestLink("wo-3")));
});

it("stops asking once the window has gone", async () => {
  const { api, asked } = box("silent");
  await showCode(await billScreen({ api }));
  await expect.poll(() => asked.length).toBe(1);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => asked[0]!.signal!.aborted).toBe(true);
});

it.each([
  ["paid", { bills: [{ ...twoBills()[1]!, status: "settled" as const }] }],
  ["merged away", { bills: [twoBills()[0]!], orderId: "wo-1" }],
])("closes when the bill is %s, and stays closed when it is back", async (_how, change) => {
  const el = await billScreen();
  await showCode(el);
  await expect.element(code()).toBeVisible();
  await Object.assign(el, change).updateComplete;
  expect(codeSheet.query()).toBeNull();
  await expect.poll(menuHasFocus(el)).toBe(true);
  await Object.assign(el, { bills: twoBills(), orderId: "wo-2" }).updateComplete;
  expect(window(el)).toBeNull();
});

const swipe = (el: TillTableOrderScreen) => {
  const sheet = window(el).shadowRoot!.querySelector("wt-step-sheet")!.shadowRoot!;
  const touch = { bubbles: true, composed: true, isPrimary: true, pointerType: "touch" };
  for (const [type, clientY] of Object.entries({ pointerdown: 0, pointermove: 90, pointerup: 90 }))
    sheet.querySelector(".handle")!.dispatchEvent(new PointerEvent(type, { ...touch, clientY }));
};
it.each([
  ["the bar", swipe],
  [
    "a tap outside",
    () => userEvent.click(document.documentElement, { position: { x: 20, y: 20 }, force: true }),
  ],
  ["Escape", () => userEvent.keyboard("{Escape}")],
])("closes by %s, and returns the focus to ⋮", async (_way, close) => {
  const el = await billScreen();
  await showCode(el);
  await expect.element(code()).toBeVisible();
  await close(el);
  await expect.poll(() => codeSheet.query()).toBeNull();
  await expect.poll(menuHasFocus(el)).toBe(true);
});

it.each(["es", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
  "names the row and the code in %s",
  async (locale) => {
    const row = t("table.show_bill_code", locale);
    const bill = fill(t("floor.unsent_bill", locale), { n: "2" });
    const label = fill(t("table.bill_code", locale), { bill });
    expect(row).not.toBe("Show QR code");
    expect(label).not.toMatch(/QR code for|Bill/);
    setLocale(locale);
    const el = await billScreen();
    await openTableMenu(el);
    await page.getByRole("button", { name: row }).click();
    await expect.element(page.getByRole("dialog", { name: row })).toBeVisible();
    await expect.element(page.getByRole("img", { name: label, exact: true })).toBeVisible();
    setLocale("en");
    await expect.element(page.getByRole("img", { name: /^QR code for/ })).toBeVisible();
  },
);
