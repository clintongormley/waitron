import { useLocale } from "../testing/locale-setup.js";
import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { cleanupWidgets, mountWidget, streamsOver } from "../widgets/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import type { DashboardApi } from "../api/client.js";
import type { PendingAbsence, PendingSwap, PersonSummary } from "../api/staff-api.js";
import { ApprovalsScreen } from "./approvals-screen.js";

useLocale("es-ES");

const staff: PersonSummary[] = [
  {
    personId: "p1",
    displayName: "Ana Ruiz",
    roleIds: ["staff"],
    status: "active",
    hasPassword: false,
    hasTotp: false,
    email: null,
  },
  {
    personId: "p2",
    displayName: "Beto García",
    roleIds: ["staff"],
    status: "active",
    hasPassword: false,
    hasTotp: false,
    email: null,
  },
];
const swap: PendingSwap = {
  fromShift: {
    startsAt: "2026-12-07T21:00:00Z",
    startsOffsetMinutes: 60,
    endsAt: "2026-12-08T00:00:00Z",
    endsOffsetMinutes: 120,
  },
  toShift: null,
  id: "sw1",
  requestedByPersonId: "p1",
  fromShiftId: "s1",
  toPersonId: "p2",
  toShiftId: null,
  status: "accepted",
  createdAt: "2026-03-02T00:00:00Z",
  paused: false,
};
const absence: PendingAbsence = {
  id: "ab1",
  personId: "p1",
  kind: "holiday",
  startsOn: "2026-03-02",
  endsOn: "2026-03-04",
  status: "requested",
  note: "trip",
  createdAt: "2026-03-02T00:00:00Z",
};

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    listStaff: vi.fn().mockResolvedValue(staff),
    listPendingSwaps: vi.fn().mockResolvedValue([swap]),
    listPendingAbsences: vi.fn().mockResolvedValue([absence]),
    decideSwap: vi.fn().mockResolvedValue(undefined),
    decideAbsence: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as DashboardApi;
}
async function flush(el: ApprovalsScreen): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
}
afterEach(cleanupWidgets);

describe("approvals-screen", () => {
  it("keeps shift details readable beside actions and the pause explanation on a phone", async ({
    onTestFinished,
  }) => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(390, 844);
    const paused = {
      ...swap,
      id: "sw2",
      paused: true,
      fromShift: {
        ...swap.fromShift,
        startsAt: "2026-12-11T09:00:00Z",
        endsAt: "2026-12-11T14:00:00Z",
        endsOffsetMinutes: 60,
      },
    };
    const api = stubApi({
      listPendingSwaps: vi.fn().mockResolvedValue([swap, paused]),
    });
    const { el, host } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    host.style.paddingInline = "var(--wt-space-4)";
    await flush(el);
    expect(api.listPendingSwaps).toHaveBeenCalledTimes(1);
    expect(api.listPendingAbsences).toHaveBeenCalledTimes(1);
    expect(el.shadowRoot!.textContent).toContain("Vacaciones");
    expect(el.shadowRoot!.querySelector("[data-test=absence-ab1]")?.textContent).toContain(
      "2–4\u00a0mar\u00a02026",
    );
    const row = el.shadowRoot!.querySelector("[data-test=swap-sw1]")!;
    expect(row.textContent).toContain("Ana Ruiz → Beto García");
    expect(row.textContent).not.toContain("Turno a cambio");
    const parts = [...row.querySelectorAll(".shift-part")];
    expect(parts.map((part) => part.textContent)).toEqual(["lun 7 dic", "22:00–02:00 (+1)"]);
    const [pausedDate, pausedHours] = el.shadowRoot!.querySelectorAll(
      "[data-test=swap-sw2] .shift-part",
    );
    expect(pausedDate!.getBoundingClientRect().top).toBe(pausedHours!.getBoundingClientRect().top);
    const namesSize = parseFloat(getComputedStyle(row.firstElementChild!).fontSize);
    const gutter = parseFloat(getComputedStyle(host).paddingInlineEnd);
    for (const width of [390, 320]) {
      await page.viewport(width, 844);
      const right = width - gutter;
      expect(
        row.querySelector("[data-test=reject-swap-sw1]")!.getBoundingClientRect().right,
      ).toBeLessThanOrEqual(right);
      for (const part of parts) {
        expect(parseFloat(getComputedStyle(part).fontSize)).toBeLessThan(namesSize);
        const range = document.createRange();
        range.selectNodeContents(part);
        const rects = [...range.getClientRects()];
        expect(rects).toHaveLength(1);
        expect(rects[0]!.right).toBeLessThanOrEqual(right);
      }
    }
  });

  it("shows both shifts when the recipient offers one in return", async () => {
    const exchange = {
      ...swap,
      toShiftId: "s2",
      toShift: {
        startsAt: "2026-12-08T23:00:00Z",
        startsOffsetMinutes: 60,
        endsAt: "2026-12-09T12:15:00Z",
        endsOffsetMinutes: 60,
      },
    };
    const api = stubApi({ listPendingSwaps: vi.fn().mockResolvedValue([exchange]) });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    const row = el.shadowRoot!.querySelector("[data-test=swap-sw1]")!;
    expect(row.textContent?.replace(/\s+/g, " ")).toContain(
      "Turno a cambio: mié 9 dic 00:00–13:15",
    );
  });

  it("explains why a paused swap cannot be decided and brings back both actions on publication", async () => {
    const api = Object.assign(
      stubApi({
        listPendingSwaps: vi
          .fn()
          .mockResolvedValueOnce([{ ...swap, paused: true }])
          .mockResolvedValue([swap]),
      }),
      { liveData: new LiveData() },
    );
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    const row = el.shadowRoot!.querySelector("[data-test=swap-sw1]")!;
    expect(row.textContent).toContain(codeMessage("swap.shift_unavailable"));
    expect(row.querySelectorAll("wt-button")).toHaveLength(0);

    api.liveData.invalidate([{ type: "roster_versions", id: "new-rota" }]);
    await vi.waitFor(() => expect(row.querySelectorAll("wt-button")).toHaveLength(2));
    expect(row.textContent).not.toContain(codeMessage("swap.shift_unavailable"));
  });

  it("approves a swap → calls decideSwap and reloads both queues", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=approve-swap-sw1]")!.click();
    await flush(el);
    expect(api.decideSwap).toHaveBeenCalledWith("sw1", "approved");
    expect(api.listPendingSwaps).toHaveBeenCalledTimes(2); // both queues reloaded via #loadQueues
    expect(api.listPendingAbsences).toHaveBeenCalledTimes(2);
    // A decide reloads only the queues: staff is fetched once on connect and NOT refetched.
    expect(api.listStaff).toHaveBeenCalledTimes(1);
  });

  it("rejects an absence → calls decideAbsence with 'rejected'", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=reject-absence-ab1]")!.click();
    await flush(el);
    expect(api.decideAbsence).toHaveBeenCalledWith("ab1", "rejected");
  });

  it("files at most one decide when a button is double-clicked (single-flight)", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    const btn = el.shadowRoot!.querySelector<HTMLElement>("[data-test=approve-swap-sw1]")!;
    btn.click();
    btn.click();
    await flush(el);
    expect(api.decideSwap).toHaveBeenCalledTimes(1);
  });

  it("shows the empty prompts when both queues are empty", async () => {
    const api = stubApi({
      listPendingSwaps: vi.fn().mockResolvedValue([]),
      listPendingAbsences: vi.fn().mockResolvedValue([]),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=no-swaps]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=no-absences]")).not.toBeNull();
  });

  it("shows the error banner when a load rejects", async () => {
    const api = stubApi({
      listPendingSwaps: vi.fn().mockRejectedValue({ code: "management_session.required" }),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    expect((el as unknown as { errorKey: string | null }).errorKey).toBe(
      "management_session.required",
    );
  });

  it("surfaces a rejected decide as the error banner and releases busy for a retry", async () => {
    // A rejected decide must surface its code as the banner and release the single-flight `busy`
    // gate, so a following decide is NOT dropped.
    const api = stubApi({
      decideSwap: vi.fn().mockRejectedValue({ code: "swap.not_decidable" }),
      decideAbsence: vi.fn().mockRejectedValue({ code: "absence.not_found" }),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=approve-swap-sw1]")!.click();
    await flush(el);
    expect((el as unknown as { errorKey: string | null }).errorKey).toBe("swap.not_decidable");
    // busy was released in the finally, so this second decide fires rather than being single-flighted
    // away — proven both by decideAbsence being called and by the banner switching to its code.
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=reject-absence-ab1]")!.click();
    await flush(el);
    expect(api.decideAbsence).toHaveBeenCalledWith("ab1", "rejected");
    expect((el as unknown as { errorKey: string | null }).errorKey).toBe("absence.not_found");
  });
});

it("refreshes displayed absences when their data changes elsewhere", async () => {
  const liveData = new LiveData();
  const api = Object.assign(stubApi(), { liveData });
  const { el } = await mountWidget<HTMLElement & { api: DashboardApi }>(
    "dashboard-approvals-screen",
    { api },
  );
  const rows = (): unknown[] => (el as unknown as Record<string, unknown[]>)["absences"]!;
  await vi.waitFor(() => expect(rows()?.length).toBeGreaterThan(0));
  vi.mocked(api.listPendingAbsences).mockResolvedValue([]);
  liveData.invalidate([{ type: "absences", id: "changed-elsewhere" }]);
  await vi.waitFor(() => expect(rows()).toEqual([]));
  expect(api.listPendingAbsences).toHaveBeenCalledTimes(2);
});

describe("approvals-screen — remaining decisions", () => {
  it("rejects a swap → calls decideSwap with 'rejected' and reloads the queues", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=reject-swap-sw1]")!.click();
    await flush(el);
    expect(api.decideSwap).toHaveBeenCalledExactlyOnceWith("sw1", "rejected");
    expect(api.listPendingSwaps).toHaveBeenCalledTimes(2);
  });

  it("approves an absence → calls decideAbsence with 'approved' and reloads the queues", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=approve-absence-ab1]")!.click();
    await flush(el);
    expect(api.decideAbsence).toHaveBeenCalledExactlyOnceWith("ab1", "approved");
    expect(api.listPendingAbsences).toHaveBeenCalledTimes(2);
  });

  it("files at most one absence decision when two buttons are clicked together", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=approve-absence-ab1]")!.click();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=reject-absence-ab1]")!.click();
    await flush(el);
    expect(api.decideAbsence).toHaveBeenCalledExactlyOnceWith("ab1", "approved");
  });
});

describe("approvals-screen — recovery after the server answers again", () => {
  const errorText = (el: ApprovalsScreen) =>
    el.shadowRoot!.querySelector("[data-test=error]")?.textContent?.trim();

  it("clears a failed refresh's message once the server answers again", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=approve-swap-sw1]")).not.toBeNull(),
    );
    vi.mocked(api.listPendingSwaps).mockRejectedValue({ code: "connection.failed" });
    liveData.refresh();
    await vi.waitFor(() => expect(errorText(el)).toBe(codeMessage("connection.failed")));
    vi.mocked(api.listPendingSwaps).mockResolvedValue([swap]);
    liveData.refresh();
    await vi.waitFor(() => expect(errorText(el)).toBeUndefined());
    expect(el.shadowRoot!.querySelector("[data-test=approve-swap-sw1]")).not.toBeNull();
  });

  it("shows both queues once the staff read that failed on opening succeeds", async () => {
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({
        listStaff: vi
          .fn()
          .mockRejectedValueOnce({ code: "connection.failed" })
          .mockResolvedValue(staff),
      }),
      { liveData },
    );
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await vi.waitFor(() => expect(errorText(el)).toBe(codeMessage("connection.failed")));
    expect(el.shadowRoot!.querySelector("[data-test=approve-swap-sw1]")).toBeNull();
    liveData.refresh();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=approve-swap-sw1]")).not.toBeNull(),
    );
    const text = el.shadowRoot!.textContent ?? "";
    expect(text).toContain("Ana");
    expect(text).toContain("Vacaciones");
    expect(errorText(el)).toBeUndefined();
  });

  it("refreshes reattached queues while the staff read recovers", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el, host } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await vi.waitFor(() => expect(api.listPendingSwaps).toHaveBeenCalledOnce());
    el.remove();
    vi.mocked(api.listStaff).mockRejectedValueOnce({ code: "connection.failed" });
    host.appendChild(el);
    await vi.waitFor(() => expect(errorText(el)).toBe(codeMessage("connection.failed")));
    liveData.refresh();
    await vi.waitFor(() => expect(api.listPendingSwaps).toHaveBeenCalledTimes(3));
    expect(api.listPendingAbsences).toHaveBeenCalledTimes(3);
    await vi.waitFor(() => expect(errorText(el)).toBeUndefined());
  });

  it.each(["connection.failed", "server.internal"])(
    "keeps a failed decision's message through a re-read failing with %s and the reads' recovery",
    async (rereadCode) => {
      const liveData = new LiveData();
      const api = Object.assign(
        stubApi({ decideSwap: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
        { liveData },
      );
      const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-test=approve-swap-sw1]")).not.toBeNull(),
      );
      vi.mocked(api.listPendingSwaps).mockRejectedValue({ code: "connection.failed" });
      liveData.refresh();
      await vi.waitFor(() => expect(errorText(el)).toBe(codeMessage("connection.failed")));
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=approve-swap-sw1]")!.click();
      await vi.waitFor(() => expect(api.decideSwap).toHaveBeenCalledOnce());
      await flush(el);
      vi.mocked(api.listPendingSwaps).mockRejectedValue({ code: rereadCode });
      liveData.refresh();
      await vi.waitFor(() => expect(api.listPendingSwaps).toHaveBeenCalledTimes(3));
      await flush(el);
      vi.mocked(api.listPendingSwaps).mockResolvedValue([swap, { ...swap, id: "sw2" }]);
      liveData.refresh();
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-test=swap-sw2]")).not.toBeNull(),
      );
      await flush(el);
      expect(errorText(el)).toBe(codeMessage("connection.failed"));
    },
  );
});

it("starts one stream with both queues while names are pending, then shows named decisions", async () => {
  let finish!: (value: PersonSummary[]) => void;
  const liveData = new LiveData();
  const { streams, liveUpdates } = streamsOver(liveData);
  const api = stubApi({
    liveData,
    listStaff: vi.fn(
      () =>
        new Promise<PersonSummary[]>((r) => {
          finish = r;
        }),
    ),
  });
  const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
  try {
    liveUpdates.start();
    await flush(el);
    expect(streams).toHaveLength(1);
    expect(decodeURIComponent(streams[0]!.url)).toContain('"type":"absences"');
    expect(decodeURIComponent(streams[0]!.url)).toContain('"type":"shift_swaps"');
    expect(decodeURIComponent(streams[0]!.url)).toContain('"type":"shifts"');
    expect(el.shadowRoot!.querySelector("[data-test=approve-swap-sw1]")).toBeNull();
    finish(staff);
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Ana"));
    expect(el.shadowRoot!.querySelector("[data-test=approve-swap-sw1]")).not.toBeNull();
    expect(streams).toHaveLength(1);
    expect(streams[0]!.close).not.toHaveBeenCalled();
  } finally {
    el.remove();
    liveUpdates.stop();
  }
});
