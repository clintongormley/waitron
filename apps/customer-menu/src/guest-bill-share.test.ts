import { qrSvg } from "@waitron/shared/src/qr.js";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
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

beforeEach(() => void phoneShare());
afterEach(() => {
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
  await page.getByRole("button", { name: "Soup" }).first().click();
  await expect.element(page.getByRole("button", { name: "Back to menu" })).toBeVisible();
  expect(customer.shadowRoot!.querySelector("[data-detail] .bill-list")).toBeVisible();
  expect(share.query()).toBeNull();
});

it("sends the link, and closing the phone's list says nothing", async () => {
  const send = vi.fn(() => Promise.reject(new DOMException("", "AbortError")));
  phoneShare(send);
  await openSharedBill();
  await share.click();
  await expect.element(code).toBeVisible();
  expect(qrSvg).toHaveBeenLastCalledWith(url);
  const button = page.getByRole("button", { name: "Send link" });
  await button.click();
  expect(send).toHaveBeenCalledExactlyOnceWith({ url });
  expect(failed.query()).toBeNull();
  send.mockRejectedValueOnce(new DOMException("", "NotAllowedError"));
  await button.click();
  await expect.element(failed).toBeVisible();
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
});

it("tries again after the QR drawing fails to load", async () => {
  vi.mocked(qrSvg).mockImplementationOnce(() => {
    throw new TypeError("Failed to fetch dynamically imported module");
  });
  await openSharedBill();
  await share.click();
  await expect.element(failed).toBeVisible();
  expect(code.query()).toBeNull();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.element(code).toBeVisible();
  expect(failed.query()).toBeNull();
});

it("closes when the bill closes, and returns the focus", async () => {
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
  customer.table = { ...customer.table, bill: { ...bill, link: undefined } };
  await expect.poll(focused("Menu")).toBe(true);
  expect([sheet.query(), share.query()]).toEqual([null, null]);
});

it("gives the button its own line for a bill moved alone", async () => {
  const width = innerWidth;
  onTestFinished(() => page.viewport(width, innerHeight));
  await page.viewport(390, 844);
  const customer = await openSharedBill({ movedAlone: true });
  const card = customer.shadowRoot!.querySelector(".place")!;
  expect(card.querySelector("[data-call=waiter]")).toBeVisible();
  const [under, over] = [share.element(), card].map((el) => el.getBoundingClientRect());
  expect(under!.top).toBeGreaterThanOrEqual(over!.bottom);
  expect(under!.width).toBeCloseTo(over!.width, 0);
});
