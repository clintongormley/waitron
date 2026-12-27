import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { TillApi } from "../api/client.js";
import { en, es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { CopiedBillQuestion, type CopiedBillHost, type ShownBill } from "./copied-bill-question.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const unanswered = { code: "copied_bill.unanswered", status: 409, workingOrderId: "wo-4" };

async function question(api: Partial<Record<keyof TillApi, unknown>>, shown: ShownBill) {
  const { el } = await mountWidget<HTMLDivElement>("div", {});
  const host = {
    api: () => api as unknown as TillApi,
    session: vi.fn(() => 1),
    shown: vi.fn(() => shown),
    reread: vi.fn(async () => {}),
    showing: vi.fn(() => true),
    settled: vi.fn(),
    say: vi.fn(),
  } satisfies CopiedBillHost;
  const asking = new CopiedBillQuestion(el, host);
  const sheet = () => el.querySelector("till-copied-bill-dialog");
  return { asking, host, sheet };
}

it("asks of the bill a refusal names when this till holds no edit state for it, reading it from the box", async () => {
  const retrieveWorkingOrder = vi.fn().mockResolvedValue({
    id: "wo-4",
    revision: 9,
    expectedEdit: null,
    label: null,
    orderNumber: 12,
    fromCopy: true,
  });
  const { asking, host, sheet } = await question(
    { retrieveWorkingOrder },
    { fromCopy: false, label: "Bill 1" },
  );

  expect(asking.refused(unanswered, "wo-other")).toBe(true);

  await vi.waitFor(() => expect(sheet()).not.toBeNull());
  expect(retrieveWorkingOrder).toHaveBeenCalledWith("wo-4");
  expect(host.shown).toHaveBeenCalledWith("wo-4", "table");
  expect(sheet()!.bill).toEqual({ label: "Bill 1" });
  expect(host.say).not.toHaveBeenCalled();
});

it.each([
  ["held", { sent: { revision: 9, expectedEdit: null } }],
  ["read from the box", {}],
])("tells the sheet a bill %s is reopened", async (_, how) => {
  const retrieveWorkingOrder = vi
    .fn()
    .mockResolvedValue({ id: "wo-4", revision: 9, expectedEdit: null, fromCopy: true });
  const { asking, sheet } = await question(
    { retrieveWorkingOrder },
    { fromCopy: true, label: "Bill 1", reopened: true, ...how },
  );

  void asking.goOn("wo-4", "table", () => true);

  await vi.waitFor(() => expect(sheet()).not.toBeNull());
  expect(sheet()!.bill).toEqual({ label: "Bill 1", reopened: true });
});

it("says the question no longer needs answering when the read after a refusal finds nothing to ask", async () => {
  const retrieveWorkingOrder = vi.fn().mockResolvedValue({ id: "wo-4", revision: 9 });
  const { asking, host, sheet } = await question({ retrieveWorkingOrder }, { fromCopy: false });

  asking.refused(unanswered);

  await vi.waitFor(() => expect(host.say).toHaveBeenCalledWith("copied_bill.answered_elsewhere"));
  expect(host.say).toHaveBeenCalledOnce();
  expect(sheet()).toBeNull();
  expect(en["copied_bill.answered_elsewhere"]).toBe(
    "Someone already said on another device whether this bill was paid, or the bill has closed.",
  );
  expect(es["copied_bill.answered_elsewhere"]).toBe(
    "Ya se indicó en otro dispositivo si se pagó esta cuenta o la cuenta se ha cerrado.",
  );
  expect(es["copied_bill.answered_elsewhere"]).not.toBe(en["copied_bill.answered_elsewhere"]);
});

it("says the bill could not be read again when the read after a refusal fails", async () => {
  const retrieveWorkingOrder = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
  const { asking, host, sheet } = await question({ retrieveWorkingOrder }, { fromCopy: false });

  asking.refused(unanswered);

  await vi.waitFor(() => expect(host.say).toHaveBeenCalledWith("held.reread_failed"));
  expect(sheet()).toBeNull();
});

it("leaves any other refusal, and one naming no bill, to the screen", async () => {
  const { asking, host } = await question({}, { fromCopy: true });

  expect(asking.refused({ code: "bill.paid", workingOrderId: "wo-4" }, "wo-4")).toBe(false);
  expect(asking.refused({ code: "copied_bill.unanswered" })).toBe(false);
  expect(host.shown).not.toHaveBeenCalled();
});

const copied = { fromCopy: true, label: "Bill 1", sent: { revision: 9, expectedEdit: null } };

it.each(["balance", "receipt"] as const)(
  "handles a failed %s read after staff answer Not paid",
  async (failed) => {
    const unavailable = new TypeError("Failed to fetch");
    const getBillBalance = vi.fn().mockResolvedValue({ status: "settled" });
    const getFiledTicket = vi.fn().mockRejectedValue(unavailable);
    if (failed === "balance") getBillBalance.mockRejectedValue(unavailable);
    const { asking, host, sheet } = await question(
      { answerCopiedBill: vi.fn().mockResolvedValue(undefined), getBillBalance, getFiledTicket },
      copied,
    );
    const pay = asking.goOn("wo-4", "table", () => true);
    const open = await vi.waitFor(() => {
      expect(sheet()).not.toBeNull();
      return sheet()!;
    });
    await open.updateComplete;
    await userEvent.click(open.shadowRoot!.querySelector<HTMLElement>("[data-copied-normal]")!);

    expect(await pay).toBe(failed === "balance");
    expect(host.settled).not.toHaveBeenCalled();
    if (failed === "receipt") expect(host.say).toHaveBeenCalledWith("held.reread_failed");
    else expect(getFiledTicket).not.toHaveBeenCalled();
  },
);

it("does not ask about a copied bill when its read finishes after staff sign out", async () => {
  const order = { fromCopy: true, revision: 9, expectedEdit: null, orderNumber: 12 };
  let answer!: (value: typeof order) => void;
  const read = new Promise<typeof order>((resolve) => (answer = resolve));
  const retrieveWorkingOrder = vi.fn().mockReturnValue(read);
  const { asking, host, sheet } = await question({ retrieveWorkingOrder }, { fromCopy: true });
  const finished = vi.fn();
  void Promise.resolve(asking.goOn("wo-4", "table", () => true)).then(finished);
  expect(retrieveWorkingOrder).toHaveBeenCalledWith("wo-4");
  host.session.mockReturnValue(2);
  answer(order);

  await vi.waitFor(() => {
    expect(sheet()).toBeNull();
    expect(finished).toHaveBeenCalledWith(false);
  });
  expect(host.reread).not.toHaveBeenCalled();
});
