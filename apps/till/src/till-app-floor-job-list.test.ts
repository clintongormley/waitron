import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TableSignal } from "@waitron/shared";
import { balanceOf } from "../test/bill-pay-app.js";
import {
  api,
  checkBill,
  flush,
  held,
  mountApp,
  seated,
  shell,
  tabBill,
  table7,
  tableOrder,
  till,
  toFloor,
} from "../test/party-app-fixture.js";
import type { TillApi } from "./api/client.js";
import type { OrderGroup } from "./api/kitchen-api.js";
import type { CapabilityFlag } from "./layout.js";
import { pageAt, resetPage } from "./widgets/test-helpers.js";
import { codeMessage } from "./i18n/codes.js";

const items = [{ lineId: "lager", quantity: "1.500" }];
const ready: TableSignal = {
  kind: "ready",
  byStation: [
    {
      stationId: "bar",
      stationName: "Bar",
      count: 1,
      oldestReadyAt: null,
      readyWarningAfterMinutes: 3,
      collection: { dishes: [{ name: "Lager", quantity: "1.500" }], items },
    },
  ],
};

afterEach(resetPage);

async function phone(
  overrides: Record<string, unknown>,
  capabilities: CapabilityFlag[] = ["take-orders", "hand-over-orders"],
  permissions = ["payment.take"],
) {
  await pageAt(390, 844);
  const formFactor = "phone-portrait";
  const { el } = await mountApp({
    getTill: vi.fn(async () => ({ ...till, formFactor, capabilities })),
    getDeviceIdentity: vi.fn(async () => ({ deviceId: "phone", formFactor })),
    getTablesState: vi.fn(async () => [seated({ signals: [ready] })]),
    ...overrides,
  });
  await toFloor(el, permissions);
  return el;
}

const collect = () => page.getByRole("button", { name: "Collected · Table 4", exact: true });
const undo = () => page.getByRole("button", { name: "Undo · Table 4", exact: true });

const reminder = { groupId: "mains", dueAt: "2026-11-01T12:00:00Z", courseName: "Mains" };
const mains: OrderGroup = {
  id: "mains",
  position: 2,
  displayNumber: 2,
  numberPartyId: "v1",
  state: "held",
  firedAt: null,
  remindAt: reminder.dueAt,
  lineIds: ["line-1"],
  courseIds: ["main"],
  summary: "Vino ×1",
};

it.each([true, false])(
  "Fire sends only the due course if it is still held (%s)",
  async (heldMains) => {
    let fired = false;
    const getTablesState = vi.fn(async () => [seated({}, { reminder: fired ? null : reminder })]);
    const listGroups = vi.fn(async () => ({
      revision: 3,
      groups: [{ ...mains, id: "desserts" }, ...(heldMains ? [mains] : [])],
      printProblems: [],
    }));
    const fireGroup = vi.fn<TillApi["fireGroup"]>(async () => {
      fired = true;
      return { revision: 4 };
    });
    const el = await phone({ getTablesState, listGroups, fireGroup });
    const fire = page.getByRole("button", { name: "Fire · Table 4", exact: true });
    await page.getByRole("button", { name: "Comedor", exact: true }).click();
    await page.getByRole("menuitemradio", { name: "All zones", exact: true }).click();
    await expect.element(fire).toBeVisible();
    (fire.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    if (heldMains) {
      await vi.waitFor(() =>
        expect(fireGroup).toHaveBeenCalledExactlyOnceWith(
          "v1",
          "mains",
          expect.objectContaining({ expectedPartyRevision: 3 }),
          { signal: expect.any(AbortSignal) },
        ),
      );
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("till-floor-screen")).not.toBeNull(),
      );
      await expect.element(fire).not.toBeInTheDocument();
      await expect
        .element(page.getByRole("button", { name: "All zones", exact: true }))
        .toBeVisible();
    } else {
      await vi.waitFor(() => expect(listGroups).toHaveBeenCalled());
      await flush(el);
      expect(fireGroup).not.toHaveBeenCalled();
      expect(tableOrder(el)?.loading).toBe(false);
    }
  },
);

it.each(["owing", "missing", "merged"])(
  "Pay opens Bill 2 only while it owes (%s)",
  async (state) => {
    const el = await phone(
      {
        getTablesState: vi.fn(async () => [
          seated(
            {
              signals: [{ kind: "bill_requested", requestedAt: "2026-11-01T12:00:00Z" }],
            },
            { openingBillId: "wo-check", billCount: 2 },
          ),
        ]),
        getPartyBills: vi.fn(async () => {
          if (state === "owing")
            return [{ ...tabBill, status: "settled", outstanding: "0.00" }, checkBill];
          if (state === "merged")
            return [tabBill, { ...checkBill, status: "abandoned", billNumber: null }];
          return [tabBill];
        }),
        getBillBalance: vi.fn(async (workingOrderId: string) =>
          balanceOf({ workingOrderId, total: "30.00", outstanding: "30.00" }),
        ),
      },
      ["take-orders", "take-cash"],
    );
    await page.getByRole("button", { name: "Pay · Table 4", exact: true }).click();
    const pay = () => el.shadowRoot!.querySelector("till-bill-pay-dialog");
    if (state === "owing") {
      await vi.waitFor(() => expect(pay()?.balance?.workingOrderId).toBe("wo-check"));
      expect(tableOrder(el)?.orderId).toBe("wo-check");
    } else {
      await vi.waitFor(() => expect(tableOrder(el)?.orderId).toBe("wo-4"));
      await flush(el);
      expect(pay()).toBeNull();
    }
  },
);

it("shows the Fire and Pay jobs without offering unavailable actions", async () => {
  const requested = { kind: "bill_requested", requestedAt: reminder.dueAt } as const;
  await phone(
    {
      getTablesState: vi.fn(async () => [
        seated({}, { reminder }),
        { ...table7, signals: [requested] },
      ]),
    },
    ["hand-over-orders", "take-cash"],
    [],
  );
  await expect.element(page.getByRole("button", { name: /fire the mains/i })).toBeVisible();
  await expect.element(page.getByRole("button", { name: /wants to pay/i })).toBeVisible();
  expect(page.getByRole("button", { name: "Fire · Table 4", exact: true }).query()).toBeNull();
  expect(page.getByRole("button", { name: "Pay · Table 7", exact: true }).query()).toBeNull();
});

it("collects the table across stations and restores both rows with one Undo", async () => {
  let revision = 3;
  const tableItems = [...items, { lineId: "bravas", quantity: "1.000" }];
  const bar = ready.byStation[0]!;
  const rows: TableSignal = {
    kind: "ready",
    byStation: [
      { ...bar, collection: { dishes: bar.collection!.dishes, items: tableItems } },
      {
        ...bar,
        stationId: "kitchen",
        stationName: "Kitchen",
        collection: { dishes: [{ name: "Bravas", quantity: "1.000" }], items: tableItems },
      },
    ],
  };
  const otherJobs = Array.from({ length: 16 }, (_, index) => {
    const id = `t-${index}`;
    return seated(
      { id, label: String(index + 10), timingBand: "forgotten" },
      { id, tableIds: [id] },
    );
  });
  const getTablesState = vi.fn(async () => [
    seated({ signals: revision === 4 ? [] : [rows] }, { revision }),
    ...otherJobs,
  ]);
  const markServed = vi.fn<TillApi["markServed"]>(async () => ({ revision: ++revision }));
  const unmarkServed = vi.fn<TillApi["unmarkServed"]>(async () => ({ revision: ++revision }));
  const el = await phone({ getTablesState, markServed, unmarkServed });

  await expect.element(collect().nth(0)).toBeVisible();
  await collect().nth(1).click();
  expect(markServed.mock.calls).toEqual([
    ["v1", tableItems, { expectedPartyRevision: 3, submissionId: expect.any(String) }],
  ]);
  await expect.element(page.getByText("1.5 Lager", { exact: true })).not.toBeInTheDocument();
  await expect.element(page.getByText("1 Bravas", { exact: true })).not.toBeInTheDocument();
  await expect.element(page.getByText("Collected for Table 4", { exact: true })).toBeVisible();
  const scroller = shell(el).shadowRoot!.querySelector("main")!;
  scroller.scrollTop = scroller.scrollHeight;
  expect(scroller.scrollTop).toBeGreaterThan(0);
  expect(undo().element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    scroller.getBoundingClientRect().top,
  );
  await undo().click();
  expect(unmarkServed.mock.calls).toEqual([
    ["v1", tableItems, { expectedPartyRevision: 4, submissionId: expect.any(String) }],
  ]);
  expect(unmarkServed.mock.calls[0]![2].submissionId).not.toBe(
    markServed.mock.calls[0]![2].submissionId,
  );
  await expect.element(collect().nth(0)).toBeVisible();
  await expect.element(collect().nth(1)).toBeVisible();
  await expect.element(undo()).not.toBeInTheDocument();
});

it("offers Undo while the completed collection’s Floor read is still waiting", async () => {
  const read = held();
  let waiting = false;
  const getTablesState = vi.fn(async () =>
    waiting ? read.call() : [seated({ signals: [ready] })],
  );
  const markServed = vi.fn(async () => {
    waiting = true;
    return { revision: 4 };
  });
  const unmarkServed = vi.fn(async () => {
    waiting = false;
    return { revision: 5 };
  });
  await phone({ getTablesState, markServed, unmarkServed });

  try {
    await collect().click();
    await vi.waitFor(() => expect(read.call).toHaveBeenCalledOnce());
    expect(undo().element()).not.toBeDisabled();
    await undo().click();
    expect(unmarkServed).toHaveBeenCalledOnce();
  } finally {
    read.answer.settle([seated({}, { revision: 4 })]);
  }
});

it("applies a completed Floor collection to the order opened while it was sending", async () => {
  const serve = held();
  const el = await phone({ markServed: serve.call });
  await collect().click();
  await page.getByRole("button", { name: /4.*Lager/ }).click();
  await vi.waitFor(() => expect(tableOrder(el)?.party?.revision).toBe(3));
  expect(el.shadowRoot!.querySelector("till-floor-screen")).toBeNull();
  const orderReads = vi.mocked(api.getTabLines).mock.calls.length;
  serve.answer.settle({ revision: 4 });
  await vi.waitFor(() => expect(tableOrder(el)?.party?.revision).toBe(4));
  await vi.waitFor(() =>
    expect(vi.mocked(api.getTabLines).mock.calls.length).toBeGreaterThan(orderReads),
  );
});

it("shows a collection refusal and refreshes without offering Undo", async () => {
  const markServed = vi.fn().mockRejectedValue({ code: "party.out_of_date" });
  const getTablesState = vi.fn().mockResolvedValue([seated({ signals: [ready] })]);
  await phone({ markServed, getTablesState });
  const before = getTablesState.mock.calls.length;

  await collect().click();
  const refusal = page.getByText(codeMessage("party.out_of_date"), { exact: true });
  await expect.element(refusal).toBeVisible();
  expect(getTablesState.mock.calls.length).toBeGreaterThan(before);
  expect(undo().query()).toBeNull();
});

it("leaves collection rows openable on a profile that cannot hand over orders", async () => {
  await phone({}, ["take-orders"]);
  await expect.element(page.getByRole("button", { name: /4.*1.5 Lager/ })).toBeVisible();
  expect(collect().query()).toBeNull();
});
