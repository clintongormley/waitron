import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TableSignal } from "@waitron/shared";
import { mountApp, seated, till, toFloor } from "../test/party-app-fixture.js";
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
  const { el } = await mountApp({
    getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "phone-portrait", capabilities }),
    getDeviceIdentity: vi
      .fn()
      .mockResolvedValue({ deviceId: "phone", formFactor: "phone-portrait" }),
    ...overrides,
  });
  await toFloor(el);
  return el;
}

const collect = () => page.getByRole("button", { name: "Collected · 4", exact: true });
const undo = () => page.getByRole("button", { name: "Undo · 4", exact: true });

it("sends the displayed quantity and revision, rereads the floor and can undo that serve", async () => {
  let revision = 3;
  const getTablesState = vi.fn(async () => [
    seated({ signals: revision === 4 ? [] : [ready] }, { revision }),
  ]);
  const markServed = vi.fn<TillApi["markServed"]>(async () => ({ revision: ++revision }));
  const unmarkServed = vi.fn<TillApi["unmarkServed"]>(async () => ({ revision: ++revision }));
  await phone({ getTablesState, markServed, unmarkServed });

  await collect().click();
  expect(markServed.mock.calls).toEqual([
    ["v1", items, { expectedPartyRevision: 3, submissionId: expect.any(String) }],
  ]);
  await expect.element(collect()).not.toBeInTheDocument();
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

it("shows a collection refusal and refreshes without offering Undo", async () => {
  const markServed = vi.fn().mockRejectedValue({ code: "party.out_of_date" });
  const getTablesState = vi.fn().mockResolvedValue([seated({ signals: [ready] })]);
  await phone({ markServed, getTablesState });
  const before = getTablesState.mock.calls.length;

  await userEvent.click(collect());
  await expect
    .element(page.getByText(codeMessage("party.out_of_date"), { exact: true }))
    .toBeVisible();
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
