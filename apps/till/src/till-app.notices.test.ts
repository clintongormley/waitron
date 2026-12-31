import { deferred } from "../test/clock-app.js";
import { TABLE_REQUEST_LIMIT_MS } from "./state/draft-request.js";
import { TillApi } from "./api/client.js";
import { liveReadFixture } from "../test/live-connection.js";
import {
  usePressClock,
  holdPressClock,
  pastEarlyPress,
} from "./widgets/early-press.test-helpers.js";
import { actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import type {
  DeviceEquipment,
  DeviceEquipmentRead,
  EquipmentChange,
  StaffNotice,
} from "./api/device-session-api.js";
import type { CounterWaitingOrder } from "./api/orders-api.js";
import type { TillApp } from "./till-app.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { leaveMenuSheet } from "./screens/till-table-order-screen.test-helpers.js";
import { scrollAreaOf } from "./widgets/row-text.js";
import {
  emit,
  mountEquipmentApp,
  mountEquipmentAppAsKitchen,
  openEquipment,
  signIn,
  till,
} from "../test/equipment-app.js";
import { NFC_EQUIPMENT } from "../test/equipment-nfc.js";
import {
  balanceOf,
  choosePayWay,
  closeBillPay,
  flush as flushApp,
  lock as billPayLock,
  openTable,
  skipGuestBill,
  resetBillPayDrafts,
  stubApi,
  tableOrder,
  till as billPayTill,
  orderTakingTill,
  type as typePay,
} from "../test/bill-pay-app.js";
import { checkBill, tabBill } from "../test/party-app-fixture.js";
import type { CapabilityFlag } from "./layout.js";
import type { TillCounterScreen } from "./screens/till-counter-screen.js";
import {
  addDish,
  draft,
  mountApp as mountOrderApp,
  openTable as openOrderTable,
  resetAllergyFixture,
  tableOrder as orderScreen,
  till as orderTill,
} from "../test/allergy-app-fixture.js";
import { en, es } from "./i18n/strings.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { staffNoticeText } from "./i18n/staff-notices.js";

const notice = (key: string): StaffNotice => ({
  owner: "box",
  key,
  code: `box.${key}`,
  severity: "warning",
  params: {},
});
const A = notice("a");
const B = notice("b");

interface Held<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}
function held<T>(): Held<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const withNotices = (notices: StaffNotice[]): DeviceEquipmentRead => ({
  ...NFC_EQUIPMENT,
  notices,
});
/** As {@link withNotices}, on a device whose drawer printer may open a drawer. */
const withDrawerNotices = (notices: StaffNotice[]): DeviceEquipmentRead => ({
  ...withNotices(notices),
  opensDrawer: true,
});

type Seen = { staffNotices: readonly StaffNotice[]; deviceEquipment: DeviceEquipment | null };
const seen = (el: TillApp) => el as unknown as Seen;

async function settle(el: TillApp): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
  }
}

/** One equipment poll read: the poll's timer is faked, every other timer is real. */
async function poll(el: TillApp): Promise<void> {
  vi.advanceTimersByTime(15_000);
  await settle(el);
}

const waiting = {
  submissionId: "first",
  tableId: "garden12",
  room: "Garden",
  table: "Table 12",
  alert: true,
  guests: 3,
  allergies: ["milk"],
  reasons: ["dishes", "cents"],
  previous: { dishes: 39, cents: 39900 },
  dishes: 2,
  cents: 1250,
  lines: [
    {
      name: "Soup",
      quantity: 2,
      variant: "Large",
      price: "12.50",
      options: ["Hot"],
      extras: [
        { name: "Cream", quantity: 1 },
        { name: "Bread", quantity: 2 },
      ],
      allergens: { milk: {} },
    },
  ],
};

usePressClock();
describe("the staff notices an open till keeps", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] }));
  afterEach(() => {
    vi.useRealTimers();
    cleanupWidgets();
  });

  it("waits for release before moving a signed-in screen and ignores a quick second tap", async () => {
    const { el, api } = await mountAtPin(vi.fn().mockResolvedValue(withNotices([])));
    let orders: unknown[] = [];
    const client = new TillApi("", async () => Response.json(orders));
    api.getGuestOrders = client.getGuestOrders.bind(client);
    await signIn(el);
    await settle(el);
    holdPressClock();
    const shell = el.shadowRoot!.querySelector("till-shell")!;
    shell.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
    orders = [{ ...waiting, reasons: ["paid_table"] }];
    await poll(el);
    const action = () => strip(el).node?.shadowRoot?.querySelector("[data-order-strip] wt-button");
    expect(action()).toBeNull();
    window.dispatchEvent(new PointerEvent("pointerup"));
    await vi.waitFor(() => expect(action()).toBeVisible());
    await userEvent.click(action()!);
    expect(el.shadowRoot!.querySelector("wt-dialog")).toBeNull();
    pastEarlyPress();
    await userEvent.click(action()!);
    expect(el.shadowRoot!.querySelector("wt-dialog")?.heading).toBe("Table 12");
    const reason = el.shadowRoot!.querySelector("wt-dialog")?.textContent;
    expect(reason).toContain("Order at a table that has paid");
    expect(reason).not.toContain(en["table.first_online"]);
  });

  it("explains why an ordinary repeat order needs approval when every order does", async () => {
    const { el, api } = await mountAtPin(vi.fn().mockResolvedValue(withNotices([])));
    const client = new TillApi("", async () => Response.json([{ ...waiting, reasons: ["every"] }]));
    api.getGuestOrders = client.getGuestOrders.bind(client);
    await signIn(el);
    await settle(el);
    pastEarlyPress();
    await userEvent.click(
      strip(el).node!.shadowRoot!.querySelector("[data-order-strip] wt-button")!,
    );
    const reason = el.shadowRoot!.querySelector("wt-dialog")?.textContent;
    expect(reason).toContain("Every online order at this table needs approval");
    expect(reason).not.toContain(en["table.first_online"]);
  });

  it("forgets a locked Review when the table leaves the waiting list", async () => {
    const read = vi.fn().mockResolvedValue({ ...withNotices([]), waitingTables: ["Table 12"] });
    const { el, api } = await mountAtPin(read);
    await poll(el);
    const lock = el.shadowRoot!.querySelector("till-lock-screen")!;
    const bar = () => lock.shadowRoot!.querySelector("till-notice-strip")?.shadowRoot;
    pastEarlyPress();
    await userEvent.click(bar()!.querySelector("wt-button")!);
    read.mockResolvedValue(withNotices([]));
    await poll(el);
    expect(bar()?.textContent ?? "").not.toContain("Table 12");
    const client = new TillApi("", async () => Response.json([waiting]));
    api.getGuestOrders = client.getGuestOrders.bind(client);
    await signIn(el);
    await settle(el);
    expect(strip(el).node?.shadowRoot?.textContent).toContain("Garden · Table 12");
    expect(el.shadowRoot!.querySelector("wt-dialog")).toBeNull();
  });

  it.each([true, false])(
    "uses a locked Review only on the first authorised read (alert %s)",
    async (alert) => {
      const { el, api } = await mountAtPin(
        vi.fn().mockResolvedValue({ ...withNotices([]), waitingTables: ["Table 12"] }),
      );
      await poll(el);
      const lock = el.shadowRoot!.querySelector("till-lock-screen")!;
      const bar = lock.shadowRoot!.querySelector("till-notice-strip")?.shadowRoot;
      expect(bar?.textContent ?? "").toContain("Table 12 is waiting");
      pastEarlyPress();
      await userEvent.click(bar!.querySelector("wt-button")!);
      expect(el.shadowRoot!.querySelector("wt-dialog")).toBeNull();
      const order = {
        ...waiting,
        alert,
        allergies: null,
        reasons: ["first"],
        previous: { dishes: 0, cents: 0 },
      };
      const client = new TillApi("", async () => Response.json([order]));
      api.getGuestOrders = client.getGuestOrders.bind(client);
      await signIn(el);
      await settle(el);
      const dialog = () => el.shadowRoot!.querySelector("wt-dialog");
      if (alert) {
        expect(dialog()?.heading).toBe("Table 12");
        expect(dialog()?.open).toBe(true);
        expect(dialog()?.textContent).toContain(en["table.first_online"]);
      } else {
        expect(dialog()).toBeNull();
        order.alert = true;
        await poll(el);
        expect(strip(el).node?.shadowRoot?.textContent).toContain("Garden · Table 12");
        expect(dialog()).toBeNull();
      }
    },
  );

  it.each(["backdrop", "Escape"])(
    "leaves the waiting bar after closing Review by %s",
    async (how) => {
      const { el, api } = await mountAtPin(vi.fn().mockResolvedValue(withNotices([])));
      const client = new TillApi("", async () => Response.json([waiting]));
      api.getGuestOrders = client.getGuestOrders.bind(client);
      await signIn(el);
      await settle(el);
      const review = () =>
        strip(el).node!.shadowRoot!.querySelector("[data-order-strip] wt-button")!;
      pastEarlyPress();
      holdPressClock();
      await userEvent.click(review());
      const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
      expect(dialog.open).toBe(true);
      if (how === "backdrop") {
        await userEvent.click(document.body, { force: true, position: { x: 4, y: 4 } });
        await settle(el);
        expect(dialog.open).toBe(true);
        pastEarlyPress();
        pastEarlyPress();
      }
      if (how === "Escape") await userEvent.keyboard("{Escape}");
      else await userEvent.click(document.body, { force: true, position: { x: 4, y: 4 } });
      await vi.waitFor(() => expect(dialog.isConnected).toBe(false));
      expect(review()).toBeVisible();
    },
  );

  it.each(["accept", "decline"] as const)(
    "names the table when %s fails after Review closes",
    async (kind) => {
      const { el, api } = await mountAtPin(vi.fn().mockResolvedValue(withNotices([])));
      const reply = deferred<Response>();
      const client = new TillApi("", async (_, init) =>
        init?.method === "POST" ? reply.promise : Response.json([waiting]),
      );
      api.getGuestOrders = client.getGuestOrders.bind(client);
      api.answerGuestJob = client.answerGuestJob.bind(client);
      await signIn(el);
      await settle(el);
      pastEarlyPress();
      await userEvent.click(
        strip(el).node!.shadowRoot!.querySelector("[data-order-strip] wt-button")!,
      );
      pastEarlyPress();
      pastEarlyPress();
      const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
      await userEvent.click(dialog.querySelector(`[data-answer="${kind}"]`)!);
      const accept = dialog.querySelector('wt-button[data-answer="accept"]')!;
      expect.soft(accept.hasAttribute("loading")).toBe(kind === "accept");
      expect.soft(accept.hasAttribute("disabled")).toBe(kind === "decline");
      await userEvent.click(dialog.querySelector('wt-button[slot="cancel"]')!);
      await vi.waitFor(() => expect(dialog.isConnected).toBe(false));
      reply.resolve(Response.json({ error: { code: "visit.ended" } }, { status: 409 }));
      await settle(el);
      expect(el.shadowRoot!.querySelector('[role="alert"]')?.textContent).toContain(
        "Table 12 · This visit has ended.",
      );
      api.answerGuestJob = vi.fn(async () => {});
      api.getGuestOrders = vi.fn(async () => []);
      pastEarlyPress();
      await userEvent.click(
        strip(el).node!.shadowRoot!.querySelector("[data-order-strip] wt-button")!,
      );
      pastEarlyPress();
      pastEarlyPress();
      const retry = el.shadowRoot!.querySelector("wt-dialog")!;
      await userEvent.click(retry.querySelector(`[data-answer="${kind}"]`)!);
      await vi.waitFor(() => expect(retry.isConnected).toBe(false));
      expect(api.answerGuestJob).toHaveBeenCalledOnce();
      expect(el.shadowRoot!.querySelector('[role="alert"]')?.textContent ?? "").toBe("");
    },
  );

  it.each([
    ["before", "unknown", en["table.error"]],
    ["after", "unknown", en["table.error"]],
    ["before", "visit.ended", "This visit has ended."],
    ["after", "order.not_waiting", "This order is no longer waiting for approval."],
    ["after", "order.changed", "The order has changed."],
    ["after", "bill.closed", "This bill is closed."],
    ["after", "bill.payment_in_progress", "A card payment is in progress on this bill."],
    ["after", "bill.limit_reached", "The bill has reached its limit."],
    ["after", "table.not_open", "This table is closed to online orders."],
    ["after", "ordering.not_open", "Online ordering is closed."],
    ["after", "table.seated", "Order not sent. The guest has not chosen a bill."],
    ["after", "table.guests_needed", "The number of guests is missing."],
    ["after", "pass.invalid", "The guest’s table link is invalid."],
  ] as const)(
    "keeps a failed Accept visible when the order disappears %s the reply (%s)",
    async (when, code, message) => {
      const { el, api } = await mountAtPin(vi.fn().mockResolvedValue(withNotices([])));
      const reply = deferred<Response>();
      let orders = [waiting];
      const timeout = vi.spyOn(globalThis, "setTimeout");
      onTestFinished(() => {
        timeout.mockRestore();
      });
      let signal: AbortSignal | null | undefined;
      const client = new TillApi("", async (_, init) => {
        if (init?.method !== "POST") return Response.json(orders);
        signal = init.signal;
        return reply.promise;
      });
      api.getGuestOrders = client.getGuestOrders.bind(client);
      api.answerGuestJob = client.answerGuestJob.bind(client);
      await signIn(el);
      await settle(el);
      const openReview = async () => {
        pastEarlyPress();
        await userEvent.click(
          strip(el).node!.shadowRoot!.querySelector("[data-order-strip] wt-button")!,
        );
        pastEarlyPress();
        pastEarlyPress();
        return el.shadowRoot!.querySelector("wt-dialog")!;
      };
      let dialog = await openReview();
      await userEvent.click(dialog.querySelector('[data-answer="accept"]')!);
      if (code === "order.changed") {
        expect(signal).toBeInstanceOf(AbortSignal);
        expect(timeout).toHaveBeenCalledWith(expect.any(Function), TABLE_REQUEST_LIMIT_MS);
        await userEvent.keyboard("{Escape}");
        await vi.waitFor(() => expect(dialog.isConnected).toBe(false));
        dialog = await openReview();
        const close = dialog.querySelector('wt-button[slot="cancel"]')!;
        expect(close.textContent).toContain(en["table.submitted_close"]);
        await userEvent.click(close);
        await vi.waitFor(() => expect(dialog.isConnected).toBe(false));
        dialog = await openReview();
      }
      orders = [];
      if (when === "before") await poll(el);
      reply.resolve(Response.json({ error: { code } }, { status: 409 }));
      await settle(el);
      if (when === "after") await poll(el);
      expect(dialog.isConnected).toBe(true);
      expect(dialog.shadowRoot?.textContent).toContain(message);
      expect(dialog.querySelector("[data-answer]")).toBeNull();
      const close = dialog.querySelector('wt-button[slot="cancel"]')!;
      expect(close.textContent).toContain(en["table.submitted_close"]);
      pastEarlyPress();
      pastEarlyPress();
      if (when === "before") emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
      else await userEvent.click(close);
      await vi.waitFor(() => expect(dialog.isConnected).toBe(false));
    },
  );

  it("keeps the table, allergies and total in place while scrolling a long order", async () => {
    const { el, api } = await mountAtPin(vi.fn().mockResolvedValue(withNotices([])));
    const order = { ...waiting, lines: Array(24).fill(waiting.lines[0]) };
    const client = new TillApi("", async () => Response.json([order]));
    api.getGuestOrders = client.getGuestOrders.bind(client);
    await signIn(el);
    await settle(el);
    pastEarlyPress();
    await userEvent.click(
      strip(el).node!.shadowRoot!.querySelector("[data-order-strip] wt-button")!,
    );
    const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
    await dialog.updateComplete;
    const last = dialog.querySelectorAll(".review-line")[23]!;
    const fixed = () =>
      [
        dialog.shadowRoot!.querySelector("h2")!,
        dialog.querySelector(".review-summary")!,
        dialog.querySelector("dl")!,
      ].map((node) => node.getBoundingClientRect().top);
    const area = scrollAreaOf(last);
    const showsMore = () => {
      const edge = area.getBoundingClientRect().bottom;
      return [...dialog.querySelectorAll(".review-line")].some((row) => {
        const { top, height } = row.getBoundingClientRect();
        return edge >= top + height / 4 && edge <= top + (3 * height) / 4;
      });
    };
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    for (const height of [844, 800, 758]) {
      await page.viewport(390, height);
      await vi.waitFor(() => expect(showsMore()).toBe(true));
    }
    const before = fixed();
    area.scrollTop = area.scrollHeight;
    expect(area.scrollTop).toBeGreaterThan(0);
    expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      area.getBoundingClientRect().bottom + 1,
    );
    expect(fixed()).toEqual(before);
  });

  it.each(["accept", "decline"])("shows the quote and guards a press before %s", async (kind) => {
    const { el, api } = await mountAtPin(vi.fn().mockResolvedValue(withNotices([])));
    const answers: unknown[] = [];
    const client = new TillApi("", async (url, init) => {
      if (init?.method !== "POST") return Response.json([waiting]);
      answers.push([String(url), JSON.parse(String(init.body))]);
      if (answers.length === 1) return Response.json({ error: "unknown" }, { status: 500 });
      return new Response(null, { status: 204 });
    });
    api.getGuestOrders = client.getGuestOrders.bind(client);
    api.answerGuestJob = client.answerGuestJob.bind(client);
    await signIn(el);
    await settle(el);
    holdPressClock();
    pastEarlyPress();
    await userEvent.click(
      strip(el).node!.shadowRoot!.querySelector("[data-order-strip] wt-button")!,
    );
    await settle(el);
    const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
    expect(dialog.heading).toBe("Table 12");
    expect(dialog.description).toBe("Garden · 3 guests");
    expect(dialog.descriptionSubtitle).toBe(true);
    expect.soft(dialog.textContent).toContain("Soup (Large)");
    expect
      .soft(dialog.querySelector(".row-more")?.textContent?.trim())
      .toBe("Cream · Bread\u00a0×\u00a02 · Hot");
    const style = (selector: string) => getComputedStyle(dialog.querySelector(selector)!);
    expect.soft(style(".review-summary strong").fontSize).toBe("16px");
    expect.soft(style(".review-line").fontSize).toBe("16px");
    expect.soft(Number(style(".row-qty").fontWeight)).toBeGreaterThanOrEqual(600);
    expect.soft(style("dd").fontSize).toBe("18px");
    for (const word of [
      "39 items sent in 10 minutes",
      "€399.00",
      "Soup",
      "Large",
      "Hot",
      "Cream",
      "This order",
      "€12.50",
    ])
      expect(dialog.textContent).toContain(word);
    expect
      .soft(dialog.querySelector(".review-summary [data-allergy]")?.textContent)
      .toBe("Allergic to: milk");
    expect
      .soft(dialog.querySelector(".review-line [data-allergy]")?.textContent)
      .toBe("Contains: milk");
    const button = dialog.querySelector<HTMLElement>(`[data-answer="${kind}"]`)!;
    pastEarlyPress();
    await userEvent.click(button);
    expect(answers).toEqual([]);
    pastEarlyPress();
    await userEvent.click(button);
    await vi.waitFor(() => expect(dialog.shadowRoot?.textContent).toContain(en["table.error"]));
    expect(answers).toEqual([
      ["/api/tables/garden12/guest-job/answer", { kind, submissionId: "first" }],
    ]);
    expect(dialog.querySelector('[data-answer="accept"]')?.getAttribute("variant")).toBe("primary");
    await userEvent.click(button);
    await vi.waitFor(() =>
      expect(strip(el).node?.shadowRoot?.querySelector("[data-order-strip]") ?? null).toBeNull(),
    );
    expect(answers).toEqual([
      ["/api/tables/garden12/guest-job/answer", { kind, submissionId: "first" }],
      ["/api/tables/garden12/guest-job/answer", { kind, submissionId: "first" }],
    ]);
    expect(el.shadowRoot!.querySelector("wt-dialog")).toBeNull();
  });

  it("follows take-orders changes during the same sign-in", async () => {
    const { el, api } = await mountAtPin(vi.fn().mockResolvedValue(withNotices([])));
    const client = new TillApi("", async () => Response.json([waiting]));
    api.getGuestOrders = client.getGuestOrders.bind(client);
    await signIn(el);
    await settle(el);
    const bar = () => strip(el).node?.shadowRoot?.querySelector("[data-order-strip]");
    expect(bar()).toBeVisible();
    const profile = el as unknown as { capabilities: CapabilityFlag[] };
    const original = profile.capabilities;
    profile.capabilities = original.filter((flag) => flag !== "take-orders");
    await poll(el);
    expect(bar()).toBeNull();
    profile.capabilities = original;
    await poll(el);
    expect(bar()).toBeVisible();
    const refused = new TillApi("", async () =>
      Response.json({ error: { code: "device.forbidden_action" } }, { status: 403 }),
    );
    api.getGuestOrders = refused.getGuestOrders.bind(refused);
    await poll(el);
    expect(bar()).toBeNull();
  });

  it("does not revive an accepted order from a slower poll", async () => {
    const { el, api } = await mountAtPin(vi.fn().mockResolvedValue(withNotices([])));
    const slow = deferred<Response>();
    const client = new TillApi("", async () => Response.json([waiting]));
    api.getGuestOrders = client.getGuestOrders.bind(client);
    api.answerGuestJob = vi.fn(async () => {});
    await signIn(el);
    await settle(el);
    const bar = () => strip(el).node?.shadowRoot?.querySelector("[data-order-strip]");
    pastEarlyPress();
    await userEvent.click(bar()!.querySelector("wt-button")!);
    const delayed = new TillApi("", async () => slow.promise);
    api.getGuestOrders = delayed.getGuestOrders.bind(delayed);
    await poll(el);
    pastEarlyPress();
    pastEarlyPress();
    await userEvent.click(el.shadowRoot!.querySelector('[data-answer="accept"]')!);
    await settle(el);
    expect(bar()).toBeNull();
    slow.resolve(Response.json([waiting]));
    await settle(el);
    expect(bar()).toBeNull();
  });

  it.each([
    [1, "1 item sent in 10 minutes"],
    [0, "1 item in this order"],
  ] as const)("uses the singular with %i earlier dishes", async (dishes, words) => {
    const { el, api } = await mountAtPin(vi.fn().mockResolvedValue(withNotices([])));
    const order = { ...waiting, dishes: dishes ? 40 : 1, previous: { dishes, cents: 0 } };
    const client = new TillApi("", async () => Response.json([order]));
    api.getGuestOrders = client.getGuestOrders.bind(client);
    await signIn(el);
    await settle(el);
    pastEarlyPress();
    await userEvent.click(
      strip(el).node!.shadowRoot!.querySelector("[data-order-strip] wt-button")!,
    );
    expect(el.shadowRoot!.querySelector(".review-summary")?.textContent).toContain(words);
  });

  it("reviews only an alerted order and closes it without opening the next one", async () => {
    const { el, api } = await mountAtPin(vi.fn().mockResolvedValue(withNotices([])));
    const first = waiting;
    const next = { ...first, submissionId: "second", table: "Table 17" };
    let orders = [{ ...first, submissionId: "quiet", table: "Table 9", alert: false }, first, next];
    const client = new TillApi("", async () => Response.json(orders));
    api.getGuestOrders = client.getGuestOrders.bind(client);
    await signIn(el);
    await settle(el);
    const bar = () => strip(el).node?.shadowRoot?.querySelector("[data-order-strip]");
    const review = () => el.shadowRoot!.querySelector("wt-dialog");
    expect(bar()?.textContent).toContain("Garden · Table 12");
    expect(review()).toBeNull();
    pastEarlyPress();
    await userEvent.click(bar()!.querySelector("wt-button")!);
    await settle(el);
    expect(review()?.heading).toBe("Table 12");
    orders = [next];
    await poll(el);
    expect(review()).toBeNull();
    expect(bar()?.textContent).toContain("Table 17");
  });

  it("keeps only table labels at PIN and drops answered orders and signed-out details", async () => {
    const order = { submissionId: "first", table: "Garden", alert: true, cents: 1200 };
    const { el, api } = await mountAtPin(
      vi.fn().mockResolvedValue({ ...withNotices([]), waitingTables: ["Garden"] }),
    );
    let orders = [order];
    const requests: string[] = [];
    const client = new TillApi("", async (url, init) => {
      requests.push(`${init?.method} ${String(url)}`);
      return Response.json(orders);
    });
    api.getGuestOrders = client.getGuestOrders.bind(client);
    await settle(el);
    const state = (
      el as unknown as {
        guestOrderFlow: { waitingTables: string[]; jobs(): { orders: unknown[] } };
      }
    ).guestOrderFlow;
    await poll(el);
    expect(state.waitingTables).toEqual(["Garden"]);
    expect(requests).toEqual([]);
    await signIn(el);
    await settle(el);
    expect(state.waitingTables).toEqual([]);
    expect(state.jobs().orders).toEqual([order]);
    expect(requests).toEqual(["GET /api/tables/guest-orders"]);
    orders = [];
    await poll(el);
    expect(state.jobs().orders).toEqual([]);
    orders = [order];
    await poll(el);
    expect(state.jobs().orders).toEqual([order]);
    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await settle(el);
    expect(state.jobs().orders).toEqual([]);
  });

  it("refreshes the locked table label on wake before the next poll", async () => {
    const read = vi.fn().mockResolvedValue(withNotices([]));
    const { el } = await mountAtPin(read);
    await poll(el);
    read.mockResolvedValue({ ...withNotices([]), waitingTables: ["Table 12"] });
    document.dispatchEvent(new Event("visibilitychange"));
    await settle(el);
    const lock = el.shadowRoot!.querySelector("till-lock-screen")!;
    expect(
      lock.shadowRoot!.querySelector("till-notice-strip")?.shadowRoot?.textContent ?? "",
    ).toContain("Table 12 is waiting");
  });

  it("picks up a widened alert on reconnect and clears an answered order on wake", async () => {
    const live = liveReadFixture();
    let orders = [{ ...waiting, alert: false }];
    const client = new TillApi("", async () => Response.json(orders));
    const { el } = await mountEquipmentApp({
      getDeviceEquipment: vi.fn().mockResolvedValue(withNotices([])),
      readLiveEvents: live.read,
      getGuestOrders: client.getGuestOrders.bind(client),
    });
    await signIn(el);
    await settle(el);
    live.event("ready");
    await settle(el);
    const bar = () => strip(el).node?.shadowRoot?.textContent ?? "";
    expect(bar()).not.toContain("Garden · Table 12");
    const previous = live.reads.at(-1)!;
    previous.end();
    await vi.waitFor(() => expect(live.reads.at(-1)).not.toBe(previous), { timeout: 3000 });
    orders = [waiting];
    live.event("ready");
    await settle(el);
    expect(bar()).toContain("Garden · Table 12");
    orders = [];
    document.dispatchEvent(new Event("visibilitychange"));
    await settle(el);
    expect(bar()).not.toContain("Garden · Table 12");
  });

  it("refreshes equipment on guest orders before and after sign-in between polls", async () => {
    const live = liveReadFixture();
    const getDeviceEquipment = vi.fn().mockResolvedValue(withNotices([]));
    const { el } = await mountEquipmentApp({ getDeviceEquipment, readLiveEvents: live.read });
    await vi.waitFor(() => expect(live.reads.length).toBeGreaterThan(0));
    live.event("ready");
    await settle(el);
    const checkChange = async () => {
      getDeviceEquipment.mockClear();
      live.event("change", JSON.stringify([{ type: "guest_table_orders" }]));
      await settle(el);
      expect(getDeviceEquipment).toHaveBeenCalledTimes(1);
    };
    await checkChange();
    expect(live.reads.at(-1)!.types).toContain("guest_table_orders");
    await signIn(el);
    await settle(el);
    await checkChange();
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(2);
  });

  it("keeps the notices the sign-in read brings", async () => {
    const getDeviceEquipment = vi.fn().mockResolvedValue(withNotices([A]));
    const { el } = await mountEquipmentApp({ getDeviceEquipment });
    await signIn(el);
    await vi.waitFor(() => expect(seen(el).staffNotices).toEqual([A]));
  });

  it("lets a later-sent read win over an earlier one that answers late", async () => {
    const signInRead = held<DeviceEquipmentRead>();
    const getDeviceEquipment = vi
      .fn()
      .mockReturnValueOnce(signInRead.promise)
      .mockResolvedValue(withNotices([B]));
    const { el } = await mountEquipmentApp({ getDeviceEquipment });
    await signIn(el);
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(2);
    expect(seen(el).staffNotices).toEqual([B]);
    signInRead.resolve(withNotices([A]));
    await settle(el);
    expect(seen(el).staffNotices).toEqual([B]);
  });

  it("takes the poll's notices even when an equipment change overtook its equipment", async () => {
    const put = held<DeviceEquipment>();
    const setDeviceEquipment = vi.fn().mockReturnValue(put.promise);
    const getDeviceEquipment = vi.fn().mockResolvedValue(NFC_EQUIPMENT);
    const { el } = await mountEquipmentApp({ getDeviceEquipment, setDeviceEquipment });
    await signIn(el);
    await vi.waitFor(() => expect(seen(el).deviceEquipment).toBe(NFC_EQUIPMENT));
    await openEquipment(el);
    const change: EquipmentChange = { role: "receipt", selection: "default", via: "list" };
    emit(el.shadowRoot!.querySelector("till-equipment-dialog")!, "equipment-change", change);
    await vi.waitFor(() => expect(setDeviceEquipment).toHaveBeenCalledTimes(1));
    const polled = withNotices([A]);
    getDeviceEquipment.mockResolvedValue(polled);
    await poll(el);
    expect(seen(el).staffNotices).toEqual([A]);
    expect(seen(el).deviceEquipment).toBe(NFC_EQUIPMENT);
    put.resolve(NFC_EQUIPMENT);
    await settle(el);
  });

  it("changes nothing on a failed read", async () => {
    const getDeviceEquipment = vi
      .fn()
      .mockResolvedValueOnce(withNotices([A]))
      .mockRejectedValue(new TypeError("offline"));
    const { el } = await mountEquipmentApp({ getDeviceEquipment });
    await signIn(el);
    await vi.waitFor(() => expect(seen(el).staffNotices).toEqual([A]));
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(2);
    expect(seen(el).staffNotices).toEqual([A]);
  });

  it("clears them on logging out and drops an answer sent in the old session", async () => {
    const pollRead = held<DeviceEquipmentRead>();
    const getDeviceEquipment = vi
      .fn()
      .mockResolvedValueOnce(withNotices([A]))
      .mockReturnValueOnce(pollRead.promise);
    const { el } = await mountEquipmentApp({ getDeviceEquipment });
    await signIn(el);
    await vi.waitFor(() => expect(seen(el).staffNotices).toEqual([A]));
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(2);
    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull());
    expect(seen(el).staffNotices).toEqual([]);
    pollRead.resolve(withNotices([B]));
    await settle(el);
    expect(seen(el).staffNotices).toEqual([]);
  });

  // A pin: a kitchen display never signs in, so it never starts the equipment reads.
  it("never reads them on a kitchen display", async () => {
    const getDeviceEquipment = vi.fn().mockResolvedValue(withNotices([A]));
    const { el, api } = await mountEquipmentAppAsKitchen(getDeviceEquipment);
    await vi.waitFor(() => expect(api.getDeviceStationScreen).toHaveBeenCalled());
    vi.advanceTimersByTime(30_000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(getDeviceEquipment).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-shell")).not.toBeNull());
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("till-notice-strip")).toBeNull();
  });
});

describe("a poll beside an open order", () => {
  beforeEach(() => {
    resetAllergyFixture();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanupWidgets();
  });

  it.each([
    ["till", 1280, "[data-bill-switcher]", "order column"],
    ["till", 1280, "[data-table-menu]", "order column"],
    ["till", 1024, "[data-bill-switcher]", "order column"],
    ["phone-portrait", 390, "[data-bill-switcher]", "bottom sheet"],
  ] as const)(
    "keeps %s %i px %s open in %s mode when a paper-out notice arrives",
    async (formFactor, width, selector, placement) => {
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      onTestFinished(() => page.viewport(viewport.width, viewport.height));
      await page.viewport(width, 800);
      const paperOut: StaffNotice = {
        owner: "office-invoices",
        key: "back-office:held",
        code: "invoice_delivery.office_print",
        severity: "warning",
        params: { printer: "Back office", reason: "held", hold: "paper_out" },
      };
      const getDeviceEquipment = vi.fn().mockResolvedValue(withNotices([]));
      const { el } = await mountOrderApp(
        {
          getDeviceEquipment,
          getPartyBills: async () => [tabBill, checkBill],
          getTill: vi.fn().mockResolvedValue(orderTill("pos")),
          getDeviceIdentity: vi.fn().mockResolvedValue(TILL_IDENTITY),
        },
        undefined,
        undefined,
        formFactor === "phone-portrait",
      );
      const order = await openOrderTable(el);
      if (formFactor === "phone-portrait") await leaveMenuSheet(order);
      const menu = order.shadowRoot!.querySelector<HTMLElement>(selector)!;
      const trigger = menu.shadowRoot!.querySelector("button")!;
      await userEvent.click(trigger);
      const popup = menu.shadowRoot!.querySelector("[popover]")!;
      expect(popup.matches(":popover-open")).toBe(true);
      getDeviceEquipment.mockResolvedValue(withNotices([paperOut]));
      await poll(el);
      expect(strip(el).words).toContain("Back office");
      const notice = strip(el).drawn!;
      expect(popup.matches(":popover-open")).toBe(true);
      const sheet = actionSheetPart(popup, "sheet");
      await slidIn(sheet);
      const panel = sheet.getBoundingClientRect();
      if (placement === "order column") {
        const pane = order.shadowRoot!.querySelector("[data-draft-pane]")!.getBoundingClientRect();
        expect(panel.left).toBeCloseTo(pane.left);
        expect(panel.right).toBeCloseTo(pane.right);
        expect(panel.bottom).toBeCloseTo(innerHeight);
      } else expect(panel).toMatchObject({ left: 0, right: width });
      expect(trigger.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        notice.getBoundingClientRect().bottom,
      );
    },
  );

  it("brings changed notices and leaves the order screen and its draft line in place", async () => {
    const getDeviceEquipment = vi
      .fn()
      .mockResolvedValueOnce(withNotices([A]))
      .mockResolvedValue(withNotices([B]));
    const { el } = await mountOrderApp({ getDeviceEquipment });
    const order = await openOrderTable(el);
    await addDish(el);
    const lines = draft(el).lines;
    expect(lines).toHaveLength(1);
    await vi.waitFor(() => expect(seen(el).staffNotices).toEqual([A]));
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(2);
    expect(seen(el).staffNotices).toEqual([B]);
    expect(orderScreen(el)).toBe(order);
    expect(draft(el).lines).toEqual(lines);
  });
});

const DISK: StaffNotice = {
  owner: "box",
  key: "storage.disk_full",
  code: "storage.disk_full",
  severity: "error",
  params: {},
};
const CLOCK: StaffNotice = {
  owner: "fiscal-verifactu",
  key: "clock.unusable",
  code: "clock.unusable",
  severity: "error",
  params: {},
};
const TILL_IDENTITY = { deviceId: "till-1", name: "Bar till", formFactor: "pos" };

/** The strip `till-shell` holds in its light DOM, and the words it draws. */
function strip(el: TillApp) {
  const node = el.shadowRoot!.querySelector("till-shell > till-notice-strip");
  const drawn = node?.shadowRoot?.querySelector("[data-notice-strip]") ?? null;
  return { node, drawn, words: (drawn?.textContent ?? "").replace(/\s+/g, " ").trim() };
}

describe("the staff notice strip on a signed-in till or handheld", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] }));
  afterEach(() => {
    vi.useRealTimers();
    cleanupWidgets();
  });

  it("uses the existing manual opening action from a drawer expiry notice", async () => {
    const expired: StaffNotice = {
      owner: "drawers",
      key: "expired:one",
      code: "print_job.drawer_expired",
      severity: "warning",
      params: {},
    };
    let opened = false;
    const openDrawer = vi.fn(async () => {
      opened = true;
    });
    const { el } = await mountEquipmentApp({
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "open-cash-drawer"] }),
      getDeviceEquipment: vi.fn(async () => withDrawerNotices(opened ? [] : [expired])),
      openDrawer,
    });
    await signIn(el);
    await vi.waitFor(() => expect(strip(el).words).toContain("Drawer didn’t open"));
    await userEvent.click(strip(el).drawn!.querySelector<HTMLElement>("[data-open-drawer]")!);
    await vi.waitFor(() => expect(openDrawer).toHaveBeenCalledWith());
    expect(openDrawer).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(strip(el).drawn).toBeNull());
  });

  it.each([false, true, "storage.disk_full"])(
    "keeps a shown unconfirmed-change warning while opening the drawer (refused: %s)",
    async (refused) => {
      const openDrawer = refused
        ? vi.fn().mockRejectedValue({
            code: typeof refused === "string" ? refused : "drawer.not_attached",
          })
        : vi.fn().mockResolvedValue(undefined);
      const { el } = await mountEquipmentApp({
        getTill: vi
          .fn()
          .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "open-cash-drawer"] }),
        getDeviceEquipment: vi.fn().mockResolvedValue(
          withDrawerNotices([
            {
              owner: "drawers",
              key: "one",
              code: "print_job.drawer_expired",
              severity: "warning",
              params: {},
            },
          ]),
        ),
        openDrawer,
      });
      await signIn(el);
      Object.assign(el, {
        errorKey: { lateChange: { lineName: "Fish", tableLabel: "4", unanswered: true } },
      });
      await el.updateComplete;
      const before = el.shadowRoot!.querySelector('[role="alert"]')!.textContent;
      expect(before).toContain("Fish");
      await userEvent.click(strip(el).drawn!.querySelector<HTMLElement>("[data-open-drawer]")!);
      await vi.waitFor(() => expect(openDrawer).toHaveBeenCalledOnce());
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector('[role="alert"]')?.textContent).toContain(before);
      if (refused === "storage.disk_full")
        expect(el.shadowRoot!.querySelector('[role="alert"]')?.textContent).toContain(
          codeMessage(refused),
        );
    },
  );

  it("does not send another opening while the drawer notice request is in flight", async () => {
    const opening = held<void>();
    const openDrawer = vi.fn(() => opening.promise);
    const { el } = await mountEquipmentApp({
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "open-cash-drawer"] }),
      getDeviceEquipment: vi.fn().mockResolvedValue(
        withDrawerNotices([
          {
            owner: "drawers",
            key: "one",
            code: "print_job.drawer_expired",
            severity: "warning",
            params: {},
          },
        ]),
      ),
      openDrawer,
    });
    await signIn(el);
    await vi.waitFor(() => expect(strip(el).drawn).not.toBeNull());
    const button = strip(el).drawn!.querySelector<HTMLElement>("[data-open-drawer]")!;
    await userEvent.click(button);
    await el.updateComplete;
    expect(
      button.hasAttribute("disabled") || (button as unknown as { disabled: boolean }).disabled,
    ).toBe(true);
    emit(strip(el).node!, "till-open-drawer");
    expect(openDrawer).toHaveBeenCalledTimes(1);
    opening.resolve();
    await vi.waitFor(() =>
      expect((button as unknown as { disabled: boolean }).disabled).toBe(false),
    );
  });

  it("keeps a drawer expiry visible without an action on a profile that cannot open it", async () => {
    const { el } = await mountEquipmentApp({
      getDeviceEquipment: vi.fn().mockResolvedValue({
        ...withNotices([
          {
            owner: "drawers",
            key: "one",
            code: "print_job.drawer_expired",
            severity: "warning",
            params: {},
          },
        ]),
        opensDrawer: false,
      }),
    });
    await signIn(el);
    await vi.waitFor(() => expect(strip(el).words).toContain("Drawer didn’t open"));
    expect(strip(el).drawn!.querySelector("[data-open-drawer]")).toBeNull();
  });

  it("keeps a drawer expiry visible without an action on a device that has no drawer it may open", async () => {
    const { el } = await mountEquipmentApp({
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "open-cash-drawer"] }),
      getDeviceEquipment: vi.fn().mockResolvedValue({
        ...withNotices([
          {
            owner: "drawers",
            key: "one",
            code: "print_job.drawer_expired",
            severity: "warning",
            params: {},
          },
        ]),
        opensDrawer: false,
      }),
    });
    await signIn(el);
    await vi.waitFor(() => expect(strip(el).words).toContain("Drawer didn’t open"));
    expect(strip(el).drawn!.querySelector("[data-open-drawer]")).toBeNull();
  });

  it("offers Open drawer once a poll says the device may open one, though the till started without the permission", async () => {
    const expired: StaffNotice = {
      owner: "drawers",
      key: "one",
      code: "print_job.drawer_expired",
      severity: "warning",
      params: {},
    };
    const getDeviceEquipment = vi
      .fn()
      .mockResolvedValue({ ...withNotices([expired]), opensDrawer: false });
    const { el } = await mountEquipmentApp({ getDeviceEquipment });
    await signIn(el);
    await vi.waitFor(() => expect(strip(el).words).toContain("Drawer didn’t open"));
    expect((el as unknown as { capabilities: string[] }).capabilities).not.toContain(
      "open-cash-drawer",
    );
    expect(strip(el).drawn!.querySelector("[data-open-drawer]")).toBeNull();

    getDeviceEquipment.mockResolvedValue(withDrawerNotices([expired]));
    await poll(el);

    await vi.waitFor(() =>
      expect(strip(el).drawn!.querySelector("[data-open-drawer]")).not.toBeNull(),
    );
  });

  it("withdraws Open drawer once a poll says the device may no longer open one", async () => {
    const expired: StaffNotice = {
      owner: "drawers",
      key: "one",
      code: "print_job.drawer_expired",
      severity: "warning",
      params: {},
    };
    const getDeviceEquipment = vi.fn().mockResolvedValue(withDrawerNotices([expired]));
    const { el } = await mountEquipmentApp({
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "open-cash-drawer"] }),
      getDeviceEquipment,
    });
    await signIn(el);
    await vi.waitFor(() =>
      expect(strip(el).drawn!.querySelector("[data-open-drawer]")).not.toBeNull(),
    );

    getDeviceEquipment.mockResolvedValue({ ...withNotices([expired]), opensDrawer: false });
    await poll(el);

    await vi.waitFor(() => expect(strip(el).drawn!.querySelector("[data-open-drawer]")).toBeNull());
    expect(strip(el).words).toContain("Drawer didn’t open");
  });

  it("offers the existing supervisor override when the drawer notice action is refused", async () => {
    const openDrawer = vi
      .fn()
      .mockRejectedValueOnce({ code: "authorization.not_permitted" })
      .mockResolvedValueOnce(undefined);
    const { el } = await mountEquipmentApp({
      getTill: vi
        .fn()
        .mockResolvedValue({ ...till, capabilities: [...till.capabilities, "open-cash-drawer"] }),
      getDeviceEquipment: vi.fn().mockResolvedValue(
        withDrawerNotices([
          {
            owner: "drawers",
            key: "one",
            code: "print_job.drawer_expired",
            severity: "warning",
            params: {},
          },
        ]),
      ),
      openDrawer,
      listDrawerAuthorizers: vi
        .fn()
        .mockResolvedValue([{ personId: "supervisor", displayName: "Supervisor" }]),
    });
    await signIn(el);
    await vi.waitFor(() => expect(strip(el).words).toContain("Drawer didn’t open"));
    await userEvent.click(strip(el).drawn!.querySelector<HTMLElement>("[data-open-drawer]")!);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-supervisor-override-dialog")).not.toBeNull(),
    );
    emit(el.shadowRoot!.querySelector("till-supervisor-override-dialog")!, "override-confirm", {
      personId: "supervisor",
      pin: "4321",
    });
    await vi.waitFor(() =>
      expect(openDrawer).toHaveBeenNthCalledWith(2, { personId: "supervisor", pin: "4321" }),
    );
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-supervisor-override-dialog")).toBeNull(),
    );
  });

  it("covers a signed-in till with the disk warning until space is freed", async () => {
    const getDeviceEquipment = vi.fn().mockResolvedValue(withNotices([DISK]));
    const { el } = await mountEquipmentApp({ getDeviceEquipment });
    await signIn(el);
    const modal = () =>
      el.shadowRoot!.querySelector("wt-stop-screen")?.shadowRoot?.querySelector("dialog:modal");
    await vi.waitFor(() => expect(modal()).toBeTruthy());
    expect(modal()!.querySelector("h2")?.textContent).toBe("Disk full");
    expect(modal()!.querySelector(".description")?.textContent).toBe("Waitron cannot operate.");
    getDeviceEquipment.mockResolvedValue(withNotices([]));
    await poll(el);
    expect(modal()).toBeUndefined();
    expect(el.shadowRoot!.querySelector("till-shell")).not.toBeNull();
  });

  it.each([true, false])("names what is off in safe mode (at PIN %s)", async (pin) => {
    const notice: StaffNotice = {
      owner: "box-mode",
      key: "box.safe_mode",
      code: "box.safe_mode",
      severity: "warning",
      params: { parts: "payments,bookings,orders,cloud" },
    };
    const getDeviceEquipment = vi.fn().mockResolvedValue(withNotices([notice]));
    const { el } = pin
      ? await mountAtPin(getDeviceEquipment)
      : await mountEquipmentApp({ getDeviceEquipment });
    if (pin) await poll(el);
    else await signIn(el);
    const line = () =>
      pin
        ? el
            .shadowRoot!.querySelector("till-lock-screen")
            ?.shadowRoot?.querySelector("[data-notice-tone]")
        : strip(el).drawn;
    await vi.waitFor(() =>
      expect(line()?.textContent?.replace(/\s+/g, " ").trim()).toContain(
        "Safe mode · No card readers, bookings or online orders",
      ),
    );
    expect(line()!.querySelector("wt-button")).toBeNull();
    for (const [parts, message] of [
      ["bookings,orders,cloud", "No bookings or online orders"],
      ["cloud", "No Waitron Cloud"],
    ] as const) {
      getDeviceEquipment.mockResolvedValue(withNotices([{ ...notice, params: { parts } }]));
      await poll(el);
      await vi.waitFor(() => expect(line()?.textContent).toContain(message));
    }
    getDeviceEquipment.mockResolvedValue(withNotices([]));
    await poll(el);
    expect(line()).toBeNull();
  });

  it("shows a till's red notice under its top bar", async () => {
    const { el } = await mountEquipmentApp({
      getDeviceIdentity: vi.fn().mockResolvedValue(TILL_IDENTITY),
      getDeviceEquipment: vi.fn().mockResolvedValue(withNotices([DISK])),
    });
    await signIn(el);
    await vi.waitFor(() => expect(strip(el).drawn).not.toBeNull());
    expect((strip(el).node as unknown as { notices: StaffNotice[] }).notices).toEqual([DISK]);
    expect(strip(el).words).toContain(en["staff_notice.storage.disk_full"]);
  });

  it("shows the first of two reds, in the server's order, and +1", async () => {
    const { el } = await mountEquipmentApp({
      getDeviceIdentity: vi.fn().mockResolvedValue(TILL_IDENTITY),
      getDeviceEquipment: vi.fn().mockResolvedValue(withNotices([DISK, CLOCK])),
    });
    await signIn(el);
    await vi.waitFor(() => expect(strip(el).drawn).not.toBeNull());
    expect(strip(el).words).toContain(en["staff_notice.storage.disk_full"]);
    expect(strip(el).words).not.toContain(en["staff_notice.clock.unusable"]);
    expect(strip(el).drawn!.querySelector("[data-notice-more] [aria-hidden]")!.textContent).toBe(
      "+1",
    );
  });

  it("shows it on a handheld too", async () => {
    const { el } = await mountEquipmentApp(
      {
        getDeviceIdentity: vi
          .fn()
          .mockResolvedValue({ deviceId: "h1", name: "Handheld", formFactor: "pos" }),
        getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "pos" }),
        getDeviceEquipment: vi.fn().mockResolvedValue(withNotices([DISK])),
      },
      undefined,
      true,
    );
    await signIn(el);
    expect(el.shadowRoot!.querySelector("till-shell")!.formFactor).toBe("phone-portrait");
    await vi.waitFor(() => expect(strip(el).drawn).not.toBeNull());
    expect(strip(el).words).toContain(en["staff_notice.storage.disk_full"]);
  });

  it("draws nothing once a read brings no notices", async () => {
    const getDeviceEquipment = vi
      .fn()
      .mockResolvedValueOnce(withNotices([DISK]))
      .mockResolvedValue(withNotices([]));
    const { el } = await mountEquipmentApp({
      getDeviceIdentity: vi.fn().mockResolvedValue(TILL_IDENTITY),
      getDeviceEquipment,
    });
    await signIn(el);
    await vi.waitFor(() => expect(strip(el).drawn).not.toBeNull());
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(2);
    expect(strip(el).node).not.toBeNull();
    expect(strip(el).drawn).toBeNull();
  });

  it("words the notice in Spanish for a Spanish speaker", async () => {
    const before = currentLocale();
    try {
      const { el } = await mountEquipmentApp({
        getDeviceIdentity: vi.fn().mockResolvedValue(TILL_IDENTITY),
        getDeviceEquipment: vi.fn().mockResolvedValue(withNotices([DISK])),
      });
      await signIn(el, "es-ES");
      await vi.waitFor(() =>
        expect(strip(el).words).toContain(es["staff_notice.storage.disk_full"]),
      );
    } finally {
      setLocale(before);
    }
  });
});

describe("the open notice list beside an open order", () => {
  beforeEach(resetBillPayDrafts);
  afterEach(cleanupWidgets);

  it("pushes the order screen down rather than covering it", async () => {
    const api = stubApi({
      getDeviceEquipment: vi.fn().mockResolvedValue(withNotices([DISK, CLOCK])),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    const order = await openTable(el);
    await vi.waitFor(() => expect(strip(el).drawn).not.toBeNull());
    const button = strip(el).drawn!.querySelector<HTMLButtonElement>("button")!;
    button.click();
    await (strip(el).node as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    await el.updateComplete;
    const list = strip(el).drawn!.querySelector("[data-notice-list]")!;
    expect(list).not.toBeNull();
    expect(list.querySelectorAll("li")).toHaveLength(1);
    expect(order).toBe(tableOrder(el));
    const listBox = list.getBoundingClientRect();
    expect(listBox.height).toBeGreaterThan(0);
    // Order opens scrolled so the order's top meets the top of the area it scrolls in, which puts
    // the screen's own top above the list, out of view; what shows starts where both are showing.
    const shownTop = Math.max(
      order.getBoundingClientRect().top,
      scrollAreaOf(order).getBoundingClientRect().top,
    );
    expect(shownTop).toBeGreaterThanOrEqual(listBox.bottom);
  });
});

const UNCONFIRMED: StaffNotice = {
  owner: "box-clock",
  key: "clock.unconfirmed",
  code: "clock.unconfirmed",
  severity: "error",
  params: { agreed: 1, cause: "start" },
};

function clockLine(el: TillApp): string | null {
  const line = el
    .shadowRoot!.querySelector("till-lock-screen")
    ?.shadowRoot?.querySelector("[data-clock-notice]");
  return line === null || line === undefined ? null : line.textContent!.replace(/\s+/g, " ").trim();
}

/** Mounted, with the device proved: its identity names the PIN screen's heading. */
async function mountAtPin(getDeviceEquipment: ReturnType<typeof vi.fn>) {
  const mounted = await mountEquipmentApp({ getDeviceEquipment });
  await vi.waitFor(() =>
    expect(
      mounted.el.shadowRoot!.querySelector("till-lock-screen")!.shadowRoot!.textContent,
    ).toContain("Terrace handheld"),
  );
  return mounted;
}

describe("a till or handheld at the PIN screen", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] }));
  afterEach(() => {
    vi.useRealTimers();
    cleanupWidgets();
  });

  it("reads its equipment every 15 s, so the server hears its clock with nobody signed in", async () => {
    const getDeviceEquipment = vi.fn().mockResolvedValue(withNotices([]));
    const { el } = await mountAtPin(getDeviceEquipment);
    await settle(el);
    expect(getDeviceEquipment).not.toHaveBeenCalled();
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(1);
    expect(getDeviceEquipment).toHaveBeenLastCalledWith({ signal: expect.any(AbortSignal) });
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(2);
  });

  it("reads once a tick after sign-in, and again from the PIN screen after sign-out", async () => {
    const getDeviceEquipment = vi.fn().mockResolvedValue(withNotices([]));
    const { el } = await mountAtPin(getDeviceEquipment);
    await signIn(el);
    await vi.waitFor(() => expect(getDeviceEquipment).toHaveBeenCalledTimes(1));
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(2);
    emit(el.shadowRoot!.querySelector("till-shell")!, "logout");
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull());
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(3);
  });

  it("stops reading once the device is no longer proved", async () => {
    const getDeviceEquipment = vi.fn().mockRejectedValue({ code: "device.unauthorized" });
    const { el } = await mountAtPin(getDeviceEquipment);
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(1);
    await poll(el);
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(1);
  });

  it("shows the waiting line with its count, and drops it once a read answers without it", async () => {
    const getDeviceEquipment = vi.fn().mockResolvedValue(withNotices([UNCONFIRMED]));
    const { el } = await mountAtPin(getDeviceEquipment);
    expect(clockLine(el)).toBeNull();
    await poll(el);
    expect(clockLine(el)).toBe(
      "Payments wait: the box is waiting for devices to connect and agree with its time (1 of 2 so far)",
    );
    getDeviceEquipment.mockResolvedValue(withNotices([]));
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(2);
    expect(clockLine(el)).toBeNull();
  });

  it("drops the waiting line once the device is refused, and reads no more", async () => {
    const getDeviceEquipment = vi.fn().mockResolvedValue(withNotices([UNCONFIRMED]));
    const { el } = await mountAtPin(getDeviceEquipment);
    await poll(el);
    expect(clockLine(el)).toContain("(1 of 2 so far)");
    getDeviceEquipment.mockRejectedValue({ code: "device.unauthorized" });
    await poll(el);
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(2);
    expect(clockLine(el)).toBeNull();
  });

  it("shows no line for a waiting notice that is not well formed", async () => {
    const noKey = { ...UNCONFIRMED, key: 7 } as unknown as StaffNotice;
    const getDeviceEquipment = vi.fn().mockResolvedValue(withNotices([noKey]));
    const { el } = await mountAtPin(getDeviceEquipment);
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(1);
    expect(clockLine(el)).toBeNull();
  });

  it("keeps the waiting line while a read names the box's clock unavailable", async () => {
    const getDeviceEquipment = vi.fn().mockResolvedValue(withNotices([UNCONFIRMED]));
    const { el } = await mountAtPin(getDeviceEquipment);
    await poll(el);
    expect(clockLine(el)).toContain("(1 of 2 so far)");
    getDeviceEquipment.mockResolvedValue({
      ...withNotices([]),
      noticesUnavailable: ["box-clock"],
    });
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(2);
    expect(clockLine(el)).toContain("(1 of 2 so far)");
  });

  it("shows no line for a waiting notice from anyone but the box's clock", async () => {
    const getDeviceEquipment = vi
      .fn()
      .mockResolvedValue(withNotices([{ ...UNCONFIRMED, owner: "fiscal-verifactu" }]));
    const { el } = await mountAtPin(getDeviceEquipment);
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(1);
    expect(clockLine(el)).toBeNull();
  });

  it.each(["en-GB", "es-ES"])(
    "shows the storage stop before sign-in in %s and clears it on recovery",
    async (locale) => {
      const previous = currentLocale();
      setLocale(locale);
      try {
        const getDeviceEquipment = vi.fn().mockResolvedValue(withNotices([DISK, UNCONFIRMED]));
        const { el } = await mountAtPin(getDeviceEquipment);
        setLocale(locale);
        await poll(el);
        const storageLine = () =>
          el
            .shadowRoot!.querySelector("till-lock-screen")!
            .shadowRoot!.querySelector("[data-storage-notice]")
            ?.textContent?.replace(/\s+/g, " ")
            .trim();
        const words = locale === "es-ES" ? es : en;
        const stop = () => el.shadowRoot!.querySelector("wt-stop-screen");
        expect(stop()?.shadowRoot?.querySelector("dialog:modal")).toBeTruthy();
        expect(stop()?.heading).toBe(words["disk_stop.heading"]);
        expect(stop()?.description).toBe(words["disk_stop.description"]);
        expect(stop()?.textContent?.trim()).toBe(words["staff_notice.tell_manager"]);
        expect(storageLine()).toBe(
          `${words["staff_notice.storage.disk_full"]} · ${words["staff_notice.tell_manager"]}`,
        );
        expect(clockLine(el)).not.toBeNull();
        getDeviceEquipment.mockResolvedValue({
          ...withNotices([UNCONFIRMED]),
          noticesUnavailable: ["box"],
        });
        await poll(el);
        expect(storageLine()).toContain(words["staff_notice.storage.disk_full"]);
        getDeviceEquipment.mockResolvedValue(withNotices([UNCONFIRMED]));
        await poll(el);
        expect(storageLine()).toBeUndefined();
        expect(stop()).toBeNull();
        expect(clockLine(el)).not.toBeNull();
        expect(getDeviceEquipment).toHaveBeenCalledTimes(3);
      } finally {
        setLocale(previous);
      }
    },
  );

  it("shows the low-space warning from the existing PIN poll", async () => {
    const getDeviceEquipment = vi.fn().mockResolvedValue(
      withNotices([
        {
          ...DISK,
          key: "storage.space_low",
          code: "storage.space_low",
          severity: "warning",
        },
      ]),
    );
    const { el } = await mountAtPin(getDeviceEquipment);
    await poll(el);
    expect(
      el
        .shadowRoot!.querySelector("till-lock-screen")!
        .shadowRoot!.querySelector("[data-storage-notice]")!.textContent,
    ).toContain(en["staff_notice.storage.space_low"]);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(1);
  });

  it("says at the PIN screen that the restaurant sells elsewhere, below the disk and clock lines", async () => {
    const elsewhere: StaffNotice = {
      owner: "box-cloud",
      key: "venue.sells_elsewhere",
      code: "venue.sells_elsewhere",
      severity: "warning",
      params: {},
    };
    const low = { ...DISK, key: "low", code: "storage.space_low", severity: "warning" } as const;
    const getDeviceEquipment = vi
      .fn()
      .mockResolvedValue(withNotices([UNCONFIRMED, low, elsewhere]));
    const { el } = await mountAtPin(getDeviceEquipment);
    await poll(el);
    const lines = () =>
      [
        ...el
          .shadowRoot!.querySelector("till-lock-screen")!
          .shadowRoot!.querySelectorAll<HTMLElement>("[data-notice-tone]"),
      ].map((line) => [line.dataset.noticeTone, line.querySelector(".main")!.textContent!.trim()]);
    expect(lines()).toEqual([
      ["warning", en["staff_notice.storage.space_low"]],
      ["error", en["staff_notice.clock.unconfirmed"].replace("{agreed}", "1")],
      ["warning", "This restaurant now sells on another box"],
    ]);
    getDeviceEquipment.mockResolvedValue(withNotices([]));
    await poll(el);
    expect(lines()).toEqual([]);
    getDeviceEquipment.mockResolvedValue(withNotices([{ ...elsewhere, owner: "fiscal" }]));
    await poll(el);
    expect(lines()).toEqual([]);
  });

  it("shows no non-storage or non-start notice at the PIN screen", async () => {
    const getDeviceEquipment = vi
      .fn()
      .mockResolvedValue(withNotices([CLOCK, { ...DISK, owner: "fiscal" }]));
    const { el } = await mountAtPin(getDeviceEquipment);
    await poll(el);
    expect(getDeviceEquipment).toHaveBeenCalledTimes(1);
    expect(clockLine(el)).toBeNull();
    expect(seen(el).staffNotices).toEqual([]);
    expect(
      el
        .shadowRoot!.querySelector("till-lock-screen")!
        .shadowRoot!.querySelector("[data-storage-notice]"),
    ).toBeNull();
  });
});

const pausedDialog = (el: TillApp) => el.shadowRoot!.querySelector("till-payments-paused-dialog");
const pausedWords = (el: TillApp) => {
  const root = pausedDialog(el)?.shadowRoot;
  const heading = root?.querySelector("wt-dialog")?.shadowRoot?.querySelector("h2");
  return `${heading?.textContent ?? ""} ${root?.textContent ?? ""}`.replace(/\s+/g, " ").trim();
};
const billPayDialog = (el: TillApp) => el.shadowRoot!.querySelector("till-bill-pay-dialog");
const lunch = {
  id: "meal",
  menuItemId: "offer-meal",
  menuId: "cat-default",
  name: "Lunch",
  pricingUnit: "each" as const,
  unitPrice: "30.00",
  category: null,
  allergens: null,
};

const waitingRow: CounterWaitingOrder = {
  id: "",
  items: [],
  orderNumber: 7,
  label: null,
  status: "placed",
  total: "12.50",
  openedAt: "2026-11-10T10:00:00Z",
  settledAt: null,
  readyAt: null,
  zoneId: "zone-counter",
  collectedAt: null,
  serviceMode: "ticket_then_pay",
  counts: { ordered: 1, unsent: 0, held: 0, waiting: 1, ready: 0 },
  canHandOver: false,
  movableDishes: [],
};

describe("a payment started while a notice pauses payments", () => {
  beforeEach(resetBillPayDrafts);
  afterEach(() => {
    vi.useRealTimers();
    cleanupWidgets();
  });

  async function atCounter(
    notices: StaffNotice[],
    stage: "order" | "collect" = "order",
    overrides: Record<string, unknown> = {},
  ) {
    const getDeviceEquipment = vi.fn().mockResolvedValue(withNotices(notices));
    const api = stubApi({
      getDeviceEquipment,
      parkOrder: vi.fn(() => new Promise(() => {})),
      ...overrides,
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await flushApp(el);
    emit(billPayLock(el), "logged-in", { personId: "p1", displayName: "Ana", permissions: [] });
    await flushApp(el);
    await vi.waitFor(() => expect(getDeviceEquipment).toHaveBeenCalled());
    await flushApp(el);
    const counter = el.shadowRoot!.querySelector<TillCounterScreen>("till-counter-screen")!;
    counter.store.addProduct(lunch, "1");
    // Direct Cash and Card collect a sent order only once its receipt is issued; Cash and the
    // hand-keyed card open only while the box says it still owes money.
    if (stage === "collect") {
      const { id, total } = counter.store;
      vi.mocked(api.getBillBalance).mockResolvedValue(
        balanceOf({ workingOrderId: id, status: "placed", total, outstanding: total }),
      );
      Object.assign(el, {
        stage,
        collectFlow: "ticket_then_pay",
        counterWaiting: [{ ...waitingRow, id, invoiceNumber: "A/1" }],
      });
    }
    await flushApp(el);
    const tender = counter.shadowRoot!.querySelector("till-tender-pay")!;
    const pay = async () => {
      tender.shadowRoot!.querySelector<HTMLElement>("[data-counter-pay]")!.click();
      await flushApp(el);
    };
    return { el, api, getDeviceEquipment, tender, pay };
  }

  it("keeps cash digits when an order arrives over the open keypad", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    let orders: unknown[] = [];
    const client = new TillApi("", async () => Response.json(orders));
    const { el, tender } = await atCounter([], "collect", {
      getTill: vi.fn().mockResolvedValue(orderTakingTill),
      getGuestOrders: client.getGuestOrders.bind(client),
    });
    tender.shadowRoot!.querySelector<HTMLElement>(".pay")!.click();
    await flushApp(el);
    const pad = tender.shadowRoot!.querySelector("till-numeric-pad")!;
    const press = async (digit: string) => {
      pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${digit}"]`)!.click();
      await flushApp(el);
    };
    await press("2");
    expect(pad.value).toBe("2");
    const before = pad.getBoundingClientRect().toJSON();
    holdPressClock();
    orders = [waiting];
    await poll(el);
    await vi.waitFor(() =>
      expect(strip(el).node?.shadowRoot?.querySelector("[data-order-strip]")).toBeVisible(),
    );
    expect(pad.getBoundingClientRect().toJSON()).toEqual(before);
    await press("0");
    await press("0");
    expect(pad.value).toBe("200");
  });

  it("keeps a held Pay on the counter when an order arrives", async () => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(390, 844);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    let orders: unknown[] = [];
    const client = new TillApi("", async () => Response.json(orders));
    const { el, api, tender } = await atCounter([], "order", {
      getTill: vi.fn().mockResolvedValue(orderTakingTill),
      getGuestOrders: client.getGuestOrders.bind(client),
    });
    const button = tender.shadowRoot!.querySelector("[data-counter-pay]")!;
    const review = () => strip(el).node?.shadowRoot?.querySelector("[data-order-strip]");
    await commands.mouseDownOn("[data-counter-pay]");
    try {
      const before = button.getBoundingClientRect();
      orders = [waiting];
      await poll(el);
      expect(review()).toBeNull();
      expect(button.getBoundingClientRect().toJSON()).toEqual(before.toJSON());
    } finally {
      await commands.mouseUp();
    }
    await vi.waitFor(() => expect(review()).toBeVisible());
    expect(api.parkOrder).toHaveBeenCalledOnce();
    expect(el.shadowRoot!.querySelector("wt-dialog")).toBeNull();
  });

  it("opens the paused dialog, with the waiting sentence, and not the payment window, from the counter's Pay", async () => {
    const { el, api, pay } = await atCounter([UNCONFIRMED]);
    await pay();
    expect(api.parkOrder).not.toHaveBeenCalled();
    expect(billPayDialog(el)).toBeNull();
    expect(pausedDialog(el)).not.toBeNull();
    expect(pausedWords(el)).toContain(en["payments_paused.title"]);
    expect(pausedWords(el)).toContain(
      en["staff_notice.clock.unconfirmed"].replace("{agreed}", "1"),
    );
    expect(pausedWords(el)).toContain(en["payments_paused.order_open"]);
  });

  it("saves the order for the payment window from the counter's Pay without the waiting notice", async () => {
    const { el, api, pay } = await atCounter([]);
    await pay();
    expect(api.parkOrder).toHaveBeenCalledOnce();
    expect(pausedDialog(el)).toBeNull();
  });

  it("only the box's own waiting notice pauses payments", async () => {
    const { el, api, pay } = await atCounter([{ ...UNCONFIRMED, owner: "fiscal-verifactu" }]);
    await pay();
    expect(api.parkOrder).toHaveBeenCalledOnce();
    expect(pausedDialog(el)).toBeNull();
  });

  // Cash, Card and Other card start nothing until this question is answered yes: tender-pay.test.ts.
  it.each([
    [[UNCONFIRMED], false],
    [[], true],
  ] as const)(
    "answers a collecting counter's Cash or Card question (notices %j): go ahead %s",
    async (notices, proceed) => {
      const { el, tender } = await atCounter([...notices], "collect");
      const resolve = vi.fn();
      emit(tender, "check-before-tender", { resolve });
      await flushApp(el);
      if (proceed) expect(resolve).not.toHaveBeenCalled();
      else expect(resolve).toHaveBeenCalledExactlyOnceWith(false);
      expect(pausedDialog(el) !== null).toBe(!proceed);
    },
  );

  it.each([
    [[UNCONFIRMED], false],
    [[], true],
  ] as const)(
    "a collecting counter's Cash button (notices %j) opens amount entry: %s",
    async (notices, proceed) => {
      const { el, tender } = await atCounter([...notices], "collect");
      tender.shadowRoot!.querySelector<HTMLElement>(".pay")!.click();
      await flushApp(el);
      await tender.updateComplete;
      expect(tender.shadowRoot!.querySelector("till-numeric-pad") !== null).toBe(proceed);
      expect(pausedDialog(el) !== null).toBe(!proceed);
    },
  );

  it.each([
    [[UNCONFIRMED], false],
    [[], true],
  ] as const)(
    "a collecting counter's Card button on a reader (notices %j) starts collecting: %s",
    async (notices, proceed) => {
      const { el, tender } = await atCounter([...notices], "collect", {
        getTill: vi.fn().mockResolvedValue({
          ...billPayTill,
          cardProvider: "simulator",
          capabilities: ["print-receipt", "integrated-card-payment"] as CapabilityFlag[],
        }),
        pay: vi.fn(() => new Promise(() => {})),
      });
      const collect = vi.fn();
      tender.addEventListener("collect-card", collect);
      tender.shadowRoot!.querySelector<HTMLElement>(".pay-card")!.click();
      await flushApp(el);
      expect(collect).not.toHaveBeenCalled();
      const approve = tender.shadowRoot!.querySelector<HTMLElement>("[data-demo-reader-captured]");
      expect(approve !== null).toBe(proceed);
      if (proceed) {
        approve!.click();
        await flushApp(el);
      }
      expect(collect).toHaveBeenCalledTimes(proceed ? 1 : 0);
      expect(pausedDialog(el) !== null).toBe(!proceed);
    },
  );

  it("Check the time closes the paused dialog and opens the box's time dialog", async () => {
    const { el, pay } = await atCounter([UNCONFIRMED]);
    await pay();
    expect(el.shadowRoot!.querySelector("till-box-time-dialog")).toBeNull();
    pausedDialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-check-time]")!.click();
    await flushApp(el);
    expect(pausedDialog(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-box-time-dialog")).not.toBeNull();
  });

  it("Close closes it and opens nothing else", async () => {
    const { el, pay } = await atCounter([UNCONFIRMED]);
    await pay();
    pausedDialog(el)!.shadowRoot!.querySelector<HTMLElement>("[data-close]")!.click();
    await vi.waitFor(() => expect(pausedDialog(el)).toBeNull());
    await flushApp(el);
    expect(billPayDialog(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("till-box-time-dialog")).toBeNull();
  });

  it("Close by keyboard hands focus back to the Pay that opened it", async () => {
    const { el, tender } = await atCounter([UNCONFIRMED]);
    const payButton = tender
      .shadowRoot!.querySelector("[data-counter-pay]")!
      .shadowRoot!.querySelector("button")!;
    payButton.focus();
    await userEvent.keyboard("{Enter}");
    await flushApp(el);
    expect(pausedDialog(el)).not.toBeNull();
    const close = pausedDialog(el)!
      .shadowRoot!.querySelector("[data-close]")!
      .shadowRoot!.querySelector("button")!;
    close.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(pausedDialog(el)).toBeNull());
    await flushApp(el);
    let focused: Element | null = document.activeElement;
    while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
    expect(focused).toBe(payButton);
  });

  it("offers no Check the time while the box does not offer it", async () => {
    const { el, pay } = await atCounter([UNCONFIRMED]);
    await pay();
    expect(pausedDialog(el)!.shadowRoot!.querySelector("[data-check-time]")).not.toBeNull();
    Object.assign(el, { checkTimeOffered: false });
    await flushApp(el);
    expect(pausedDialog(el)!.shadowRoot!.querySelector("[data-check-time]")).toBeNull();
    expect(pausedDialog(el)!.shadowRoot!.querySelector("[data-close]")).not.toBeNull();
  });

  it.each([UNCONFIRMED, CLOCK, DISK])(
    "closes once a later read no longer carries %j",
    async (notice) => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      const { el, getDeviceEquipment, pay } = await atCounter([notice]);
      await pay();
      expect(pausedDialog(el)).not.toBeNull();
      getDeviceEquipment.mockResolvedValue(withNotices([]));
      await poll(el);
      expect(pausedDialog(el)).toBeNull();
    },
  );

  it.each([UNCONFIRMED, CLOCK, DISK])(
    "lets Pay go ahead once a read names the source of %j unavailable, still showing its line",
    async (notice) => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      const { el, api, getDeviceEquipment, pay } = await atCounter([notice]);
      getDeviceEquipment.mockResolvedValue({
        ...withNotices([]),
        noticesUnavailable: [notice.owner],
      });
      await poll(el);
      expect(seen(el).staffNotices).toContainEqual(notice);
      await pay();
      expect(api.parkOrder).toHaveBeenCalledOnce();
      expect(pausedDialog(el)).toBeNull();
    },
  );

  const CHECK_TIME_MARKER: StaffNotice = {
    owner: "box-clock",
    key: "clock.check_time",
    code: "clock.check_time",
    severity: "error",
    params: {},
  };

  it.each([
    [[CLOCK], CLOCK, false, false],
    [[CHECK_TIME_MARKER, CLOCK], CLOCK, true, false],
    [[CLOCK, UNCONFIRMED], CLOCK, true, false],
    [[DISK], DISK, false, true],
    [[DISK, UNCONFIRMED], DISK, false, true],
  ] as const)(
    "a collecting counter's Cash button (notices %j) opens the paused dialog with the first one's sentence",
    async (notices, shown, checkTime, hint) => {
      const { el, api, tender } = await atCounter([...notices], "collect");
      tender.shadowRoot!.querySelector<HTMLElement>(".pay")!.click();
      await flushApp(el);
      await tender.updateComplete;
      expect(tender.shadowRoot!.querySelector("till-numeric-pad")).toBeNull();
      expect(billPayDialog(el)).toBeNull();
      expect(pausedWords(el)).toContain(en["payments_paused.title"]);
      expect(pausedWords(el)).toContain(staffNoticeText(shown).main);
      expect(pausedWords(el)).toContain(en["payments_paused.order_open"]);
      const lines = [...pausedDialog(el)!.shadowRoot!.querySelectorAll("p")].map((p) =>
        p.textContent!.trim(),
      );
      expect(lines).toEqual([
        staffNoticeText(shown).main,
        ...(hint ? [en["staff_notice.tell_manager"]] : []),
        en["payments_paused.order_open"],
      ]);
      expect(pausedDialog(el)!.shadowRoot!.querySelector("[data-check-time]") !== null).toBe(
        checkTime,
      );
      for (const send of [api.pay, api.collectOrder, api.recordSale, api.takeBillPayment])
        expect(send).not.toHaveBeenCalled();
    },
  );

  // The commit that added this case says why the marker alone is left out.
  it("a collecting counter's Cash button with the check-the-time marker alone still opens amount entry", async () => {
    const { el, tender } = await atCounter([CHECK_TIME_MARKER], "collect");
    tender.shadowRoot!.querySelector<HTMLElement>(".pay")!.click();
    await flushApp(el);
    await tender.updateComplete;
    expect(tender.shadowRoot!.querySelector("till-numeric-pad")).not.toBeNull();
    expect(pausedDialog(el)).toBeNull();
  });

  it("keeps an open paused dialog while a read names the box's clock unavailable", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const { el, getDeviceEquipment, pay } = await atCounter([UNCONFIRMED]);
    await pay();
    expect(pausedDialog(el)).not.toBeNull();
    getDeviceEquipment.mockResolvedValue({
      ...withNotices([]),
      noticesUnavailable: ["box-clock"],
    });
    await poll(el);
    expect(pausedDialog(el)).not.toBeNull();
  });

  it("opens the paused dialog, not the bill payment dialog, from a table's Pay", async () => {
    const api = stubApi({
      getDeviceEquipment: vi.fn().mockResolvedValue(withNotices([UNCONFIRMED])),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    const order = await openTable(el);
    await vi.waitFor(() => expect(strip(el).drawn).not.toBeNull());
    order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await flushApp(el);
    expect(billPayDialog(el)).toBeNull();
    expect(pausedDialog(el)).not.toBeNull();
    expect(api.getBillBalance).not.toHaveBeenCalled();
  });

  it("opens the paused dialog, not the presented bill's sheet", async () => {
    const api = stubApi({
      getDeviceEquipment: vi.fn().mockResolvedValue(withNotices([UNCONFIRMED])),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    const order = await openTable(el);
    await vi.waitFor(() => expect(strip(el).drawn).not.toBeNull());
    emit(order, "pay-presented", { workingOrderId: "wo-4" });
    await flushApp(el);
    expect(el.shadowRoot!.querySelector("till-presented-pay-dialog")).toBeNull();
    expect(pausedDialog(el)).not.toBeNull();
  });

  it("still opens the bill's payments to give back an overpayment", async () => {
    const api = stubApi({
      getDeviceEquipment: vi.fn().mockResolvedValue(withNotices([UNCONFIRMED])),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    const order = await openTable(el);
    await vi.waitFor(() => expect(strip(el).drawn).not.toBeNull());
    emit(order, "refund-excess", { excess: "5.00" });
    await flushApp(el);
    expect(pausedDialog(el)).toBeNull();
    expect(billPayDialog(el)).not.toBeNull();
  });

  it("still reopens a bill payment that is out, so its answer can be seen", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const getDeviceEquipment = vi.fn().mockResolvedValue(withNotices([]));
    const takeBillPayment = vi.fn(() => new Promise(() => {}));
    const api = stubApi({ getDeviceEquipment, takeBillPayment });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    const order = await openTable(el);
    order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await flushApp(el);
    await skipGuestBill(el);
    const pay = billPayDialog(el)!;
    await choosePayWay(el, "contribution");
    await typePay(el, "amount", "40");
    await typePay(el, "tendered", "50");
    pay.shadowRoot!.querySelector<HTMLElement>("[data-pay-continue]")!.click();
    await flushApp(el);
    expect(takeBillPayment).toHaveBeenCalledOnce();
    await closeBillPay(el);
    expect(billPayDialog(el)).toBeNull();
    getDeviceEquipment.mockResolvedValue(withNotices([UNCONFIRMED]));
    await poll(el);
    await vi.waitFor(() => expect(strip(el).drawn).not.toBeNull());

    order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await flushApp(el);
    expect(pausedDialog(el)).toBeNull();
    expect(billPayDialog(el)).not.toBeNull();
    expect((billPayDialog(el) as unknown as { busy: boolean }).busy).toBe(true);
  });
});
