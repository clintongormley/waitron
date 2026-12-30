import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import "./approvals-screen.js";
import type { ApprovalsScreen } from "./approvals-screen.js";
import type { DashboardApi } from "../api/client.js";
import type { PendingAbsence, PendingSwap } from "../api/staff-api.js";

const swaps: PendingSwap[] = [
  {
    requester: "Ana",
    offeredTo: "Beto",
    id: "sw1",
    requestedByPersonId: "p1",
    fromShiftId: "s1",
    toPersonId: "p2",
    toShiftId: null,
    fromShift: {
      startsAt: "2026-03-02T09:00:00Z",
      startsOffsetMinutes: 60,
      endsAt: "2026-03-02T13:00:00Z",
      endsOffsetMinutes: 60,
    },
    toShift: null,
    status: "accepted",
    createdAt: "2026-03-02T00:00:00Z",
    paused: false,
  },
];
const absences: PendingAbsence[] = [
  {
    preview: { remove: [swaps[0]!.fromShift], keep: [] },
    displayName: "Ana",
    id: "ab1",
    personId: "p1",
    kind: "holiday",
    startsOn: "2026-03-02",
    endsOn: "2026-03-04",
    status: "requested",
    note: null,
    createdAt: "2026-03-02T00:00:00Z",
  },
];

function stubApi(withRows: boolean): DashboardApi {
  return {
    listPendingSwaps: vi.fn().mockResolvedValue(withRows ? swaps : []),
    listPendingAbsences: vi.fn().mockResolvedValue(withRows ? absences : []),
  } as unknown as DashboardApi;
}
async function flush(el: ApprovalsScreen): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
}
afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("approvals-screen a11y (%s theme)", (theme) => {
  it("renders accessibly with pending rows", async () => {
    const { el, host } = await mountWidget<ApprovalsScreen>(
      "dashboard-approvals-screen",
      { api: stubApi(true) },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });
  it("renders accessibly with empty queues", async () => {
    const { el, host } = await mountWidget<ApprovalsScreen>(
      "dashboard-approvals-screen",
      { api: stubApi(false) },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });
  it("renders the grey shapes accessibly while the queues load", async () => {
    const api = Object.assign(stubApi(true), {
      listPendingSwaps: vi.fn(() => new Promise<never>(() => {})),
    });
    const { el, host } = await mountWidget<ApprovalsScreen>(
      "dashboard-approvals-screen",
      { api },
      theme,
    );
    await expect.poll(() => el.shadowRoot!.querySelector("wt-placeholder")).not.toBeNull();
    await expectNoA11yViolations(host);
  });
  it("renders the page's panel and a queue's own panel accessibly", async () => {
    const api = Object.assign(stubApi(true), {
      listPendingSwaps: vi.fn().mockRejectedValue({ code: "connection.failed" }),
      listPendingAbsences: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const { el, host } = await mountWidget<ApprovalsScreen>(
      "dashboard-approvals-screen",
      { api },
      theme,
    );
    await flush(el);
    expect(el.shadowRoot!.querySelectorAll("[data-first-read-failed]")).toHaveLength(2);
    await expectNoA11yViolations(host);
  });
});
