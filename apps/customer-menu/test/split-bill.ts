import type { WtStepper } from "@waitron/ui/src/components/wt-stepper.js";
import { onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import type { GuestTable } from "../src/guest-table.js";
import { TableCheckout } from "../src/table-checkout.js";
import { openSharedBill } from "./shared-bill.js";

type Bill = NonNullable<GuestTable["bill"]>;
type Split = NonNullable<Bill["split"]>;

export const button = (name: string) => page.getByRole("button", { name, exact: true });
export const field = (name: string) => page.getByRole("textbox", { name, exact: true });

/** €120.00 among four with 10%, in sums the page could not work out by itself. */
export const four: Split = {
  left: 4,
  paid: 1,
  paidSinceStart: 0,
  shares: ["30.01", "30.00", "30.00", "29.99"],
  tips: ["3.07", "3.05", "3.00", "2.90"],
  tip: { percent: 10 },
  tipsPaid: "0.00",
};
export const three: Split = {
  left: 3,
  paid: 2,
  paidSinceStart: 1,
  shares: ["30.00", "30.00", "30.00"],
  tips: ["3.00", "3.00", "3.00"],
  tip: { percent: 10 },
  tipsPaid: "0.00",
};
/** The same, where the table chose no tip. */
export const none: Split = { ...three, tips: ["0.00", "0.00", "0.00"], tip: null };

/** The guest's Pay page over a €120.00 bill, answering each press with `answer`. */
export async function openSplit(bill: Partial<Bill> = {}, changes: Partial<GuestTable> = {}) {
  const sent: {
    url: string;
    body: Record<string, unknown> & { set?: unknown; table?: unknown };
  }[] = [];
  const box = { answer: (): Response | Promise<Response> => Response.error() };
  vi.spyOn(window, "fetch").mockImplementation(async (url, init) => {
    sent.push({ url: String(url), body: JSON.parse(String(init!.body)) });
    return box.answer();
  });
  onTestFinished(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });
  const base = { billId: "b2", number: 2, name: null, total: "120.00", discount: "0.00" };
  const rest = { owed: "120.00", split: null, setMenus: [], courses: [] };
  const view = (next: Partial<Bill> = {}, more: Partial<GuestTable> = {}): GuestTable => ({
    ...customer.table!,
    ...more,
    bill: { ...customer.table!.bill!, ...next },
  });
  const customer = await openSharedBill({
    phonePayment: true,
    ...changes,
    bill: { ...base, ...rest, tips: { percents: [5, 10], showTipsImmediately: false }, ...bill },
  });
  /** The box's read of the table, as the phone gets every ten seconds. */
  const poll = async (table: GuestTable) => {
    customer.checkout!.billChanged(table);
    customer.table = table;
    await customer.updateComplete;
  };
  const reload = vi.fn((table?: GuestTable) => void (table && poll(table)));
  const visit = Promise.resolve(crypto.randomUUID());
  const restart = async () => {
    const update = () => customer.requestUpdate();
    const checkout = new TableCheckout(visit, update, reload, () => {});
    customer.checkout = checkout;
    checkout.billChanged(customer.table);
    await checkout.refresh(new AbortController().signal);
    update();
  };
  await restart();
  await page.getByRole("tab", { name: "Our order" }).click();
  await page.getByRole("button", { name: /^Pay/ }).click();
  const root = customer.shadowRoot!;
  return {
    customer,
    sent,
    box,
    reload,
    restart,
    poll: (next: Partial<Bill>, more?: Partial<GuestTable>) => poll(view(next, more)),
    reply: (next: Partial<Bill>) => () => Response.json({ table: view(next) }),
    /** A refusal, after a read of the table when `read` is given. */
    refuse:
      (code: string, params = {}, read?: Partial<Bill>) =>
      async () => {
        if (read) await poll(view(read));
        return Response.json({ error: { code, params } }, { status: 409 });
      },
    people: () => root.querySelector<WtStepper>("wt-stepper")!.value,
    step: async (by: 1 | -1) => {
      const stepper = root.querySelector<WtStepper>("wt-stepper")!;
      stepper.shadowRoot!.querySelector<HTMLElement>(`[data-step="${by}"]`)!.click();
      await customer.updateComplete;
    },
    /** Each sum the page shows, by its words. */
    sums: () =>
      [...root.querySelectorAll("[data-amount-remainder]")].map((row) =>
        [...row.children].map((part) => part.textContent!.trim()).join(" "),
      ),
  };
}

/** The same, once the guest has pressed Split equally. */
export async function enterSplit(...bill: Parameters<typeof openSplit>) {
  const split = await openSplit(...bill);
  await button("Split equally").click();
  return split;
}
