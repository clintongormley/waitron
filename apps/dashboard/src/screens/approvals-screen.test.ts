import { useLocale } from "../testing/locale-setup.js";
import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget, streamsOver } from "../widgets/test-helpers.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { t } from "../i18n/t.js";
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
    displayName: "Ben Carter",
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
  preview: { remove: [], keep: [] },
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
const find = <E extends HTMLElement = HTMLElement>(el: ApprovalsScreen, selector: string) =>
  el.shadowRoot!.querySelector<E>(selector);
const errorText = (el: ApprovalsScreen) =>
  find<HTMLElementTagNameMap["wt-banner"]>(el, "#swaps-h ~ .list-refusal > wt-banner")?.message;
const panelCount = (el: ApprovalsScreen) =>
  el.shadowRoot!.querySelectorAll("[data-first-read-failed]").length;
/** The words of the page's panel, `undefined` when it is not shown. */
const pagePanelText = (el: ApprovalsScreen) =>
  find(el, "[data-test=read-error] [data-first-read-failed] [role=alert]")
    ?.textContent?.replace(/\s+/g, " ")
    .trim();
const cannotReach = () => readStateCopy("es-ES").unreachable;
const queueHeadings = (el: ApprovalsScreen) =>
  [...el.shadowRoot!.querySelectorAll("h2")].map((heading) => heading.textContent);
const bothHeadings = () => [t("approvals.swaps_title"), t("approvals.absences_title")];
async function pressTryAgain(el: ApprovalsScreen, panel: string): Promise<void> {
  find(el, `[data-test=${panel}] [data-first-read-retry]`)!.focus();
  await userEvent.keyboard("{Enter}");
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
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
    expect(row.textContent).toContain("Ana Ruiz → Ben Carter");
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
    expect(find(el, "[data-test=no-swaps] .empty-read-message")?.textContent).toBe(
      t("approvals.none_swaps"),
    );
    expect(find(el, "[data-test=no-absences] .empty-read-message")?.textContent).toBe(
      t("approvals.none_absences"),
    );
  });

  it("frames each empty sentence and leaves a queue with rows unframed", async () => {
    const queues = {
      "no-swaps": "listPendingSwaps",
      "no-absences": "listPendingAbsences",
    } as const;
    for (const [empty, read] of Object.entries(queues)) {
      const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", {
        api: stubApi({ [read]: vi.fn().mockResolvedValue([]) }),
      });
      await flush(el);
      const card = find(el, `[data-test=${empty}]`)!;
      expect(card.localName).toBe("wt-card");
      expect(card.querySelector(".empty-read-message")).not.toBeNull();
      const frame = getComputedStyle(card.shadowRoot!.querySelector(".card")!);
      const tokens = getComputedStyle(el);
      expect(frame.borderTopWidth).toBe("1px");
      expect(frame.borderTopLeftRadius).toBe(tokens.getPropertyValue("--wt-radius-lg").trim());
      expect(frame.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
      const list = find(el, ".queue ul")!;
      expect(list.closest("wt-card")).toBeNull();
      const rows = getComputedStyle(list);
      expect(rows.borderTopWidth).toBe("0px");
      expect(rows.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    }
  });

  it("shows a queue's refused read in that queue's panel, not as a refused decision", async () => {
    const api = stubApi({
      listPendingSwaps: vi.fn().mockRejectedValue({ code: "management_session.required" }),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    expect(
      find(el, "[data-test=swaps-read-error] [role=alert]")
        ?.textContent?.replace(/\s+/g, " ")
        .trim(),
    ).toBe(`${t("approvals.swaps_failed")} ${codeMessage("management_session.required")}`);
    expect((el as unknown as { errorKey: string | null }).errorKey).toBeNull();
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

const changes = ["absences", "shifts", "roster_versions"] as const;
it.each(changes)("refreshes displayed absences on %s changes", async (type) => {
  const liveData = new LiveData();
  const api = Object.assign(stubApi(), { liveData });
  const { el } = await mountWidget<HTMLElement & { api: DashboardApi }>(
    "dashboard-approvals-screen",
    { api },
  );
  const rows = (): unknown[] => (el as unknown as Record<string, unknown[]>)["absences"]!;
  await vi.waitFor(() => expect(rows()?.length).toBeGreaterThan(0));
  vi.mocked(api.listPendingAbsences).mockResolvedValue([]);
  liveData.invalidate([{ type, id: "changed-elsewhere" }]);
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

  it("shows each affected shift, sends those hours and refreshes a refused approval", async () => {
    const earlier = {
      ...swap.fromShift,
      startsAt: "2026-12-07T08:00:00Z",
      endsAt: "2026-12-07T11:00:00Z",
    };
    const preview = { remove: [swap.fromShift], keep: [earlier] };
    const day = { ...absence, startsOn: "2026-12-07", endsOn: "2026-12-07" };
    const read = vi.fn().mockResolvedValue([day]);
    read.mockResolvedValueOnce([{ ...day, preview }]);
    const api = stubApi({
      listPendingAbsences: read,
      decideAbsence: vi.fn().mockRejectedValue({ code: "absence.shifts_changed" }),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    const row = () => find(el, "[data-test=absence-ab1]")!;
    const [remove, keep] = row().querySelectorAll(".muted");
    expect(remove!.textContent).toContain(t("approvals.remove_one"));
    expect(remove!.textContent).toContain("22:00–02:00 (+1)");
    expect(keep!.textContent).toContain(t("approvals.keep_one"));
    expect(keep!.textContent).toContain("09:00–13:00");
    find(el, "[data-test=approve-absence-ab1]")!.click();
    await flush(el);
    expect(api.decideAbsence).toHaveBeenCalledWith("ab1", "approved", preview);
    expect(row().querySelector(".muted")).toBeNull();
    expect(
      find<HTMLElementTagNameMap["wt-banner"]>(el, "#absences-h ~ .list-refusal > wt-banner")
        ?.message,
    ).toBe(codeMessage("absence.shifts_changed"));
  });

  it("approves an absence → calls decideAbsence with 'approved' and reloads the queues", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=approve-absence-ab1]")!.click();
    await flush(el);
    expect(api.decideAbsence).toHaveBeenCalledExactlyOnceWith("ab1", "approved", absence.preview);
    expect(api.listPendingAbsences).toHaveBeenCalledTimes(2);
  });

  it("files at most one absence decision when two buttons are clicked together", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=approve-absence-ab1]")!.click();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=reject-absence-ab1]")!.click();
    await flush(el);
    expect(api.decideAbsence).toHaveBeenCalledExactlyOnceWith("ab1", "approved", absence.preview);
  });
});

describe("approvals-screen — recovery after the server answers again", () => {
  it("clears a failed refresh's message once the server answers again", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=approve-swap-sw1]")).not.toBeNull(),
    );
    vi.mocked(api.listPendingSwaps).mockRejectedValue({ code: "connection.failed" });
    liveData.refresh();
    await vi.waitFor(() => expect(pagePanelText(el)).toBe(cannotReach()));
    vi.mocked(api.listPendingSwaps).mockResolvedValue([swap]);
    liveData.refresh();
    await vi.waitFor(() => expect(panelCount(el)).toBe(0));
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
    await vi.waitFor(() => expect(pagePanelText(el)).toBe(cannotReach()));
    expect(el.shadowRoot!.querySelector("[data-test=approve-swap-sw1]")).toBeNull();
    liveData.refresh();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=approve-swap-sw1]")).not.toBeNull(),
    );
    const text = el.shadowRoot!.textContent ?? "";
    expect(text).toContain("Ana");
    expect(text).toContain("Vacaciones");
    expect(panelCount(el)).toBe(0);
  });

  it("refreshes reattached queues while the staff read recovers", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el, host } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await vi.waitFor(() => expect(api.listPendingSwaps).toHaveBeenCalledOnce());
    el.remove();
    vi.mocked(api.listStaff).mockRejectedValueOnce({ code: "connection.failed" });
    host.appendChild(el);
    await vi.waitFor(() => expect(pagePanelText(el)).toBe(cannotReach()));
    liveData.refresh();
    await vi.waitFor(() => expect(api.listPendingSwaps).toHaveBeenCalledTimes(3));
    expect(api.listPendingAbsences).toHaveBeenCalledTimes(3);
    await vi.waitFor(() => expect(panelCount(el)).toBe(0));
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
      await vi.waitFor(() => expect(pagePanelText(el)).toBe(cannotReach()));
      expect(errorText(el)).toBeUndefined();
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=approve-swap-sw1]")!.click();
      await vi.waitFor(() => expect(api.decideSwap).toHaveBeenCalledOnce());
      await flush(el);
      vi.mocked(api.listPendingSwaps).mockRejectedValue({ code: rereadCode });
      liveData.refresh();
      await vi.waitFor(() => expect(api.listPendingSwaps).toHaveBeenCalledTimes(3));
      await flush(el);
      expect(panelCount(el)).toBe(1);
      expect(errorText(el)).toBe(codeMessage("connection.failed"));
      vi.mocked(api.listPendingSwaps).mockResolvedValue([swap, { ...swap, id: "sw2" }]);
      liveData.refresh();
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-test=swap-sw2]")).not.toBeNull(),
      );
      await flush(el);
      expect(panelCount(el)).toBe(0);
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

describe("approvals-screen — loading and failed loads", () => {
  it.each(["listStaff", "listPendingSwaps", "listPendingAbsences"] as const)(
    "draws grey shapes, and no queue, while %s is the one read still out",
    async (last) => {
      const waiting = deferred<never[]>();
      const api = stubApi({
        listPendingSwaps: vi.fn().mockResolvedValue([]),
        listPendingAbsences: vi.fn().mockResolvedValue([]),
        [last]: vi.fn(() => waiting.promise),
      });
      const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
      await flush(el);
      const loading = () => find(el, "[data-test=approvals-loading]");
      expect(loading()).not.toBeNull();
      await expect.poll(() => loading()?.querySelectorAll("wt-placeholder").length).toBe(4);
      expect(queueHeadings(el)).toEqual([]);
      expect(find(el, "[data-test=no-swaps]")).toBeNull();
      expect(find(el, "[data-test=no-absences]")).toBeNull();
      waiting.resolve([]);
      await vi.waitFor(() => expect(loading()).toBeNull());
      expect(queueHeadings(el)).toEqual(bothHeadings());
      expect(find(el, "[data-test=no-swaps]")).not.toBeNull();
      expect(find(el, "[data-test=no-absences]")).not.toBeNull();
    },
  );

  it("keeps the shapes after one read has failed while another is still out", async () => {
    const absences = deferred<PendingAbsence[]>();
    const api = stubApi({
      listPendingSwaps: vi.fn().mockRejectedValue({ code: "connection.failed" }),
      listPendingAbsences: vi.fn(() => absences.promise),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    expect(find(el, "[data-test=approvals-loading]")).not.toBeNull();
    expect(panelCount(el)).toBe(0);
    absences.resolve([absence]);
    await vi.waitFor(() => expect(pagePanelText(el)).toBe(cannotReach()));
    expect(find(el, "[data-test=approvals-loading]")).toBeNull();
    expect(find(el, "[data-test=absence-ab1]")).not.toBeNull();
  });

  it("shows the page's panel and no empty sentence when the names fail to load on opening", async () => {
    const api = stubApi({
      listStaff: vi.fn().mockRejectedValue({ code: "server.internal" }),
      listPendingSwaps: vi.fn().mockResolvedValue([]),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    expect(pagePanelText(el)).toBe(t("approvals.load_failed"));
    expect(panelCount(el)).toBe(1);
    expect(queueHeadings(el)).toEqual(bothHeadings());
    expect(find(el, "[data-test=no-swaps]")).toBeNull();
    expect(find(el, "[data-test=no-absences]")).toBeNull();
    expect(find(el, "[data-test=absence-ab1]")).toBeNull();
  });

  it("reads only the names again from the page's panel when only the names failed", async () => {
    const api = stubApi({
      listStaff: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue(staff),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    await pressTryAgain(el, "read-error");
    await vi.waitFor(() => expect(find(el, "[data-test=approve-swap-sw1]")).not.toBeNull());
    expect(panelCount(el)).toBe(0);
    expect(api.listStaff).toHaveBeenCalledTimes(2);
    expect(api.listPendingSwaps).toHaveBeenCalledTimes(1);
    expect(api.listPendingAbsences).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      read: "listPendingSwaps",
      other: "listPendingAbsences",
      panel: "swaps-read-error",
      heading: "swaps-h",
      subject: "approvals.swaps_failed",
      row: "swap-sw1",
      empty: "no-swaps",
      otherRow: "absence-ab1",
    },
    {
      read: "listPendingAbsences",
      other: "listPendingSwaps",
      panel: "absences-read-error",
      heading: "absences-h",
      subject: "approvals.absences_failed",
      row: "absence-ab1",
      empty: "no-absences",
      otherRow: "swap-sw1",
    },
  ] as const)(
    "shows a panel in the queue when $read fails for its own reason, and Try again repeats only it",
    async ({ read, other, panel, heading, subject, row, empty, otherRow }) => {
      const answer = read === "listPendingSwaps" ? [swap] : [absence];
      const api = stubApi({
        [read]: vi
          .fn()
          .mockRejectedValueOnce({ code: "server.internal" })
          .mockResolvedValue(answer),
      });
      const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
      await flush(el);
      const shown = find(el, `[data-test=${panel}]`)!;
      expect(shown.querySelector("[role=alert]")!.textContent!.trim()).toBe(t(subject));
      expect(shown.querySelector(".first-read-notice.inline")).not.toBeNull();
      expect(shown.previousElementSibling!.id).toBe(heading);
      expect(panelCount(el)).toBe(1);
      expect(find(el, `[data-test=${empty}]`)).toBeNull();
      expect(find(el, `[data-test=${otherRow}]`)).not.toBeNull();

      await pressTryAgain(el, panel);
      await vi.waitFor(() => expect(find(el, `[data-test=${row}]`)).not.toBeNull());
      expect(panelCount(el)).toBe(0);
      await vi.waitFor(() => expect(el.shadowRoot!.activeElement?.localName).toBe("h1"));
      expect(api[read]).toHaveBeenCalledTimes(2);
      expect(api[other]).toHaveBeenCalledTimes(1);
      expect(api.listStaff).toHaveBeenCalledTimes(1);
    },
  );

  it("shows one panel when neither queue can reach the box, and its Try again repeats both", async () => {
    const api = stubApi({
      listPendingSwaps: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue([swap]),
      listPendingAbsences: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue([absence]),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    expect(pagePanelText(el)).toBe(cannotReach());
    expect(panelCount(el)).toBe(1);
    expect(find(el, "[data-test=read-error] [data-stage=unreachable].inline")).not.toBeNull();
    expect(queueHeadings(el)).toEqual(bothHeadings());
    expect(find(el, "[data-test=no-swaps]")).toBeNull();
    expect(find(el, "[data-test=no-absences]")).toBeNull();

    await pressTryAgain(el, "read-error");
    await vi.waitFor(() => expect(find(el, "[data-test=swap-sw1]")).not.toBeNull());
    await vi.waitFor(() => expect(find(el, "[data-test=absence-ab1]")).not.toBeNull());
    expect(panelCount(el)).toBe(0);
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement?.localName).toBe("h1"));
    expect(api.listPendingSwaps).toHaveBeenCalledTimes(2);
    expect(api.listPendingAbsences).toHaveBeenCalledTimes(2);
    expect(api.listStaff).toHaveBeenCalledTimes(1);
  });

  it("says the box cannot be reached when one queue cannot reach it and the names fail otherwise", async () => {
    const api = stubApi({
      listStaff: vi.fn().mockRejectedValue({ code: "server.internal" }),
      listPendingAbsences: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    expect(pagePanelText(el)).toBe(cannotReach());
    expect(panelCount(el)).toBe(1);
    await pressTryAgain(el, "read-error");
    await vi.waitFor(() => expect(api.listStaff).toHaveBeenCalledTimes(2));
    expect(api.listPendingAbsences).toHaveBeenCalledTimes(2);
    expect(api.listPendingSwaps).toHaveBeenCalledTimes(1);
  });

  it.each([
    { code: "connection.failed", panel: "read-error" },
    { code: "server.internal", panel: "swaps-read-error" },
  ])(
    "keeps the rows usable and ungreyed when a later read fails with $code",
    async ({ code, panel }) => {
      const liveData = new LiveData();
      const api = Object.assign(stubApi(), { liveData });
      const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
      await vi.waitFor(() => expect(find(el, "[data-test=swap-sw1]")).not.toBeNull());
      vi.mocked(api.listPendingSwaps).mockRejectedValue({ code });
      liveData.refresh();
      await vi.waitFor(() => expect(find(el, `[data-test=${panel}]`)).not.toBeNull());
      expect(panelCount(el)).toBe(1);
      const approve = find(el, "[data-test=approve-swap-sw1]")!;
      for (let at: HTMLElement | null = approve; at; at = at.parentElement)
        expect(getComputedStyle(at).opacity).toBe("1");
      expect(find(el, `[data-test=${panel}]`)!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        find(el, "[data-test=swap-sw1]")!.getBoundingClientRect().top,
      );
      await userEvent.click(approve);
      expect(api.decideSwap).toHaveBeenCalledExactlyOnceWith("sw1", "approved");
    },
  );

  it("says no queue is empty while the names' later read is failing", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi({ listPendingSwaps: vi.fn().mockResolvedValue([]) }), {
      liveData,
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await vi.waitFor(() => expect(find(el, "[data-test=no-swaps]")).not.toBeNull());
    vi.mocked(api.listStaff).mockRejectedValue({ code: "server.internal" });
    liveData.refresh();
    await vi.waitFor(() => expect(pagePanelText(el)).toBe(t("approvals.load_failed")));
    expect(find(el, "[data-test=no-swaps]")).toBeNull();
    expect(find(el, "[data-test=absence-ab1]")).not.toBeNull();
  });

  it("shows the panel, not a refusal, when a decision is made and the read after it fails", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    vi.mocked(api.listPendingAbsences).mockRejectedValue({ code: "server.internal" });
    find(el, "[data-test=approve-absence-ab1]")!.click();
    await vi.waitFor(() => expect(find(el, "[data-test=absences-read-error]")).not.toBeNull());
    expect(api.decideAbsence).toHaveBeenCalledOnce();
    expect(errorText(el)).toBeUndefined();
    expect(
      (find(el, "[data-test=approve-absence-ab1]") as HTMLElement & { disabled: boolean }).disabled,
    ).toBe(false);
  });

  it.each([
    {
      decided: "approve-swap-sw1",
      failing: "listPendingSwaps",
      panel: "swaps-read-error",
      held: "listPendingAbsences",
      other: "approve-absence-ab1",
    },
    {
      decided: "approve-absence-ab1",
      failing: "listPendingAbsences",
      panel: "absences-read-error",
      held: "listPendingSwaps",
      other: "approve-swap-sw1",
    },
  ] as const)(
    "lets the next decision be made when $failing fails after $decided while $held is still out",
    async ({ decided, failing, panel, held, other }) => {
      const api = stubApi();
      const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
      await flush(el);
      const stillOut = deferred<never[]>();
      vi.mocked(api[failing]).mockRejectedValue({ code: "server.internal" });
      vi.mocked(api[held]).mockReturnValue(stillOut.promise);
      const disabled = () =>
        (find(el, `[data-test=${other}]`) as HTMLElement & { disabled: boolean }).disabled;
      find(el, `[data-test=${decided}]`)!.click();
      await el.updateComplete;
      expect(disabled()).toBe(true);
      await vi.waitFor(() => expect(find(el, `[data-test=${panel}]`)).not.toBeNull());
      await flush(el);
      expect(api[held]).toHaveBeenCalledTimes(2);
      expect(disabled()).toBe(false);

      stillOut.reject({ code: "server.internal" });
      await vi.waitFor(() => expect(panelCount(el)).toBe(2));
      expect(errorText(el)).toBeUndefined();
    },
  );

  it("shows a refused absence only under Absences", async () => {
    const api = stubApi({
      decideAbsence: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    find(el, "[data-test=approve-absence-ab1]")!.click();
    await flush(el);
    expect(
      find<HTMLElementTagNameMap["wt-banner"]>(el, "#absences-h + .list-refusal > wt-banner")
        ?.message,
    ).toBe(codeMessage("connection.failed"));
    expect(errorText(el)).toBeUndefined();
  });

  it("keeps a refused decision's line through Try again, whether the read fails again or succeeds", async () => {
    const api = stubApi({
      decideSwap: vi.fn().mockRejectedValue({ code: "swap.not_decidable" }),
      listPendingAbsences: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    find(el, "[data-test=approve-swap-sw1]")!.click();
    await flush(el);
    const refusal = codeMessage("swap.not_decidable");
    expect(refusal.endsWith(".")).toBe(true);
    expect(errorText(el)).toBe(refusal);

    await pressTryAgain(el, "absences-read-error");
    await vi.waitFor(() => expect(api.listPendingAbsences).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(panelCount(el)).toBe(1);
    expect(errorText(el)).toBe(refusal);

    vi.mocked(api.listPendingAbsences).mockResolvedValue([absence]);
    await pressTryAgain(el, "absences-read-error");
    await vi.waitFor(() => expect(panelCount(el)).toBe(0));
    expect(errorText(el)).toBe(refusal);
    el.shadowRoot!.querySelector(".list-refusal > wt-banner")!.dispatchEvent(
      new CustomEvent("wt-close"),
    );
    await flush(el);
    expect(errorText(el)).toBeUndefined();
  });
});
