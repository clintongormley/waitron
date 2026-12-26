import { qrSvg } from "@waitron/shared/src/qr.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { openSharedBill, LINK } from "../test/shared-bill.js";

vi.mock("@waitron/shared/src/qr.js", { spy: true });

const url = location.origin + "/_order/o/" + LINK;
const share = page.getByRole("button", { name: "Share QR code" });
const sheet = page.getByRole("dialog", { name: /Share QR code.*Table 7 · Bill 2/ });
const code = page.getByRole("img", { name: "QR code for Bill 2" });
const failed = page.getByText("Request unsuccessful, please try again.");
const focused = (name: string) => () => page.getByRole("tab", { name }).element().matches(":focus");
const phoneShare = (value?: typeof navigator.share) =>
  Object.defineProperty(navigator, "share", { configurable: true, value });
const size = [innerWidth, innerHeight] as const;

beforeEach(() => void phoneShare());
afterEach(async () => {
  await page.viewport(...size);
  delete (navigator as Partial<Navigator>).share;
  vi.restoreAllMocks();
});

it("shows the button on Menu and Our order, not on a dish", async () => {
  const customer = await openSharedBill();
  await expect.element(share).toBeVisible();
  await page.getByRole("tab", { name: "Our order" }).click();
  await expect.element(share).toBeVisible();
  await page.getByRole("tab", { name: "Menu" }).click();
  customer.orderState = "closed";
  await page.getByRole("button", { name: "Roast pepper" }).first().click();
  await expect.element(page.getByRole("button", { name: "Back to menu" })).toBeVisible();
  expect(customer.shadowRoot!.querySelector("[data-detail] .bill-list")).toBeVisible();
  expect(share.query()).toBeNull();
});

it("sends the link, and closing the phone's list says nothing", async () => {
  const send = vi.fn<typeof navigator.share>();
  const press = async (refusal?: string) => {
    if (refusal) send.mockRejectedValueOnce(new DOMException("", refusal));
    await page.getByRole("button", { name: "Send link" }).click();
    await expect.poll(() => !!failed.query()).toBe(refusal === "NotAllowedError");
  };
  phoneShare(send);
  await openSharedBill();
  await share.click();
  await expect.element(code).toBeVisible();
  expect(qrSvg).toHaveBeenLastCalledWith(url);
  await press("AbortError");
  expect(send).toHaveBeenCalledExactlyOnceWith({ url });
  for (const refusal of ["InvalidStateError", "NotAllowedError", undefined, "NotAllowedError"])
    await press(refusal);
  await userEvent.keyboard("{Escape}");
  await share.click();
  await expect.element(code).toBeVisible();
  expect(failed.query()).toBeNull();
});

it("copies, says Copied for two seconds, and reports a failed copy", async () => {
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  await openSharedBill();
  await share.click();
  const copy = page.getByRole("button", { name: "Copy link" });
  await copy.click();
  expect(write).toHaveBeenCalledExactlyOnceWith(url);
  await expect.element(page.getByRole("button", { name: "Copied" })).toBeVisible();
  await expect.element(page.getByRole("status").getByText("Copied")).toBeInTheDocument();
  await expect.element(copy, { timeout: 4000 }).toBeVisible();
  write.mockRejectedValue(new Error("denied"));
  await copy.click();
  await expect.element(page.getByText("Could not copy.")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await share.click();
  await expect.element(code).toBeVisible();
  expect(page.getByText("Could not copy.").query()).toBeNull();
});

it("tries again after the QR drawing fails to load", async () => {
  vi.mocked(qrSvg).mockThrowOnce(new TypeError("Failed to fetch"));
  await openSharedBill();
  await share.click();
  await expect.element(failed).toBeVisible();
  expect(code.query()).toBeNull();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.element(code).toBeVisible();
  expect(failed.query()).toBeNull();
});

it("closes when the bill closes or another opens, and returns the focus", async () => {
  const customer = await openSharedBill();
  await share.click();
  await expect.element(sheet).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => share.element().matches(":focus")).toBe(true);
  expect(sheet.query()).toBeNull();
  await share.click();
  const bill = { ...customer.table!.bill!, link: "j".repeat(88) + ".joined" };
  customer.table = { ...customer.table!, bill };
  await expect.poll(() => vi.mocked(qrSvg).mock.lastCall![0]).toMatch(/j\.joined$/);
  customer.table = { ...customer.table, bill: { ...bill, billId: "b1", number: 1 } };
  await expect.poll(focused("Menu")).toBe(true);
  await share.click();
  customer.table = { ...customer.table, bill: { ...bill, billId: "b1", link: undefined } };
  await expect.poll(focused("Menu")).toBe(true);
  expect([sheet.query(), share.query()]).toEqual([null, null]);
  customer.publicMenuPath = location.pathname;
  customer.table = { ...customer.table, bill };
  await share.click();
  customer.table = { ...customer.table, bill: undefined };
  const title = customer.shadowRoot!.querySelector("header .menu-title")!;
  await expect.poll(() => title.matches(":focus")).toBe(true);
});

it("fits the whole code on a phone held sideways", async () => {
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
  await page.viewport(844, 390);
  await openSharedBill();
  await share.click();
  await expect.element(code).toBeInViewport({ ratio: 1 });
  await page.viewport(667, 375);
  await expect.element(code).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect.element(page.getByText("Could not copy.")).toBeInViewport({ ratio: 1 });
  code.element().scrollIntoView({ block: "center" });
  await expect.element(code).toBeInViewport({ ratio: 1 });
  await page.viewport(480, 224);
  await expect.poll(() => code.element().clientWidth).toBe(96);
});

it("gives the button its own line for a bill moved alone", async () => {
  await page.viewport(390, 844);
  const customer = await openSharedBill({ movedAlone: true });
  const card = customer.shadowRoot!.querySelector(".place")!;
  expect(card.querySelector("[data-call=waiter]")).toBeVisible();
  const [under, over] = [share.element(), card].map((el) => el.getBoundingClientRect());
  expect(under!.top).toBeGreaterThanOrEqual(over!.bottom);
  expect(under!.width).toBeCloseTo(over!.width, 0);
  await page.viewport(240, 844);
  customer.table = { ...customer.table!, movedAlone: false };
  const top = (at: typeof share) => at.element().getBoundingClientRect().top;
  await expect.poll(() => top(share) - top(page.getByText("Call waiter"))).toBeGreaterThan(30);
});
