import { EMPTY_REQUIRED } from "@waitron/ui";
import { useLocale } from "../testing/locale-setup.js";
import { LiveData } from "@waitron/dashboard-kit";
import { hoursText } from "@waitron/dashboard-modules/hours-ui";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget, streamsOver } from "../widgets/test-helpers.js";
import { MyScheduleScreen } from "./my-schedule-screen.js";
import type { DashboardApi } from "../api/client.js";
import type { MyAbsence, MyShift, MySwap, RosterEntry } from "../api/staff-api.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { absenceKindName } from "../i18n/domain.js";
import { codeMessage } from "../i18n/codes.js";

useLocale("es-ES");

const roster: RosterEntry[] = [
  { personId: "me", displayName: "Me" },
  { personId: "col1", displayName: "Colleague" },
];
const shifts: MyShift[] = [
  {
    id: "s1",
    startsAt: "2026-05-04T09:00:00Z",
    startsOffsetMinutes: 0,
    endsAt: "2026-05-04T17:00:00Z",
    endsOffsetMinutes: 0,
    description: "bar",
    rosterVersionId: "rota-week",
    plannedMinutes: 480,
  },
];
const offeredToMe: MySwap = {
  id: "sw-offered",
  requestedByPersonId: "col1",
  fromShiftId: "s2",
  toPersonId: "me",
  toShiftId: "s1",
  fromShift: {
    startsAt: "2026-12-07T21:00:00Z",
    startsOffsetMinutes: 60,
    endsAt: "2026-12-08T00:00:00Z",
    endsOffsetMinutes: 120,
  },
  toShift: shifts[0]!,
  status: "requested",
  createdAt: "2026-05-01T10:00:00Z",
  otherPersonName: "Colleague",
  direction: "offered_to_me",
  paused: false,
};
const requestedByMe: MySwap = {
  id: "sw-mine",
  requestedByPersonId: "me",
  fromShiftId: "s1",
  toPersonId: "col1",
  toShiftId: null,
  fromShift: null,
  toShift: null,
  status: "requested",
  createdAt: "2026-05-02T10:00:00Z",
  otherPersonName: "Colleague",
  direction: "requested_by_me",
  paused: false,
};
const absences: MyAbsence[] = [
  {
    id: "a1",
    personId: "me",
    kind: "holiday",
    startsOn: "2026-06-01",
    endsOn: "2026-06-03",
    status: "requested",
    note: null,
    createdAt: "2026-05-01T10:00:00Z",
  },
];

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    getStaffRoster: vi.fn().mockResolvedValue(roster),
    listMyShifts: vi.fn().mockResolvedValue(shifts),
    listMySwaps: vi.fn().mockResolvedValue([offeredToMe, requestedByMe]),
    listMyAbsences: vi.fn().mockResolvedValue(absences),
    requestSwap: vi.fn().mockResolvedValue({ swapId: "sw9" }),
    acceptSwap: vi.fn().mockResolvedValue(undefined),
    requestAbsence: vi.fn().mockResolvedValue({ absenceId: "ab9" }),
    ...overrides,
  } as unknown as DashboardApi;
}

async function flush(el: MyScheduleScreen): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
}

function selectValue(el: MyScheduleScreen, dataTest: string, value: string): void {
  void chooseOption(el.shadowRoot!.querySelector(`[data-test=${dataTest}]`)!, value);
}

/** `wt-input`'s own `<input>` is in its shadow root, so the widget's `wt-change` is fired directly. */
function setInput(el: MyScheduleScreen, dataTest: string, value: string): void {
  el.shadowRoot!.querySelector(`[data-test=${dataTest}]`)!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
}

function mount(api: DashboardApi): Promise<{ el: MyScheduleScreen }> {
  return mountWidget<MyScheduleScreen>("dashboard-my-schedule-screen", { api, myPersonId: "me" });
}

beforeEach(() => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-05-01T10:00:00Z"));
  return () => clock.mockRestore();
});
afterEach(cleanupWidgets);

describe("my-schedule-screen", () => {
  it("shows the Galician schedule and holiday status", async () => {
    setLocale("gl-ES");
    const { el } = await mount(stubApi());
    await flush(el);
    expect(el.shadowRoot!.querySelector("h1")?.textContent?.trim()).toBe("O meu horario");
    expect(el.shadowRoot!.textContent).toContain("Vacacións");
    expect(el.shadowRoot!.textContent).toContain("Solicitada");
  });

  it("shows both shifts, and updates a withheld offer when a new rota is published", async () => {
    const withheld = { ...offeredToMe, toShift: null, paused: true };
    const api = Object.assign(
      stubApi({
        listMySwaps: vi.fn().mockResolvedValueOnce([withheld]).mockResolvedValue([offeredToMe]),
      }),
      { liveData: new LiveData() },
    );
    const { el } = await mount(api);
    await flush(el);
    const row = el.shadowRoot!.querySelector("[data-test=swap-sw-offered]")!;
    expect(row.textContent).toContain(codeMessage("swap.shift_unavailable"));
    expect(row.querySelector("[data-test=accept-sw-offered]")).toBeNull();
    api.liveData.invalidate([{ type: "roster_versions", id: "new-rota" }]);
    await vi.waitFor(() =>
      expect(row.textContent?.replace(/\s+/g, " ")).toContain(
        "Turno a cambio: lun 4 may 09:00–17:00",
      ),
    );
    expect(row.textContent?.replace(/\s+/g, " ")).toContain("lun 7 dic 22:00–02:00 (+1)");
    expect(row.querySelector("[data-test=accept-sw-offered]")).not.toBeNull();
  });

  it("asks for shifts from the local date just after midnight", async () => {
    // 00:30 on 5 May in Madrid. This browser is fixed to UTC, so Date's local day is stood in for.
    vi.setSystemTime("2026-05-04T22:30:00Z");
    const localDay = vi.spyOn(Date.prototype, "getDate").mockImplementation(function (this: Date) {
      return new Date(this.getTime() + 2 * 3_600_000).getUTCDate();
    });
    onTestFinished(() => {
      localDay.mockRestore();
      vi.useRealTimers();
    });
    const api = stubApi({
      listMyShifts: vi.fn().mockResolvedValue([
        { ...shifts[0], id: "ended" },
        {
          ...shifts[0],
          id: "running",
          startsAt: "2026-05-04T17:00:00Z",
          endsAt: "2026-05-05T00:00:00Z",
        },
      ]),
    });
    const { el } = await mount(api);
    await flush(el);
    expect(api.listMyShifts).toHaveBeenCalledExactlyOnceWith("2026-05-04", "2026-05-19");
    expect(
      Array.from(el.shadowRoot!.querySelectorAll("[data-test^=shift-]"), (row) =>
        row.getAttribute("data-test"),
      ),
    ).toEqual(["shift-running"]);
  });

  it("registers as a custom element", () => {
    expect(customElements.get("dashboard-my-schedule-screen")).toBe(MyScheduleScreen);
  });

  it("loads and renders the three lists, resolving colleague names via the roster", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await flush(el);
    expect(api.getStaffRoster).toHaveBeenCalledTimes(1);
    expect(api.listMyShifts).toHaveBeenCalledTimes(1);
    expect(api.listMySwaps).toHaveBeenCalledTimes(1);
    expect(api.listMyAbsences).toHaveBeenCalledTimes(1);
    const text = el.shadowRoot!.textContent ?? "";
    expect(text).toContain("bar"); // the shift's role
    expect(text).toContain("Colleague"); // a colleague name resolved from the roster
    expect(el.shadowRoot!.querySelector("[data-test=swap-sw-mine]")?.textContent).not.toContain(
      "Turno a cambio",
    );
    expect(text).toContain("Vacaciones"); // absence kind, es
    expect(text).toContain("Solicitada"); // absence status, es
    expect(el.shadowRoot!.querySelector("[data-test=absence-a1]")?.textContent).toContain(
      "1–\u20603\u00a0jun\u00a02026",
    );
  });

  it("marks an upcoming shift that ends the following day", async () => {
    const api = stubApi({
      listMyShifts: vi.fn().mockResolvedValue([
        {
          ...shifts[0],
          startsAt: "2026-05-04T22:00:00Z",
          setupMinutes: 30,
          setupNote: "Set tables",
          cleanupMinutes: 135,
          cleanupNote: "Close terrace",
          endsAt: "2026-05-05T02:00:00Z",
        },
      ]),
    });
    const { el } = await mount(api);
    await flush(el);
    expect(el.shadowRoot!.textContent).toContain("lun 4 may 22:00–02:00 (+1)");
    const row = el.shadowRoot!.querySelector("[data-test=shift-s1]")!;
    expect(row.textContent).toContain("Montaje 22:00–\u206022:30 · Set tables");
    expect(row.textContent).toContain("Limpieza 23:45–\u206002:00 · Close terrace");
  });

  it("shows the former dates of shortened leave and the cancelled booking", async () => {
    setLocale("en-GB");
    const leave = { ...absences[0]!, startsOn: "2027-08-01", endsOn: "2027-08-08" };
    const { el } = await mount(
      stubApi({
        listMyAbsences: vi.fn().mockResolvedValue([
          { ...leave, status: "approved", previousEndsOn: "2027-08-10" },
          { ...leave, id: "a2", status: "cancelled" },
        ]),
      }),
    );
    await flush(el);
    const text = (id: string) =>
      el
        .shadowRoot!.querySelector("[data-test=absence-" + id + "]")!
        .textContent.replace(/\s+/g, " ");
    expect(text("a1")).toContain("1 – 8 Aug 2027");
    expect(text("a1")).toContain("Before the change: 1 – 10 Aug 2027");
    expect(text("a2")).toContain("Cancelled");
    expect(el.shadowRoot!.querySelector("[data-test=absence-a2]")!.textContent).not.toContain("– ");
    expect(text("a2")).not.toContain("Before the change");
  });

  it("shows decline reasons for both directions and leave without offering Accept", async () => {
    const { el } = await mount(
      stubApi({
        listMySwaps: vi.fn().mockResolvedValue(
          [offeredToMe, { ...requestedByMe, fromShift: shifts[0]! }].map((row) => ({
            ...row,
            status: "rejected",
            declineReason: "Cover needed",
          })),
        ),
        listMyAbsences: vi
          .fn()
          .mockResolvedValue([
            { ...absences[0], status: "rejected", declineReason: "Fully booked" },
          ]),
      }),
    );
    await flush(el);
    const screen = el.shadowRoot!;
    expect(screen.querySelector("[data-test=swap-sw-offered]")?.textContent).toContain(
      "Cover needed",
    );
    expect(screen.querySelector("[data-test=swap-sw-mine]")?.textContent).toContain("Cover needed");
    expect(screen.querySelector("[data-test=absence-a1]")?.textContent).toContain("Fully booked");
    const reason = Array.from(screen.querySelectorAll("li span")).find(
      (span) => span.textContent === "«Fully booked»",
    );
    expect(reason).toBeDefined();
    expect(getComputedStyle(reason!).whiteSpace).toBe("pre-line");
    expect(reason!.getBoundingClientRect().width).toBeGreaterThan(
      reason!.closest("li")!.clientWidth * 0.8,
    );
    expect(screen.querySelector(".accept, [data-test^=accept-]")).toBeNull();
  });

  it("shows an Accept only on a swap offered to me that is still requested", async () => {
    const { el } = await mount(stubApi());
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=accept-sw-offered]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=accept-sw-mine]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=swap-sw-mine]")!.textContent).toContain(
      hoursText(currentLocale(), "schedule.shift_time_unavailable"),
    );
  });

  it("accepts an offer with no return shift and reloads the lists", async () => {
    const api = stubApi({
      listMySwaps: vi.fn().mockResolvedValue([{ ...offeredToMe, toShiftId: null, toShift: null }]),
    });
    const { el } = await mount(api);
    await flush(el);
    const accept = el.shadowRoot!.querySelector<HTMLElement>("[data-test=accept-sw-offered]");
    expect(accept).not.toBeNull();
    accept!.click();
    await flush(el);
    expect(api.acceptSwap).toHaveBeenCalledWith("sw-offered");
    expect(api.listMyShifts).toHaveBeenCalledTimes(2);
    expect(api.getStaffRoster).toHaveBeenCalledTimes(1);
  });

  it("stops accepting and offering a selected shift when it starts", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await flush(el);
    selectValue(el, "cover-shift", "s1");
    vi.mocked(Date.now).mockReturnValue(Date.parse(shifts[0]!.startsAt));
    selectValue(el, "cover-colleague", "col1");
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-test=accept-sw-offered]")).toBeNull();
    root.querySelector<HTMLElement>("[data-test=cover-submit]")!.click();
    await flush(el);
    expect(api.requestSwap).not.toHaveBeenCalled();
  });

  it.each([
    ["swap.shift_unavailable", [{ ...offeredToMe, fromShift: null }]],
    ["swap.started", []],
    ["swap.not_acceptable", []],
    ["swap.not_found", []],
  ] as const)("refreshes a stale offer after %s", async (code, refreshed) => {
    const api = stubApi({
      acceptSwap: vi.fn().mockRejectedValue({ code }),
      listMySwaps: vi.fn().mockResolvedValueOnce([offeredToMe]).mockResolvedValue(refreshed),
    });
    const { el } = await mount(api);
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=accept-sw-offered]")!.click();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector<HTMLElement>("[data-test=accept-sw-offered]")).toBeNull(),
    );
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        "#swaps-h + .list-refusal > wt-banner",
      )?.message,
    ).toBe(codeMessage(code));
  });

  it("offers one of my shifts to a colleague → requestSwap with a null return leg, never a personId", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await flush(el);
    selectValue(el, "cover-shift", "s1");
    selectValue(el, "cover-colleague", "col1");
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=cover-submit]")!.click();
    await flush(el);
    expect(api.requestSwap).toHaveBeenCalledWith({
      fromShiftId: "s1",
      toPersonId: "col1",
      toShiftId: null,
    });
  });

  it("excludes myself from the colleague picker", async () => {
    const { el } = await mount(stubApi());
    await flush(el);
    const options = (
      el.shadowRoot!.querySelector("[data-test=cover-colleague]") as unknown as {
        options: { value: string }[];
      }
    ).options.map((o) => o.value);
    expect(options).toContain("col1");
    expect(options).not.toContain("me");
  });

  it("requests time off → requestAbsence with the form fields (a blank note becomes null)", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await flush(el);
    setInput(el, "abs-from", "2026-07-01");
    setInput(el, "abs-to", "2026-07-05");
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=abs-submit]")!.click();
    await flush(el);
    expect(api.requestAbsence).toHaveBeenCalledWith({
      kind: "holiday",
      startsOn: "2026-07-01",
      endsOn: "2026-07-05",
      note: null,
    });
  });

  it("carries a non-blank note through and a chosen kind", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await flush(el);
    selectValue(el, "abs-kind", "sick_leave");
    setInput(el, "abs-from", "2026-08-01");
    setInput(el, "abs-to", "2026-08-02");
    setInput(el, "abs-note", "Doctor");
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=abs-submit]")!.click();
    await flush(el);
    expect(api.requestAbsence).toHaveBeenCalledWith({
      kind: "sick_leave",
      startsOn: "2026-08-01",
      endsOn: "2026-08-02",
      note: "Doctor",
    });
  });

  it("does not submit a cover with an unfilled shift or colleague", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=cover-submit]")!.click();
    await flush(el);
    expect(api.requestSwap).not.toHaveBeenCalled();
  });

  it("does not submit an absence with unfilled dates", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=abs-submit]")!.click();
    await flush(el);
    expect(api.requestAbsence).not.toHaveBeenCalled();
  });

  it("surfaces a rejected swap accept as the notice banner (never the raw code) and releases busy for a retry", async () => {
    const api = stubApi({
      acceptSwap: vi.fn().mockRejectedValue({ code: "swap.not_acceptable" }),
    });
    const { el } = await mount(api);
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=accept-sw-offered]")!.click();
    await flush(el);
    const banner = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
      "#swaps-h + .list-refusal > wt-banner",
    );
    expect(banner?.message ?? "").toContain("Ese cambio de turno ya no se puede aceptar.");
    expect(banner?.message ?? "").not.toContain("swap.not_acceptable");
    banner!.dispatchEvent(new CustomEvent("wt-close"));
    await flush(el);
    expect(banner!.isConnected).toBe(false);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=accept-sw-offered]")!.click();
    await flush(el);
    expect(api.acceptSwap).toHaveBeenCalledTimes(2);
  });

  it("surfaces a refused time-off request below its own form (never the raw code), not in the notice banner", async () => {
    const api = stubApi({
      requestAbsence: vi.fn().mockRejectedValue({ code: "absence.overlaps" }),
    });
    const { el } = await mount(api);
    await flush(el);
    setInput(el, "abs-from", "2026-06-01");
    setInput(el, "abs-to", "2026-06-02");
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=abs-submit]")!.click();
    await flush(el);
    const actions = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
      ".request-absence wt-form-actions",
    )!;
    await actions.updateComplete;
    expect(actions.shadowRoot!.textContent).toContain(codeMessage("absence.overlaps"));
    expect(actions.shadowRoot!.textContent).not.toContain("absence.overlaps");
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        "#swaps-h + .list-refusal > wt-banner",
      ),
    ).toBeNull();
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
        ".cover wt-form-actions",
      )!.error,
    ).toBe("");
  });

  it("single-flights a double-clicked action (at most one accept per burst)", async () => {
    // acceptSwap stays pending so both clicks land inside the same in-flight window.
    let resolve: () => void = () => {};
    const gate = new Promise<void>((r) => (resolve = r));
    const api = stubApi({ acceptSwap: vi.fn().mockReturnValue(gate) });
    const { el } = await mount(api);
    await flush(el);
    const btn = el.shadowRoot!.querySelector<HTMLElement>("[data-test=accept-sw-offered]")!;
    btn.click();
    btn.click();
    expect(api.acceptSwap).toHaveBeenCalledTimes(1);
    resolve();
  });

  it("labels an undescribed shift without a trailing separator, and names an off-roster swap party by name", async () => {
    const roleless: MyShift = { ...shifts[0]!, id: "s-noRole", description: null };
    const fromStranger: MySwap = {
      ...offeredToMe,
      id: "sw-stranger",
      requestedByPersonId: "ghost",
      otherPersonName: "Alex",
    };
    const api = stubApi({
      listMyShifts: vi.fn().mockResolvedValue([roleless]),
      listMySwaps: vi.fn().mockResolvedValue([fromStranger]),
    });
    const { el } = await mount(api);
    await flush(el);
    const shiftText = el.shadowRoot!.querySelector("[data-test=shift-s-noRole]")!.textContent ?? "";
    expect(shiftText).toContain("lun 4 may 09:00–17:00");
    expect(shiftText).not.toContain("·");
    expect(
      el.shadowRoot!.querySelector("[data-test=swap-sw-stranger]")!.textContent ?? "",
    ).toContain("Alex");
  });

  it("shows the empty prompts when every list is empty", async () => {
    const api = stubApi({
      listMyShifts: vi.fn().mockResolvedValue([]),
      listMySwaps: vi.fn().mockResolvedValue([]),
      listMyAbsences: vi.fn().mockResolvedValue([]),
    });
    const { el } = await mount(api);
    await flush(el);
    for (const list of ["shifts", "swaps", "absences"] as const) {
      expect(
        el.shadowRoot!.querySelector(`[data-test=${list}-empty] .empty-read-message`)?.textContent,
      ).toBe(hoursText(currentLocale(), `schedule.${list}_empty`));
    }
  });
});

it("refreshes displayed shifts when their data changes elsewhere", async () => {
  const liveData = new LiveData();
  const api = Object.assign(stubApi(), { liveData });
  const { el } = await mountWidget<HTMLElement & { api: DashboardApi }>(
    "dashboard-my-schedule-screen",
    { api },
  );
  const rows = (): unknown[] => (el as unknown as Record<string, unknown[]>)["shifts"]!;
  await vi.waitFor(() => expect(rows()?.length).toBeGreaterThan(0));
  vi.mocked(api.listMyShifts).mockResolvedValue([]);
  liveData.invalidate([{ type: "shifts", id: "changed-elsewhere" }]);
  await vi.waitFor(() => expect(rows()).toEqual([]));
  expect(api.listMyShifts).toHaveBeenCalledTimes(2);
});

describe("my-schedule-screen — keyboard submit and partial loads", () => {
  it.each(["abs-from", "abs-to", "abs-note"])(
    "requests time off on Enter in the %s field",
    async (dataTest) => {
      const api = stubApi();
      const { el } = await mount(api);
      await flush(el);
      setInput(el, "abs-from", "2026-07-01");
      setInput(el, "abs-to", "2026-07-05");
      setInput(el, "abs-note", "wedding");
      await flush(el);
      const field = el.shadowRoot!.querySelector<
        HTMLElement & { updateComplete: Promise<unknown> }
      >(`[data-test=${dataTest}]`)!;
      await field.updateComplete;
      field.shadowRoot!.querySelector("input")!.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );
      expect(api.requestAbsence).toHaveBeenCalledExactlyOnceWith({
        kind: "holiday",
        startsOn: "2026-07-01",
        endsOn: "2026-07-05",
        note: "wedding",
      });
    },
  );

  it("shows my shifts as soon as they arrive, while swaps and absences are still loading", async () => {
    const api = stubApi({
      listMySwaps: vi.fn().mockReturnValue(new Promise(() => {})),
      listMyAbsences: vi.fn().mockReturnValue(new Promise(() => {})),
    });
    const { el } = await mount(api);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=loading]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=shift-s1]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("#swaps-h")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("#absences-h")).not.toBeNull();
    expect(
      el.shadowRoot!.querySelectorAll("[data-test^=swap-], [data-test^=absence-]"),
    ).toHaveLength(0);
    for (const list of ["swaps", "absences"]) {
      await vi.waitFor(() =>
        expect(
          el.shadowRoot!.querySelector(`[data-test=${list}-loading] wt-placeholder`),
        ).not.toBeNull(),
      );
      expect(el.shadowRoot!.querySelector(`[data-test=${list}-empty]`)).toBeNull();
    }
  });

  it("keeps My schedule's title above the first-read shapes", async () => {
    const { el } = await mount(
      stubApi({ listMyShifts: vi.fn().mockReturnValue(new Promise(() => {})) }),
    );
    await flush(el);
    expect(el.shadowRoot!.querySelector("h1")?.textContent).toBe(t("myschedule.title"));
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=loading] wt-placeholder")).not.toBeNull(),
    );
  });

  it.each([
    ["shifts", "listMyShifts", "loading"],
    ["swaps", "listMySwaps", "swaps-loading"],
    ["absences", "listMyAbsences", "absences-loading"],
  ] as const)(
    "says neither empty nor loading for %s when its read fails, beside the load-failed banner",
    async (list, method, loadingId) => {
      const { el } = await mount(
        stubApi({ [method]: vi.fn().mockRejectedValue({ code: "server.internal" }) }),
      );
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-test=load-failed]")).not.toBeNull();
      expect(el.shadowRoot!.querySelector(`[data-test=${list}-empty]`)).toBeNull();
      expect(el.shadowRoot!.querySelector(`[data-test=${loadingId}]`)).toBeNull();
    },
  );

  it("says neither empty nor loading for any list when the roster read fails", async () => {
    const api = stubApi({
      getStaffRoster: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const { el } = await mount(api);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=shift-s1]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=load-failed]")).not.toBeNull();
    for (const [list, loadingId] of [
      ["shifts", "loading"],
      ["swaps", "swaps-loading"],
      ["absences", "absences-loading"],
    ]) {
      expect(el.shadowRoot!.querySelector(`[data-test=${list}-empty]`)).toBeNull();
      expect(el.shadowRoot!.querySelector(`[data-test=${loadingId}]`)).toBeNull();
    }
  });

  it.each([
    ["shifts", "listMyShifts", "listMySwaps", "loading", "shift-s1"],
    ["swaps", "listMySwaps", "listMyAbsences", "swaps-loading", "swap-sw-offered"],
    ["absences", "listMyAbsences", "listMySwaps", "absences-loading", "absence-a1"],
  ] as const)(
    "says nothing for %s while it is still open after a sibling read fails, then shows it when it arrives",
    async (list, pendingMethod, failingMethod, loadingId, rowId) => {
      const loaded = {
        listMyShifts: shifts,
        listMySwaps: [offeredToMe, requestedByMe],
        listMyAbsences: absences,
      };
      let arrive: () => void = () => {};
      const held = new Promise((r) => (arrive = () => r(loaded[pendingMethod])));
      const { el } = await mount(
        stubApi({
          [pendingMethod]: vi.fn().mockReturnValue(held),
          [failingMethod]: vi.fn().mockRejectedValue({ code: "server.internal" }),
        }),
      );
      await flush(el);
      expect(el.shadowRoot!.querySelector("[data-test=load-failed]")).not.toBeNull();
      expect(el.shadowRoot!.querySelector(`[data-test=${list}-empty]`)).toBeNull();
      expect(el.shadowRoot!.querySelector(`[data-test=${loadingId}]`)).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-test=loading]")).toBeNull();
      arrive();
      await flush(el);
      expect(el.shadowRoot!.querySelector(`[data-test=${rowId}]`)).not.toBeNull();
    },
  );
});

describe("my-schedule-screen fields", () => {
  type Combobox = HTMLElement & {
    options: { value: string; label: string }[];
    value: string;
    label: string;
    name: string;
    placeholder: string;
    search: string;
  };
  const box = (el: MyScheduleScreen, name: string) =>
    el.shadowRoot!.querySelector(`wt-combobox[name=${name}]`) as Combobox | null;

  it("picks the shift to offer and the colleague from labelled dropdowns, a dash while none is chosen", async () => {
    const started = {
      ...shifts[0]!,
      id: "started",
      startsAt: "2026-05-01T10:00:00Z",
      endsAt: "2026-05-01T17:00:00Z",
    };
    const api = stubApi({ listMyShifts: vi.fn().mockResolvedValue([started, ...shifts]) });
    const { el } = await mount(api);
    await flush(el);

    const shift = box(el, "cover-shift")!;
    expect(shift.label).toBe(hoursText(currentLocale(), "schedule.cover_shift"));
    expect(shift.search).toBe("auto");
    expect(shift.placeholder).toBe("—");
    expect(shift.options.map((o) => o.value)).toEqual(["", "s1"]);
    expect(shift.options[1]!.label).toContain("bar");
    expect(shift.value).toBe("");

    const colleague = box(el, "cover-colleague")!;
    expect(colleague.label).toBe(hoursText(currentLocale(), "schedule.cover_colleague"));
    expect(colleague.search).toBe("auto");
    expect(colleague.placeholder).toBe("—");
    expect(colleague.options).toEqual([
      { value: "", label: "—" },
      { value: "col1", label: "Colleague" },
    ]);
    expect(colleague.value).toBe("");

    await chooseOption(shift, "s1");
    await chooseOption(colleague, "col1");
    await flush(el);
    expect(shift.value).toBe("s1");
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=cover-submit]")!.click();
    await flush(el);
    expect(api.requestSwap).toHaveBeenCalledWith({
      fromShiftId: "s1",
      toPersonId: "col1",
      toShiftId: null,
    });
    expect(shift.value).toBe("");
    expect(colleague.value).toBe("");
  });

  it("picks the kind of time off from a labelled dropdown starting on holiday", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await flush(el);

    const kind = box(el, "abs-kind")!;
    expect(kind.label).toBe(hoursText(currentLocale(), "schedule.absence_kind"));
    expect(kind.search).toBe("auto");
    expect(kind.options).toEqual(
      ["holiday", "sick_leave", "leave", "unpaid"].map((value) => ({
        value,
        label: absenceKindName(value as "holiday"),
      })),
    );
    expect(kind.value).toBe("holiday");
    await chooseOption(kind, "unpaid");
    el.shadowRoot!.querySelector("[data-test=abs-from]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "2026-08-01" },
        bubbles: true,
        composed: true,
      }),
    );
    el.shadowRoot!.querySelector("[data-test=abs-to]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "2026-08-02" },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=abs-submit]")!.click();
    await flush(el);
    expect(api.requestAbsence).toHaveBeenCalledWith(expect.objectContaining({ kind: "unpaid" }));
  });
});

describe("my-schedule-screen — dropdowns that keep their choice", () => {
  /** What the closed dropdown shows on its trigger, not what its properties say it holds. */
  async function chosenText(el: MyScheduleScreen, dataTest: string): Promise<string | undefined> {
    const box = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      `[data-test=${dataTest}]`,
    )!;
    await box.updateComplete;
    return box.shadowRoot!.querySelector(".trigger .value")?.textContent?.trim();
  }

  it("keeps the chosen colleague when the roster refreshes in a different order", async () => {
    const liveData = new LiveData();
    const withCol2: RosterEntry[] = [
      ...roster,
      { personId: "col2", displayName: "Second colleague" },
    ];
    const api = Object.assign(stubApi({ getStaffRoster: vi.fn().mockResolvedValue(withCol2) }), {
      liveData,
    });
    const { el } = await mount(api);
    await flush(el);
    selectValue(el, "cover-colleague", "col2");
    await flush(el);
    vi.mocked(api.getStaffRoster).mockResolvedValue([...withCol2].reverse());
    liveData.invalidate([{ type: "persons", id: "col2" }]);
    await vi.waitFor(() => expect(api.getStaffRoster).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(await chosenText(el, "cover-colleague")).toBe("Second colleague");
  });

  it("keeps the chosen shift when my shifts refresh in a different order", async () => {
    const liveData = new LiveData();
    const second: MyShift = { ...shifts[0]!, id: "s2", description: "kitchen" };
    const api = Object.assign(
      stubApi({ listMyShifts: vi.fn().mockResolvedValue([shifts[0]!, second]) }),
      { liveData },
    );
    const { el } = await mount(api);
    await flush(el);
    selectValue(el, "cover-shift", "s2");
    await flush(el);
    vi.mocked(api.listMyShifts).mockResolvedValue([second, shifts[0]!]);
    liveData.invalidate([{ type: "shifts", id: "s2" }]);
    await vi.waitFor(() => expect(api.listMyShifts).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(await chosenText(el, "cover-shift")).toContain("kitchen");
  });

  it.each([
    {
      field: "shift",
      refresh: (api: DashboardApi) => {
        vi.mocked(api.listMyShifts).mockResolvedValue([shifts[0]!]);
        return { type: "shifts", id: "s2", read: api.listMyShifts };
      },
    },
    {
      field: "colleague",
      refresh: (api: DashboardApi) => {
        vi.mocked(api.getStaffRoster).mockResolvedValue(roster);
        return { type: "persons", id: "col2", read: api.getStaffRoster };
      },
    },
  ])(
    "drops the chosen $field when a refresh removes it, so it cannot be submitted",
    async ({ field, refresh }) => {
      const liveData = new LiveData();
      const api = Object.assign(
        stubApi({
          listMyShifts: vi.fn().mockResolvedValue([shifts[0]!, { ...shifts[0]!, id: "s2" }]),
          getStaffRoster: vi
            .fn()
            .mockResolvedValue([...roster, { personId: "col2", displayName: "Second colleague" }]),
        }),
        { liveData },
      );
      const { el } = await mount(api);
      await flush(el);
      selectValue(el, "cover-shift", "s2");
      selectValue(el, "cover-colleague", "col2");
      await flush(el);
      const { type, id, read } = refresh(api);
      liveData.invalidate([{ type, id }]);
      await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
      await flush(el);
      expect(await chosenText(el, `cover-${field}`)).toBe("—");
      const submit = el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
        "[data-test=cover-submit]",
      )!;
      expect(submit.disabled).toBe(false);
      submit.click();
      await flush(el);
      expect(api.requestSwap).not.toHaveBeenCalled();
      expect(
        el.shadowRoot!.querySelector<HTMLElement & { error: string }>(`[data-test=cover-${field}]`)!
          .error,
      ).toBe(EMPTY_REQUIRED);
    },
  );

  it("opens the absence-kind dropdown on a kind that is not the first", async () => {
    const listMyShifts = vi.fn().mockRejectedValueOnce({ code: "connection.failed" });
    const { el } = await mount(stubApi({ listMyShifts: listMyShifts.mockResolvedValue(shifts) }));
    await flush(el);
    selectValue(el, "abs-kind", "sick_leave");
    const before = el.shadowRoot!.querySelector("[data-test=abs-kind]");
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=load-failed] wt-button")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=abs-kind]")).not.toBe(before);
    const select = el.shadowRoot!.querySelector<HTMLElement & { value: string }>(
      "[data-test=abs-kind]",
    )!;
    expect(select.value).toBe("sick_leave");
    expect(await chosenText(el, "abs-kind")).toBe(absenceKindName("sick_leave"));
  });
});

describe("my-schedule-screen — each list's own load failure", () => {
  describe.each(["listMyShifts", "listMySwaps", "listMyAbsences"] as const)("%s", (method) => {
    it.each(["connection.failed", "server.internal"])(
      "shows %s once, with room between Try again and the heading",
      async (code) => {
        const { el } = await mount(stubApi({ [method]: vi.fn().mockRejectedValue({ code }) }));
        await flush(el);
        const root = el.shadowRoot!;
        const panels = root.querySelectorAll("[data-first-read-failed]");
        expect(panels).toHaveLength(1);
        const panel = panels[0]!;
        expect(panel.querySelectorAll("[data-first-read-retry]")).toHaveLength(1);
        expect(root.querySelector("section [role=alert]")).toBeNull();
        const heading = root.querySelector("#shifts-h")!;
        expect(heading.getBoundingClientRect().top - panel.getBoundingClientRect().bottom).toBe(16);
      },
    );
  });

  it("clears the failure panel when a later refresh delivers its rows", async () => {
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({
        listMySwaps: vi
          .fn()
          .mockRejectedValueOnce({ code: "server.internal" })
          .mockResolvedValue([offeredToMe]),
      }),
      { liveData },
    );
    const { el } = await mount(api);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull();
    liveData.invalidate([{ type: "shift_swaps", id: "changed-elsewhere" }]);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=swap-sw-offered]")).not.toBeNull(),
    );
    expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=load-failed]")).toBeNull();
  });

  it("keeps the failed read's panel when another list's refresh arrives", async () => {
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({ listMyAbsences: vi.fn().mockRejectedValue({ code: "server.internal" }) }),
      { liveData },
    );
    const { el } = await mount(api);
    await flush(el);
    vi.mocked(api.listMySwaps).mockResolvedValue([]);
    liveData.invalidate([{ type: "shift_swaps", id: "changed-elsewhere" }]);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=swaps-empty]")).not.toBeNull(),
    );
    expect(el.shadowRoot!.querySelector("section [role=alert]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=load-failed]")).not.toBeNull();
  });

  it("shows the panel after a failed refresh and keeps the previous rows", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mount(api);
    await flush(el);
    vi.mocked(api.listMySwaps).mockRejectedValue({ code: "server.internal" });
    liveData.invalidate([{ type: "shift_swaps", id: "changed-elsewhere" }]);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull(),
    );
    expect(el.shadowRoot!.querySelector("section [role=alert]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=swap-sw-offered]")).not.toBeNull();
  });

  it("offers a retry that reads the failed list again and clears its notice", async () => {
    const api = stubApi({
      listMyAbsences: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue(absences),
    });
    const { el } = await mount(api);
    await flush(el);
    const retry = el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
    expect(retry?.textContent ?? "").toContain("Reintentar");
    retry!.click();
    await flush(el);
    expect(api.listMyAbsences).toHaveBeenCalledTimes(2);
    expect(el.shadowRoot!.querySelector("[data-test=absence-a1]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("section [role=alert]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=load-failed]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull();
  });

  it("says a retried list is loading again, not failed, while its second read is open", async () => {
    const api = stubApi({
      listMyAbsences: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockReturnValue(new Promise(() => {})),
    });
    const { el } = await mount(api);
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=absences-loading]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=load-failed]")).toBeNull();
  });

  it("retries the roster and lists after the roster read failed", async () => {
    const api = stubApi({
      getStaffRoster: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue(roster),
    });
    const { el } = await mount(api);
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await flush(el);
    expect(api.getStaffRoster).toHaveBeenCalledTimes(2);
    expect(api.listMyShifts).toHaveBeenCalledTimes(2);
    expect(el.shadowRoot!.querySelector("[data-test=shift-s1]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=load-failed]")).toBeNull();
  });

  it("shows the lists once the roster arrives on a later refresh after its first read failed", async () => {
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({
        getStaffRoster: vi
          .fn()
          .mockRejectedValueOnce({ code: "server.internal" })
          .mockResolvedValue(roster),
      }),
      { liveData },
    );
    const { el } = await mount(api);
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=shift-s1]")).toBeNull();
    liveData.invalidate([{ type: "persons", id: "col1" }]);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=shift-s1]")).not.toBeNull(),
    );
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=swap-sw-offered]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=absence-a1]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=loading]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=load-failed]")).toBeNull();
    liveData.invalidate([{ type: "persons", id: "col1" }]);
    await vi.waitFor(() => expect(api.getStaffRoster).toHaveBeenCalledTimes(3));
    await flush(el);
    expect(api.listMyShifts).toHaveBeenCalledTimes(1);
    expect(api.listMySwaps).toHaveBeenCalledTimes(1);
    expect(api.listMyAbsences).toHaveBeenCalledTimes(1);
  });
});

it("shows the module description in the shift label", async () => {
  const { el } = await mount(
    stubApi({
      listMyShifts: vi
        .fn()
        .mockResolvedValue([{ ...shifts[0], description: "Kitchen · Sous chef" }]),
    }),
  );
  await flush(el);
  expect(el.shadowRoot!.textContent).toContain("lun 4 may 09:00–17:00 · Kitchen · Sous chef");
  expect(
    el.shadowRoot!.querySelector(".shift")?.textContent ?? el.shadowRoot!.textContent,
  ).not.toContain("· bar");
});

it("starts one stream with all lists before the roster, without showing unnamed swaps", async () => {
  let finish!: (value: RosterEntry[]) => void;
  const liveData = new LiveData();
  const { streams, liveUpdates } = streamsOver(liveData);
  const api = stubApi({
    liveData,
    getStaffRoster: vi.fn(
      () =>
        new Promise<RosterEntry[]>((r) => {
          finish = r;
        }),
    ),
  });
  const { el } = await mount(api);
  try {
    liveUpdates.start();
    await flush(el);
    expect(streams).toHaveLength(1);
    expect(decodeURIComponent(streams[0]!.url)).toContain('"type":"absences"');
    expect(decodeURIComponent(streams[0]!.url)).toContain('"type":"roster_versions"');
    expect(el.shadowRoot!.querySelector("[data-test=swap-sw-offered]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=loading]")).not.toBeNull();
    finish(roster);
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Colleague"));
    expect(el.shadowRoot!.querySelector("[data-test=shift-s1]")).not.toBeNull();
    expect(streams).toHaveLength(1);
    expect(streams[0]!.close).not.toHaveBeenCalled();
  } finally {
    el.remove();
    liveUpdates.stop();
  }
});

it("keeps the independent absence form usable when the colleague roster fails", async () => {
  const api = stubApi({ getStaffRoster: vi.fn().mockRejectedValue({ code: "connection.failed" }) });
  const { el } = await mount(api);
  await flush(el);
  expect(el.shadowRoot!.querySelector("[data-test=load-failed]")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=abs-kind]")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=swap-sw-offered]")).toBeNull();
  setInput(el, "abs-from", "2026-07-01");
  setInput(el, "abs-to", "2026-07-05");
  await flush(el);
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=abs-submit]")!.click();
  await flush(el);
  expect(api.requestAbsence).toHaveBeenCalledExactlyOnceWith({
    kind: "holiday",
    startsOn: "2026-07-01",
    endsOn: "2026-07-05",
    note: null,
  });
});
