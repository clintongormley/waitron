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
    ...overrides,
  });
  await toFloor(el);
  return el;
}

const collect = () => page.getByRole("button", { name: "Collected · 4", exact: true });
const undo = () => page.getByRole("button", { name: "Undo · 4", exact: true });

it("sends the displayed quantity and revision, rereads the floor and can undo that serve", async () => {
  let revision = 3;
  const otherJobs = Array.from({ length: 16 }, (_, index) => {
    const id = `t-${index}`;
    return seated(
      { id, label: String(index + 10), timingBand: "forgotten" },
      { id, tableIds: [id] },
    );
  });
  const getTablesState = vi.fn(async () => [
    seated({ signals: revision === 4 ? [] : [ready] }, { revision }),
    ...otherJobs,
  ]);
  const markServed = vi.fn<TillApi["markServed"]>(async () => ({ revision: ++revision }));
  const unmarkServed = vi.fn<TillApi["unmarkServed"]>(async () => ({ revision: ++revision }));
  const el = await phone({ getTablesState, markServed, unmarkServed });

  await collect().click();
  expect(markServed.mock.calls).toEqual([
    ["v1", items, { expectedPartyRevision: 3, submissionId: expect.any(String) }],
  ]);
  await expect.element(collect()).not.toBeInTheDocument();
  const scroller = shell(el).shadowRoot!.querySelector("main")!;
  scroller.scrollTop = scroller.scrollHeight;
  expect(scroller.scrollTop).toBeGreaterThan(0);
  expect(undo().element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    scroller.getBoundingClientRect().top,
  );
  await undo().click();
  expect(unmarkServed.mock.calls).toEqual([
    ["v1", items, { expectedPartyRevision: 4, submissionId: expect.any(String) }],
  ]);
  expect(unmarkServed.mock.calls[0]![2].submissionId).not.toBe(
    markServed.mock.calls[0]![2].submissionId,
  );
  await expect.element(collect()).toBeVisible();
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
  const getTablesState = vi.fn().mockResolvedValue([seated({ signals: [ready] })]);
  const el = await phone({ getTablesState, markServed: serve.call });
  await collect().click();
  await page.getByRole("button", { name: /4.*Lager/ }).click();
  await vi.waitFor(() => expect(tableOrder(el)?.party?.revision).toBe(3));
  expect(el.shadowRoot!.querySelector("till-floor-screen")).toBeNull();

  const floorReads = getTablesState.mock.calls.length;
  const orderReads = vi.mocked(api.getTabLines).mock.calls.length;
  serve.answer.settle({ revision: 4 });
  await vi.waitFor(() => expect(tableOrder(el)?.party?.revision).toBe(4));
  expect(getTablesState.mock.calls.length).toBeGreaterThan(floorReads);
  expect(vi.mocked(api.getTabLines).mock.calls.length).toBeGreaterThan(orderReads);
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
  await phone({ getTablesState: vi.fn().mockResolvedValue([seated({ signals: [ready] })]) }, [
    "take-orders",
  ]);
  await expect.element(page.getByRole("button", { name: /4.*1.5 Lager/ })).toBeVisible();
  expect(collect().query()).toBeNull();
});
