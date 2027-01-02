import { useLocale } from "../testing/locale-setup.js";
import { MOVED_PRESS_GUARD_MS } from "@waitron/ui/src/busy-press.js";
import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget, streamsOver } from "../widgets/test-helpers.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { absenceKindName } from "../i18n/domain.js";
import { fill, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { DashboardApi } from "../api/client.js";
import type { PendingAbsence, PendingSwap } from "../api/staff-api.js";
import { ApprovalsScreen } from "./approvals-screen.js";

useLocale("es-ES");

const swap: PendingSwap = {
  requester: "Ana Ruiz",
  offeredTo: "Ben Carter",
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
  displayName: "Ana Ruiz",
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
    listStaff: vi.fn(),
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
  [...el.shadowRoot!.querySelectorAll("h2")].map((heading) => heading.textContent?.trim());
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

it("names both swap partners and a suspended absence requester without reading the staff directory", async () => {
  const api = stubApi({
    listStaff: vi.fn().mockRejectedValue({ code: "permission.denied" }),
    listPendingAbsences: vi
      .fn()
      .mockResolvedValue([{ ...absence, personId: "suspended", displayName: "Sam Lee" }]),
  });
  const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
  await flush(el);
  expect(api.listStaff).not.toHaveBeenCalled();
  expect(find(el, "[data-test=absence-ab1]")?.textContent).toContain("Sam Lee");
  const text = find(el, "[data-test=swap-sw1]")?.textContent;
  expect(text).toContain("Ben Carter");
  expect(text).toContain("Ana Ruiz");
  expect(panelCount(el)).toBe(0);
});

it("shows the holiday result for each year, including excess and unknown balances", async () => {
  setLocale("en-GB");
  const api = stubApi({
    listPendingAbsences: vi.fn().mockResolvedValue([
      {
        ...absence,
        startsOn: "2026-12-30",
        endsOn: "2027-01-03",
        holidayBalances: [
          { year: 2026, left: 3 },
          { year: 2027, left: 30 },
        ],
      },
      {
        ...absence,
        id: "excess",
        holidayBalances: [
          { year: 2026, left: -1, allowance: 33, carried: [{ year: 2025, days: 3 }] },
        ],
      },
      {
        ...absence,
        id: "early",
        startsOn: "2025-12-30",
        endsOn: "2026-01-03",
        holidayBalances: [
          { year: 2025, unknown: 2025, countFrom: "2026-11-01" },
          { year: 2026, unknown: 2026, countFrom: "2026-11-01" },
        ],
      },
      {
        ...absence,
        id: "unknown",
        startsOn: "2026-12-30",
        endsOn: "2027-01-03",
        holidayBalances: [
          { year: 2026, unknown: 2026, countFrom: "2026-11-01" },
          { year: 2027, left: 27, unknown: 2026, countFrom: "2026-11-01" },
        ],
      },
    ]),
  });
  const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
  await flush(el);
  const text = (id: string) => find(el, `[data-test=absence-${id}]`)!.textContent;
  expect(text("ab1")).toContain("2026 · 3 days of holiday would be left");
  expect(text("ab1")).toContain("2027 · 30 days of holiday would be left");
  expect(text("excess")).toContain("1 day more than the 33 for 2026, 3 of them from 2025");
  expect(text("early")).toContain("Days left of 2025 not known");
  expect(text("early")).toContain("Days left of 2026 not known");
  expect(text("unknown")).toContain("2027 · 27 days of holiday would be left");
  expect(text("unknown")!.indexOf("2027 · 27")).toBeLessThan(
    text("unknown")!.indexOf("Days left of 2026"),
  );
  expect(text("unknown")?.match(/Days left of 2026/g)).toHaveLength(1);
  expect(text("unknown")?.replace(/\s+/g, " ")).toContain(
    "Days left of 2026 not known: holiday taken before 1 Nov 2026 not entered",
  );
});

it("orders swaps and absences by the day affected and shows the employee’s note", async () => {
  const api = stubApi({
    listPendingSwaps: async () => [
      swap,
      { ...swap, id: "early", fromShift: { ...swap.fromShift, startsAt: "2026-12-05T18:00:00Z" } },
    ],
    listPendingAbsences: async () => [
      absence,
      { ...absence, id: "early", startsOn: "2026-03-01", note: null },
    ],
  });
  const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
  await flush(el);
  expect(
    [...el.shadowRoot!.querySelectorAll("li[data-test]")].map((row) =>
      row.getAttribute("data-test"),
    ),
  ).toEqual(["swap-early", "swap-sw1", "absence-early", "absence-ab1"]);
  expect(find(el, "[data-test=absence-ab1]")?.textContent).toContain("«trip»");
});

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
    expect(row.textContent).toContain(
      fill("approvals.instead", { a: "Ben Carter", b: "Ana Ruiz" }),
    );
    expect(row.textContent).not.toContain("Turno a cambio");
    const parts = [...row.querySelectorAll(".shift-part")];
    expect(parts.map((part) => part.textContent)).toEqual(["lun 7 dic", "22:00–02:00 (+1)"]);
    const [pausedDate, pausedHours] = el.shadowRoot!.querySelectorAll(
      "[data-test=swap-sw2] .shift-part",
    );
    expect(pausedDate!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      pausedHours!.getBoundingClientRect().top,
    );
    await page.viewport(1280, 844);
    expect.soft(row.getBoundingClientRect().width).toBe(760);
    expect.soft(parts.map((part) => getComputedStyle(part).fontSize)).toEqual(["14px", "14px"]);
    const namesSize = parseFloat(getComputedStyle(row.querySelector("h3")!).fontSize);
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

  it("names the request on each decision button", async () => {
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", {
      api: stubApi(),
    });
    await flush(el);
    for (const [id, request] of [
      ["swap-sw1", fill("approvals.instead", { a: "Ben Carter", b: "Ana Ruiz" }) + ", lun 7 dic"],
      ["absence-ab1", "Ana Ruiz, " + absenceKindName("holiday") + ", 2–4\u00a0mar\u00a02026"],
    ]) {
      const buttons = find(el, '[data-test="' + id + '"]')!.querySelectorAll("wt-button");
      expect(buttons).toHaveLength(2);
      expect(buttons[1]!.dataset.test).toBe("approve-" + id);
      expect(buttons[1]!.getBoundingClientRect().right).toBeCloseTo(
        buttons[1]!.parentElement!.getBoundingClientRect().right,
        0,
      );
      for (const button of buttons) {
        expect(button.shadowRoot!.querySelector("button")!.ariaLabel).toBe(
          `${button.textContent!.trim().replace("…", "")}: ${request}`,
        );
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
      fill("approvals.instead", { a: "Ana Ruiz", b: "Ben Carter" }) + " mié 9 dic 00:00–13:15",
    );
    const decline = find(el, "[data-test=reject-swap-sw1]")!;
    expect(decline.ariaLabel).toContain("mié 9 dic");
    decline.click();
    await flush(el);
    const modal = find(el, "wt-modal")!;
    expect(modal.getAttribute("description")?.split("\n")).toEqual([
      fill("approvals.instead", { a: "Ben Carter", b: "Ana Ruiz" }) +
        " · lun 7 dic · 22:00\u2060–\u206002:00 (+1)",
      fill("approvals.instead", { a: "Ana Ruiz", b: "Ben Carter" }) +
        " · mié 9 dic · 00:00\u2060–\u206013:15",
    ]);
    expect(
      getComputedStyle(modal.shadowRoot!.querySelector('[part="description"]')!).whiteSpace,
    ).toBe("pre-line");
  });

  it("moves focus to the next absence name instead of its Approve button", async () => {
    const next = { ...absence, id: "ab2", displayName: "Ben Carter" };
    const api = stubApi({
      listPendingAbsences: vi.fn().mockResolvedValueOnce([absence, next]).mockResolvedValue([next]),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    await userEvent.click(find(el, "[data-test=approve-absence-ab1]")!);
    await flush(el);
    expect(el.shadowRoot!.activeElement).toBe(find(el, "[data-test=absence-ab2] h3"));
  });

  it("holds the request pushed down into another request's place", async () => {
    const api = stubApi({
      listPendingSwaps: vi
        .fn()
        .mockResolvedValueOnce([swap])
        .mockResolvedValue([{ ...swap, id: "new" }, swap]),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    find(el, "[data-test=approve-absence-ab1]")!.click();
    await flush(el);
    find(el, "[data-test=approve-swap-sw1]")!.click();
    expect(api.decideSwap).not.toHaveBeenCalled();
  });

  it("leaves focus with the manager if they moved on before the answer", async () => {
    const api = stubApi({
      listPendingSwaps: vi.fn().mockResolvedValueOnce([swap]).mockResolvedValue([]),
    });
    const { el, host } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    const input = host.appendChild(document.createElement("input"));
    find(el, "[data-test=approve-swap-sw1]")!.click();
    input.focus();
    await flush(el);
    expect(document.activeElement).toBe(input);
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

  it("holds the absence that moves under a swap, then focuses the title after the last decision", async () => {
    const api = stubApi({
      listPendingSwaps: vi.fn().mockResolvedValueOnce([swap]).mockResolvedValue([]),
      listPendingAbsences: vi
        .fn()
        .mockResolvedValueOnce([absence])
        .mockResolvedValueOnce([absence])
        .mockResolvedValue([]),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    find(el, "[data-test=approve-swap-sw1]")!.click();
    await flush(el);
    const next = find(el, "[data-test=approve-absence-ab1]")!;
    next.click();
    expect(api.decideAbsence).not.toHaveBeenCalled();
    expect(el.shadowRoot!.activeElement).toBe(find(el, "h3"));
    await new Promise((resolve) => setTimeout(resolve, 850));
    next.click();
    await flush(el);
    expect(api.decideAbsence).toHaveBeenCalledOnce();
    expect(el.shadowRoot!.activeElement).toBe(find(el, "h1"));
  });

  it("approves a swap → calls decideSwap and reloads both queues", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=approve-swap-sw1]")!.click();
    await flush(el);
    expect(api.decideSwap).toHaveBeenCalledWith("sw1", "approved");
    const swap = fill("approvals.instead", { a: "Ben Carter", b: "Ana Ruiz" });
    expect(el.shadowRoot!.querySelector("wt-toast")?.message).toBe(
      fill("approvals.swap_approved", { swap }),
    );
    expect(api.listPendingSwaps).toHaveBeenCalledTimes(2); // both queues reloaded via #loadQueues
    expect(api.listPendingAbsences).toHaveBeenCalledTimes(2);
    expect(api.listStaff).not.toHaveBeenCalled();
    vi.mocked(api.decideAbsence).mockRejectedValueOnce({ code: "absence.shifts_changed" });
    find(el, "[data-test=approve-absence-ab1]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("wt-toast")?.open).toBe(false);
  });

  it.each(["swap", "absence"] as const)(
    "names the readers and sends the %s decline reason",
    async (kind) => {
      const api = stubApi();
      const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
      await flush(el);
      const isSwap = kind === "swap";
      find(el, isSwap ? "[data-test=reject-swap-sw1]" : "[data-test=reject-absence-ab1]")!.click();
      await flush(el);
      const field = el.shadowRoot!.querySelector("wt-textarea");
      expect(field?.label).toBe(
        isSwap
          ? fill("approvals.swap_reason", { a: "Ana", b: "Ben" })
          : fill("approvals.reason", { name: "Ana" }),
      );
      await userEvent.fill(
        page.elementLocator(field!.shadowRoot!.querySelector("textarea")!),
        " No cover ",
      );
      find(el, "[data-confirm-decline]")!.click();
      await flush(el);
      if (isSwap)
        expect(api.decideSwap).toHaveBeenCalledExactlyOnceWith("sw1", "rejected", "No cover");
      else
        expect(api.decideAbsence).toHaveBeenCalledExactlyOnceWith(
          "ab1",
          "rejected",
          undefined,
          "No cover",
        );
    },
  );

  it("rejects an absence → calls decideAbsence with 'rejected'", async () => {
    const api = stubApi();
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=reject-absence-ab1]")!.click();
    await flush(el);
    expect(api.decideAbsence).not.toHaveBeenCalled();
    expect(find(el, "wt-modal")?.getAttribute("heading")).toContain("Ana Ruiz");
    expect(find(el, "wt-modal")?.getAttribute("description")).toBe(
      absenceKindName("holiday") + " · 2–4 mar 2026",
    );
    find(el, "[data-confirm-decline]")!.click();
    await flush(el);
    expect(api.decideAbsence).toHaveBeenCalledWith("ab1", "rejected");
    expect(el.shadowRoot!.querySelector("wt-toast")?.message).toBe(
      fill("approvals.absence_declined", { name: "Ana Ruiz", days: "2–4 mar 2026" }),
    );
  });

  it("removes a withdrawn swap and identifies it in the refusal", async () => {
    const api = stubApi({
      decideSwap: vi.fn().mockRejectedValue({ code: "swap.not_found" }),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    await userEvent.click(find(el, "[data-test=reject-swap-sw1]")!);
    await userEvent.click(find(el, "[data-confirm-decline]")!);
    await flush(el);
    expect(find(el, "wt-modal")).toBeNull();
    expect(find(el, "[data-test=swap-sw1]")).toBeNull();
    expect(errorText(el)).toBe(
      fill("approvals.swap_gone", {
        swap: fill("approvals.instead", { a: "Ben Carter", b: "Ana Ruiz" }),
        day: "lun 7 dic",
      }),
    );
  });

  it("keeps focus off Approve when a live update removes the open swap", async () => {
    const liveData = new LiveData();
    const api = stubApi({
      liveData,
      decideSwap: vi.fn().mockRejectedValue({
        code: "swap.not_decidable",
        params: { displayName: "Jo Lee", decision: "rejected" },
      }),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    await userEvent.click(find(el, "[data-test=reject-swap-sw1]")!);
    vi.mocked(api.listPendingSwaps).mockResolvedValue([]);
    liveData.refresh();
    await expect.poll(() => find(el, "#swaps-h")).toBeNull();
    await userEvent.click(find(el, "[data-confirm-decline]")!);
    await flush(el);
    expect(el.shadowRoot!.activeElement).toBe(find(el, "[data-test=absence-ab1] h3"));
  });

  it("names the first manager on matching approval and moves to the next name", async () => {
    const api = stubApi({
      decideSwap: vi.fn().mockRejectedValue({
        code: "swap.not_decidable",
        params: { displayName: "Jo Lee", decision: "approved" },
      }),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    await userEvent.click(find(el, "[data-test=approve-swap-sw1]")!);
    await flush(el);
    expect(el.shadowRoot!.querySelector("wt-toast")?.message).toBe(
      fill("approvals.swap_already_approved", {
        manager: "Jo Lee",
        swap: fill("approvals.instead", { a: "Ben Carter", b: "Ana Ruiz" }),
      }),
    );
    expect(find(el, "#swaps-h")).toBeNull();
    expect(el.shadowRoot!.activeElement).toBe(find(el, "[data-test=absence-ab1] h3")!);
  });

  it("keeps the opposite decision by the title after the last absence goes", async () => {
    const api = stubApi({
      listPendingSwaps: vi.fn().mockResolvedValue([]),
      decideAbsence: vi.fn().mockRejectedValue({
        code: "absence.not_found",
        params: { displayName: "Jo Lee", decision: "rejected" },
      }),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    await userEvent.click(find(el, "[data-test=approve-absence-ab1]")!);
    await flush(el);
    expect(find(el, "#absences-h")).toBeNull();
    const banner = el.shadowRoot!.querySelector("wt-banner")!;
    expect(banner.tone).toBe("warning");
    expect(banner.message).toBe(
      fill("approvals.absence_already_declined", {
        manager: "Jo Lee",
        name: "Ana Ruiz",
        days: "2–4 mar 2026",
      }),
    );
    expect(el.shadowRoot!.activeElement).toBe(find(el, "h1"));
    banner.dispatchEvent(new CustomEvent("wt-close"));
    await flush(el);
    expect(find(el, "wt-banner")).toBeNull();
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

  it("shows a single empty card when both queues are empty", async () => {
    const api = stubApi({
      listPendingSwaps: vi.fn().mockResolvedValue([]),
      listPendingAbsences: vi.fn().mockResolvedValue([]),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    expect(queueHeadings(el)).toEqual([]);
    const messages = el.shadowRoot!.querySelectorAll("wt-card .empty-read-message");
    expect(messages).toHaveLength(1);
    expect(messages[0]!.textContent).toBe(t("approvals.empty"));
    const frame = getComputedStyle(
      messages[0]!.closest("wt-card")!.shadowRoot!.querySelector(".card")!,
    );
    expect(frame.borderTopWidth).toBe("1px");
    expect(frame.borderTopLeftRadius).toBe(
      getComputedStyle(el).getPropertyValue("--wt-radius-lg").trim(),
    );
    expect(frame.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  });

  it("counts actionable requests and keeps paused swaps visible", async () => {
    const api = stubApi({
      listPendingSwaps: vi.fn().mockResolvedValue([swap, { ...swap, id: "paused", paused: true }]),
      listPendingAbsences: vi.fn().mockResolvedValue([absence, { ...absence, id: "second" }]),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    expect(queueHeadings(el)).toEqual(bothHeadings());
    expect(find(el, "[data-test=swap-paused]")).not.toBeNull();
    expect(
      [
        ...el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-count-badge"]>(
          "h2 wt-count-badge",
        ),
      ].map((badge) => badge.count),
    ).toEqual([1, 2]);
  });

  it("omits an empty section when the other list has requests", async () => {
    for (const [read, heading] of [
      ["listPendingSwaps", "approvals.absences_title"],
      ["listPendingAbsences", "approvals.swaps_title"],
    ] as const) {
      const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", {
        api: stubApi({ [read]: vi.fn().mockResolvedValue([]) }),
      });
      await flush(el);
      expect(queueHeadings(el)).toEqual([t(heading)]);
      expect(find(el, ".empty-read-message")).toBeNull();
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
    const decline = find(el, "[data-test=reject-absence-ab1]")!;
    await userEvent.click(decline);
    await flush(el);
    expect(api.decideAbsence).not.toHaveBeenCalled();
    expect(find(el, "wt-modal")?.getAttribute("heading")).toContain("Ana Ruiz");
    await userEvent.click(find(el, "[data-confirm-decline]")!);
    await flush(el);
    expect(api.decideAbsence).toHaveBeenCalledWith("ab1", "rejected");
    expect((el as unknown as { errorKey: string | null }).errorKey).toBe("absence.not_found");
    expect(el.shadowRoot!.activeElement).toBe(decline);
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
  it("keeps Cancel available when someone else decides the last swap during Decline", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi({ listPendingAbsences: vi.fn().mockResolvedValue([]) }), {
      liveData,
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", {
      api,
      embedded: true,
    });
    await flush(el);
    await userEvent.click(find(el, "[data-test=reject-swap-sw1]")!);
    const cancel = find(el, "[data-cancel-decline]")!;
    vi.mocked(api.listPendingSwaps).mockResolvedValue([]);
    liveData.refresh();
    await expect.poll(() => find(el, "[data-test=swap-sw1]")).toBeNull();
    await expect.element(cancel).toBeVisible();
    await userEvent.click(cancel);
    await expect.poll(() => find(el, "wt-modal")).toBeNull();
    expect(el.hidden).toBe(true);
    expect(api.decideSwap).not.toHaveBeenCalled();
  });

  it.each(["swap", "absence"] as const)(
    "keeps a failed %s decline open for retry",
    async (kind) => {
      const api = stubApi();
      const send = kind === "swap" ? api.decideSwap : api.decideAbsence;
      vi.mocked(send).mockRejectedValueOnce({ code: "connection.failed" });
      const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
      await flush(el);
      await userEvent.click(
        find(
          el,
          kind === "swap" ? "[data-test=reject-swap-sw1]" : "[data-test=reject-absence-ab1]",
        )!,
      );
      const field = el.shadowRoot!.querySelector("wt-textarea")!;
      await userEvent.fill(
        page.elementLocator(field.shadowRoot!.querySelector("textarea")!),
        "No cover",
      );
      await userEvent.click(find(el, "[data-confirm-decline]")!);
      const actions = () =>
        el.shadowRoot!.querySelector("wt-modal[open]")?.querySelector("wt-form-actions");
      await expect.poll(() => actions()?.error).toBe(codeMessage("connection.failed"));
      expect(el.shadowRoot!.querySelector("wt-textarea")?.value).toBe("No cover");
      await userEvent.click(find(el, "[data-confirm-decline]")!);
      await expect.poll(() => find(el, "wt-modal")).toBeNull();
      expect(vi.mocked(send).mock.calls[1]?.at(-1)).toBe("No cover");
    },
  );

  it("rejects a swap → calls decideSwap with 'rejected' and reloads the queues", async () => {
    const reload = deferred<never[]>();
    const api = stubApi({
      listPendingSwaps: vi.fn().mockResolvedValueOnce([swap]).mockReturnValue(reload.promise),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    const opener = find(el, "[data-test=reject-swap-sw1]")!;
    await userEvent.click(opener);
    await flush(el);
    expect(api.decideSwap).not.toHaveBeenCalled();
    expect(find(el, "wt-modal")?.getAttribute("description")).toContain("Ben Carter");
    find(el, "[data-cancel-decline]")!.click();
    await flush(el);
    await expect.poll(() => find(el, "wt-modal")).toBeNull();
    await expect.poll(() => el.shadowRoot!.activeElement === opener).toBe(true);
    expect(api.decideSwap).not.toHaveBeenCalled();
    find(el, "[data-test=reject-swap-sw1]")!.click();
    await flush(el);
    find(el, "[data-confirm-decline]")!.click();
    await flush(el);
    expect(api.decideSwap).toHaveBeenCalledExactlyOnceWith("sw1", "rejected");
    expect(api.listPendingSwaps).toHaveBeenCalledTimes(2);
    expect.soft(find(el, "wt-modal[open]")).toBeNull();
    reload.resolve([]);
    await flush(el);
    await new Promise((resolve) => setTimeout(resolve, MOVED_PRESS_GUARD_MS + 100));
    await userEvent.keyboard("{Enter}");
    expect(api.decideAbsence).not.toHaveBeenCalled();
    expect(el.shadowRoot!.activeElement).toBe(find(el, "[data-test=absence-ab1] h3"));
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

  it("refreshes both names when a schedule manager receives a name change", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await vi.waitFor(() =>
      expect(find(el, "[data-test=swap-sw1]")?.textContent).toContain("Ana Ruiz"),
    );
    vi.mocked(api.listPendingSwaps).mockResolvedValue([{ ...swap, requester: "Ann Ruiz" }]);
    vi.mocked(api.listPendingAbsences).mockResolvedValue([{ ...absence, displayName: "Ann Ruiz" }]);
    liveData.refresh();
    await vi.waitFor(() =>
      expect(find(el, "[data-test=swap-sw1]")?.textContent).toContain("Ann Ruiz"),
    );
    expect(find(el, "[data-test=absence-ab1]")?.textContent).toContain("Ann Ruiz");
    expect(api.listStaff).not.toHaveBeenCalled();
  });

  it("refreshes reattached queues while the absence read recovers", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el, host } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await vi.waitFor(() => expect(api.listPendingSwaps).toHaveBeenCalledOnce());
    el.remove();
    vi.mocked(api.listPendingAbsences).mockRejectedValueOnce({ code: "connection.failed" });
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

it("starts one stream for both queues and their names", async () => {
  const liveData = new LiveData();
  const { streams, liveUpdates } = streamsOver(liveData);
  const api = stubApi({ liveData });
  const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
  try {
    liveUpdates.start();
    await flush(el);
    expect(streams).toHaveLength(1);
    expect(decodeURIComponent(streams[0]!.url)).toContain('"type":"absences"');
    expect(decodeURIComponent(streams[0]!.url)).toContain('"type":"shift_swaps"');
    expect(decodeURIComponent(streams[0]!.url)).toContain('"type":"shifts"');
    expect(decodeURIComponent(streams[0]!.url)).toContain('"type":"persons"');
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
  it.each(["listPendingSwaps", "listPendingAbsences"] as const)(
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
      expect(find(el, ".empty-read-message")).toBeNull();
      waiting.resolve([]);
      await vi.waitFor(() => expect(loading()).toBeNull());
      expect(queueHeadings(el)).toEqual([]);
      expect(find(el, ".empty-read-message")).not.toBeNull();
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

  it.each([
    {
      read: "listPendingSwaps",
      other: "listPendingAbsences",
      panel: "swaps-read-error",
      heading: "swaps-h",
      subject: "approvals.swaps_failed",
      row: "swap-sw1",

      otherRow: "absence-ab1",
    },
    {
      read: "listPendingAbsences",
      other: "listPendingSwaps",
      panel: "absences-read-error",
      heading: "absences-h",
      subject: "approvals.absences_failed",
      row: "absence-ab1",

      otherRow: "swap-sw1",
    },
  ] as const)(
    "shows a panel in the queue when $read fails for its own reason, and Try again repeats only it",
    async ({ read, other, panel, heading, subject, row, otherRow }) => {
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
      expect(find(el, `#${heading} wt-count-badge`)).toBeNull();
      expect(find(el, ".empty-read-message")).toBeNull();
      expect(find(el, `[data-test=${otherRow}]`)).not.toBeNull();

      await pressTryAgain(el, panel);
      await vi.waitFor(() => expect(find(el, `[data-test=${row}]`)).not.toBeNull());
      expect(panelCount(el)).toBe(0);
      await vi.waitFor(() => expect(el.shadowRoot!.activeElement?.localName).toBe("h1"));
      expect(api[read]).toHaveBeenCalledTimes(2);
      expect(api[other]).toHaveBeenCalledTimes(1);
      expect(api.listStaff).not.toHaveBeenCalled();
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
    expect(queueHeadings(el)).toEqual([]);
    expect(find(el, ".empty-read-message")).toBeNull();

    await pressTryAgain(el, "read-error");
    await vi.waitFor(() => expect(find(el, "[data-test=swap-sw1]")).not.toBeNull());
    await vi.waitFor(() => expect(find(el, "[data-test=absence-ab1]")).not.toBeNull());
    expect(panelCount(el)).toBe(0);
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement?.localName).toBe("h1"));
    expect(api.listPendingSwaps).toHaveBeenCalledTimes(2);
    expect(api.listPendingAbsences).toHaveBeenCalledTimes(2);
    expect(api.listStaff).not.toHaveBeenCalled();
  });

  it("says the box cannot be reached and retries only the unreachable queue", async () => {
    const api = stubApi({
      listPendingAbsences: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    expect(pagePanelText(el)).toBe(cannotReach());
    expect(panelCount(el)).toBe(1);
    await pressTryAgain(el, "read-error");
    await vi.waitFor(() => expect(api.listPendingAbsences).toHaveBeenCalledTimes(2));
    expect(api.listStaff).not.toHaveBeenCalled();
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

  it("says no queue is empty while its later read is failing", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi({ listPendingSwaps: vi.fn().mockResolvedValue([]) }), {
      liveData,
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await vi.waitFor(() => expect(find(el, "[data-test=absence-ab1]")).not.toBeNull());
    vi.mocked(api.listPendingSwaps).mockRejectedValue({ code: "connection.failed" });
    liveData.refresh();
    await vi.waitFor(() => expect(pagePanelText(el)).toBe(cannotReach()));
    expect(find(el, ".empty-read-message")).toBeNull();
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
      expect(disabled()).toBe(false);
      find(el, `[data-test=${other}]`)!.click();
      const send = other === "approve-absence-ab1" ? api.decideAbsence : api.decideSwap;
      expect(send).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(find(el, `[data-test=${panel}]`)).not.toBeNull());
      await flush(el);
      expect(api[held]).toHaveBeenCalledTimes(2);
      expect(disabled()).toBe(false);
      find(el, `[data-test=${other}]`)!.click();
      expect(send).toHaveBeenCalledOnce();

      stillOut.reject({ code: "server.internal" });
      await vi.waitFor(() => expect(panelCount(el)).toBe(2));
      expect(errorText(el)).toBeUndefined();
    },
  );

  it("scrolls a refused absence back into view", async () => {
    const api = stubApi({
      decideAbsence: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    const { el, host } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    host.style.cssText = "height:120px;overflow:auto";
    await flush(el);
    host.scrollTop = host.scrollHeight;
    expect(find(el, "#absences-h")!.getBoundingClientRect().bottom).toBeLessThan(
      host.getBoundingClientRect().top,
    );
    find(el, "[data-test=approve-absence-ab1]")!.click();
    await flush(el);
    expect(find(el, ".list-refusal wt-banner")!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      host.getBoundingClientRect().top,
    );
  });

  it("shows a refused absence only under Absences", async () => {
    const api = stubApi({
      decideAbsence: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    const { el } = await mountWidget<ApprovalsScreen>("dashboard-approvals-screen", { api });
    await flush(el);
    const cardTop = () => find(el, "[data-test=absence-ab1]")!.getBoundingClientRect().top;
    const before = cardTop();
    find(el, "[data-test=approve-absence-ab1]")!.click();
    await flush(el);
    expect(cardTop()).toBe(before);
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
