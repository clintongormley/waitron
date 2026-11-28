import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { TableSignal } from "@waitron/shared";
import {
  api,
  held,
  mountApp,
  seated,
  shell,
  tableOrder,
  till,
  toFloor,
} from "../test/party-app-fixture.js";
import type { TillApi } from "./api/client.js";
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
) {
  await pageAt(390, 844);
  const formFactor = "phone-portrait";
  const { el } = await mountApp({
    getTill: vi.fn(async () => ({ ...till, formFactor, capabilities })),
    getDeviceIdentity: vi.fn(async () => ({ deviceId: "phone", formFactor })),
    getTablesState: vi.fn(async () => [seated({ signals: [ready] })]),
    ...overrides,
  });
  await toFloor(el);
  return el;
}

const collect = () => page.getByRole("button", { name: "Collected · 4", exact: true });
const undo = () => page.getByRole("button", { name: "Undo · 4", exact: true });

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

it("collects two ready portions out of three and restores them with Undo", async () => {
  let revision = 3;
  const readyPortions = [
    { lineId: "pizza-1", quantity: "1.000" },
    { lineId: "pizza-2", quantity: "1.000" },
  ];
  const kitchenSignal: TableSignal = {
    kind: "ready",
    byStation: [
      {
        stationId: "kitchen",
        stationName: "Kitchen",
        count: 2,
        oldestReadyAt: null,
        readyWarningAfterMinutes: 3,
        collection: {
          dishes: [{ name: "Pizza", quantity: "2.000" }],
          items: structuredClone(readyPortions),
        },
      },
    ],
  };
  const getTablesState = vi.fn(async () => [
    seated({ tabLineCount: 3, signals: revision === 4 ? [] : [kitchenSignal] }, { revision }),
  ]);
  const markServed = vi.fn<TillApi["markServed"]>(async () => ({ revision: ++revision }));
  const unmarkServed = vi.fn<TillApi["unmarkServed"]>(async () => ({ revision: ++revision }));
  await phone({ getTablesState, markServed, unmarkServed });

  const readyRow = page.getByText("2 Pizza", { exact: true });
  await expect.element(readyRow).toBeVisible();
  await collect().click();
  expect(markServed.mock.calls).toEqual([
    ["v1", readyPortions, { expectedPartyRevision: 3, submissionId: expect.any(String) }],
  ]);
  await expect.element(readyRow).not.toBeInTheDocument();

  await undo().click();
  expect(unmarkServed.mock.calls).toEqual([
    ["v1", readyPortions, { expectedPartyRevision: 4, submissionId: expect.any(String) }],
  ]);
  await expect.element(readyRow).toBeVisible();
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
