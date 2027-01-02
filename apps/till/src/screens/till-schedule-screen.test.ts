import { liveConnectionFixture } from "../../test/live-connection.js";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { hoursText } from "@waitron/workforce/hours-strings";
import { stalledRead } from "../../test/stalled-read.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtButton, WtCombobox } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget, shownOptions } from "../widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import "./till-schedule-screen.js";
import type { TillScheduleScreen } from "./till-schedule-screen.js";
import { TillApi } from "../api/client.js";
import type { MyAbsence, MyShift, MySwap } from "../api/attendance-api.js";
import type { StaffMember } from "../api/device-session-api.js";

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

const swaps: MySwap[] = [
  {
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
  },
  {
    id: "sw-accepted",
    fromShift: null,
    toShift: null,
    requestedByPersonId: "col1",
    fromShiftId: "s3",
    toPersonId: "me",
    toShiftId: null,
    status: "accepted",
    createdAt: "2026-05-01T09:00:00Z",
    otherPersonName: "Colleague",
    direction: "offered_to_me",
    paused: false,
  },
  {
    id: "sw-mine",
    fromShift: null,
    toShift: null,
    requestedByPersonId: "me",
    fromShiftId: "s1",
    toPersonId: "col1",
    toShiftId: null,
    status: "requested",
    createdAt: "2026-05-02T09:00:00Z",
    otherPersonName: "Colleague",
    direction: "requested_by_me",
    paused: false,
  },
];

const absences: MyAbsence[] = [
  {
    id: "a1",
    personId: "me",
    kind: "holiday",
    startsOn: "2026-12-28",
    endsOn: "2027-01-03",
    status: "requested",
    note: null,
    createdAt: "2026-05-01T10:00:00Z",
  },
];

const staff: StaffMember[] = [
  { personId: "me", displayName: "Me" },
  { personId: "col1", displayName: "Colleague" },
];

function stubApi(overrides: Record<string, unknown> = {}): TillApi {
  return {
    listMyShifts: vi.fn().mockResolvedValue(shifts),
    listMySwaps: vi.fn().mockResolvedValue(swaps),
    listMyAbsences: vi.fn().mockResolvedValue(absences),
    requestSwap: vi.fn().mockResolvedValue({ swapId: "new" }),
    acceptSwap: vi.fn().mockResolvedValue(undefined),
    requestAbsence: vi.fn().mockResolvedValue({ absenceId: "new" }),
    ...overrides,
  } as unknown as TillApi;
}

async function mount(api: TillApi): Promise<{ el: TillScheduleScreen; host: HTMLElement }> {
  const mounted = await mountWidget<TillScheduleScreen>("till-schedule-screen", {
    api,
    staff,
    operatorPersonId: "me",
  });
  await flush(mounted.el);
  return mounted;
}

/** Wait for the on-connect load's microtasks to settle, then the render. */
async function flush(el: TillScheduleScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

function root(el: TillScheduleScreen): ShadowRoot {
  return el.shadowRoot!;
}

async function setSelect(el: TillScheduleScreen, selector: string, value: string): Promise<void> {
  await chooseOption(root(el).querySelector(selector)!, value);
}

function setInput(el: TillScheduleScreen, selector: string, value: string): void {
  root(el)
    .querySelector(selector)!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    );
}

beforeEach(() => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-05-01T10:00:00Z"));
  return () => clock.mockRestore();
});
afterEach(() => {
  cleanupWidgets();
});

describe("till-schedule-screen", () => {
  it("follows a published change while My schedule stays open", async () => {
    const live = liveConnectionFixture();
    try {
      live.ready();
      const listMyShifts = vi.fn().mockResolvedValue(shifts);
      const { el } = await mountWidget<TillScheduleScreen>("till-schedule-screen", {
        api: stubApi({ listMyShifts }),
        staff,
        operatorPersonId: "me",
        live: live.connection,
      });
      await flush(el);
      expect(root(el).querySelector(".shift")?.textContent).toContain("09:00");
      listMyShifts.mockResolvedValue([{ ...shifts[0], startsAt: "2026-05-04T10:00:00Z" }]);
      live.ready();
      await flush(el);
      expect(root(el).querySelector(".shift")?.textContent).toContain("10:00");
      listMyShifts.mockResolvedValue(shifts);
      live.change("roster_versions");
      await flush(el);
      expect(root(el).querySelector(".shift")?.textContent).toContain("09:00");
    } finally {
      live.connection.stop();
    }
  });

  it("shows a colleague's answer while My schedule stays open", async () => {
    const live = liveConnectionFixture();
    try {
      live.ready();
      const mine = { ...swaps[2]!, fromShift: shifts[0]! };
      const listMySwaps = vi.fn().mockResolvedValue([mine]);
      const listMyAbsences = vi.fn().mockResolvedValue(absences);
      const { el } = await mountWidget<TillScheduleScreen>("till-schedule-screen", {
        api: stubApi({ listMySwaps, listMyAbsences }),
        staff,
        operatorPersonId: "me",
        live: live.connection,
      });
      await flush(el);
      const row = (name: string) => root(el).querySelector(name)?.textContent?.replace(/\s+/g, " ");
      expect(row("[data-swap=sw-mine]")).toContain("Requested by me · Requested");
      listMySwaps.mockResolvedValue([{ ...mine, status: "accepted" }]);
      live.change("shift_swaps");
      await flush(el);
      expect(row("[data-swap=sw-mine]")).toContain("Requested by me · Accepted");
      expect(row("[data-absence=a1]")).toContain("Requested");
      listMyAbsences.mockResolvedValue([{ ...absences[0]!, status: "approved" }]);
      live.change("absences");
      await flush(el);
      expect(row("[data-absence=a1]")).toContain("Approved");
    } finally {
      live.connection.stop();
    }
  });

  it("shows my own swap request while it waits for an answer, with no Accept", async () => {
    const mine = { ...swaps[2]!, fromShift: shifts[0]! };
    const { el } = await mount(stubApi({ listMySwaps: vi.fn().mockResolvedValue([mine]) }));
    const row = root(el).querySelector("[data-swap=sw-mine]");
    expect(row?.textContent?.replace(/\s+/g, " ")).toContain(
      "Colleague · Requested by me · Requested Mon 4 May 09:00–17:00",
    );
    expect(row!.querySelector(".accept")).toBeNull();
  });

  it("renders my upcoming shifts", async () => {
    const { el } = await mount(stubApi());
    const rows = root(el).querySelectorAll(".shift");
    expect(rows).toHaveLength(1);
    expect(root(el).textContent).toContain("Mon 4 May 09:00–17:00");
    expect(root(el).textContent).toContain("bar");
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
    expect(root(el).textContent).toContain("Mon 4 May 22:00–02:00 (+1)");
    const row = el.shadowRoot!.querySelector(".shift")!;
    expect(row.textContent).toContain("Setup time 22:00–\u206022:30 · Set tables");
    expect(row.textContent).toContain("Cleanup time 23:45–\u206002:00 · Close terrace");
  });

  it("renders a shift with no description without a trailing separator", async () => {
    const api = stubApi({
      listMyShifts: vi
        .fn()
        .mockResolvedValue([{ ...shifts[0], id: "s-norole", description: null }]),
    });
    const { el } = await mount(api);
    expect(root(el).textContent).toContain("Mon 4 May 09:00–17:00");
    expect(root(el).textContent).not.toContain("· null");
  });

  it("names an off-roster swap requester by the name sent with the swap", async () => {
    const api = stubApi({
      listMySwaps: vi.fn().mockResolvedValue([
        {
          ...swaps[0],
          id: "sw-x",
          requestedByPersonId: "ghost",
          otherPersonName: "Alex",
          toShiftId: null,
          toShift: null,
        },
      ]),
    });
    const { el } = await mount(api);
    const row = root(el).querySelector(".swap");
    expect(row?.textContent).toContain("Alex");
    expect(row?.textContent).not.toContain("Return shift");
  });

  it("only offers still awaiting my reply have an Accept control", async () => {
    const { el } = await mount(stubApi());
    const swapRows = root(el).querySelectorAll(".swap");
    expect(swapRows).toHaveLength(3);
    expect(swapRows[0]!.getAttribute("data-swap")).toBe("sw-offered");
    expect(swapRows[1]!.getAttribute("data-swap")).toBe("sw-accepted");
    expect(swapRows[2]!.getAttribute("data-swap")).toBe("sw-mine");
    const accepts = Array.from(root(el).querySelectorAll(".accept"));
    expect(accepts.map((button) => button.closest(".swap"))).toEqual([swapRows[0]]);
    expect(root(el).textContent).toContain("Colleague");
    const offer = swapRows[0]!.textContent?.replace(/\s+/g, " ");
    expect(offer).toContain("Mon 7 Dec 22:00–02:00 (+1)");
    expect(offer).toContain("Return shift: Mon 4 May 09:00–17:00");
    const nameStyle = getComputedStyle(swapRows[0]!.firstElementChild!);
    for (const part of swapRows[0]!.querySelectorAll(".shift-part")) {
      const shiftStyle = getComputedStyle(part);
      expect(parseFloat(shiftStyle.fontSize)).toBeLessThan(parseFloat(nameStyle.fontSize));
      expect(shiftStyle.color).not.toBe(nameStyle.color);
    }
  });

  it.each([
    { paused: true, reason: "The rota for this shift is being changed." },
    { paused: false, reason: "Shift time unavailable" },
  ])(
    "explains the unavailable offer (paused: $paused) and restores Accept on reopening",
    async ({ paused, reason }) => {
      const api = stubApi({
        listMySwaps: vi
          .fn()
          .mockResolvedValueOnce([{ ...swaps[0], fromShift: null, paused }])
          .mockResolvedValue([swaps[0]]),
      });
      const { el } = await mount(api);
      expect(root(el).querySelector(".swap")!.textContent).toContain(reason);
      expect(root(el).querySelector("wt-button.accept")).toBeNull();
      const parent = el.parentElement!;
      el.remove();
      parent.append(el);
      await vi.waitFor(() => expect(root(el).querySelector("wt-button.accept")).not.toBeNull());
    },
  );

  it("stops accepting and offering a selected shift when it starts", async () => {
    const gift = { ...swaps[0], fromShift: shifts[0], toShiftId: null, toShift: null };
    const api = stubApi({ listMySwaps: vi.fn().mockResolvedValue([gift]) });
    const { el } = await mount(api);
    await setSelect(el, 'wt-combobox[name="cover-shift"]', "s1");
    vi.mocked(Date.now).mockReturnValue(Date.parse(shifts[0]!.startsAt));
    await setSelect(el, 'wt-combobox[name="cover-colleague"]', "col1");
    expect(root(el).querySelector("wt-button.accept")).toBeNull();
    root(el).querySelector<HTMLElement>("wt-button.cover-submit")!.click();
    await flush(el);
    expect(api.requestSwap).not.toHaveBeenCalled();
  });

  it.each([
    ["swap.shift_unavailable", [{ ...swaps[0], toShift: null }]],
    ["swap.started", []],
    ["swap.not_acceptable", []],
    ["swap.not_found", []],
  ] as const)("refreshes a stale offer after %s", async (code, refreshed) => {
    const api = stubApi({
      acceptSwap: vi.fn().mockRejectedValue({ code }),
      listMySwaps: vi.fn().mockResolvedValueOnce([swaps[0]]).mockResolvedValue(refreshed),
    });
    const { el } = await mount(api);

    root(el).querySelector<HTMLElement>("wt-button.accept")!.click();
    await vi.waitFor(() =>
      expect(root(el).querySelector<HTMLElement>("wt-button.accept")).toBeNull(),
    );
    expect(
      root(el).querySelector('[data-refusal=accept][role="alert"]')?.textContent?.trim(),
    ).toBeTruthy();
  });

  it("puts open offers first and keeps declines until the later shift starts", async () => {
    const past = { ...shifts[0], startsAt: "2026-04-30T09:00:00Z" };
    const swap = { ...swaps[0], status: "rejected", fromShift: past };
    const { el } = await mount(
      stubApi({
        listMySwaps: vi
          .fn()
          .mockResolvedValue([
            { ...swap, id: "expired", toShift: past },
            { ...swap, id: "later-return", toShift: shifts[0] },
            { ...swap, id: "later-first", fromShift: shifts[0], toShift: past },
            swaps[0],
          ]),
      }),
    );
    const rows = Array.from(root(el).querySelectorAll(".swap"));
    expect(rows.map((row) => row.getAttribute("data-swap"))).toEqual([
      "sw-offered",
      "later-return",
      "later-first",
    ]);
    expect(rows[0]!.textContent).toContain("Offered to me");
    expect(rows[0]!.querySelector(".accept")).not.toBeNull();
    expect(rows[1]!.textContent).toContain("Declined");
  });

  it("shows the former dates of shortened leave and the cancelled booking", async () => {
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
      el.shadowRoot!.querySelector("[data-absence=" + id + "]")!.textContent.replace(/\s+/g, " ");
    expect(text("a1")).toContain("1 – 8 Aug 2027");
    expect(text("a1")).toContain("Before the change: 1 – 10 Aug 2027");
    expect(text("a2")).toContain("Cancelled");
    expect(el.shadowRoot!.querySelector("[data-absence=a2]")!.textContent).not.toContain("– ");
    expect(text("a2")).not.toContain("Before the change");
  });

  it("shows decline reasons for both directions and leave without offering Accept", async () => {
    const { el } = await mount(
      stubApi({
        listMySwaps: vi.fn().mockResolvedValue(
          [swaps[0], { ...swaps[2], fromShift: shifts[0] }].map((row) => ({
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
    expect(screen.querySelector("[data-swap=sw-mine]")?.textContent).toContain("Requested by me");
    expect(screen.querySelector(".swaps h2")?.textContent).toBe("My shift swaps");
    expect(screen.querySelector("[data-swap=sw-offered]")?.textContent).toContain("Cover needed");
    expect(screen.querySelector("[data-swap=sw-mine]")?.textContent).toContain("Cover needed");
    expect(screen.querySelector("[data-absence=a1]")?.textContent).toContain("Fully booked");
    const reason = Array.from(screen.querySelectorAll("li span")).find(
      (span) => span.textContent === "“Fully booked”",
    );
    expect(reason).toBeDefined();
    expect(getComputedStyle(reason!).whiteSpace).toBe("pre-line");
    expect(reason!.getBoundingClientRect().width).toBeGreaterThan(
      reason!.closest("li")!.clientWidth * 0.8,
    );
    expect(screen.querySelector(".accept, [data-test^=accept-]")).toBeNull();
  });

  it("renders my time off with its kind, dates and status", async () => {
    const { el } = await mount(stubApi());
    expect(root(el).querySelectorAll(".absence")).toHaveLength(1);
    expect(root(el).textContent).toContain(hoursText(currentLocale(), "schedule.kind.holiday"));
    expect(root(el).querySelector('[data-absence="a1"]')?.textContent).toContain(
      "28\u00a0Dec\u00a02026\u00a0–\u00a03\u00a0Jan\u00a02027",
    );
    expect(root(el).querySelector('[data-absence="a1"] .meta')?.textContent).toBe("Requested");
  });

  it.each([
    ["en-GB", ["Requested", "Approved", "Declined"], "Counter", "Back to counter"],
    ["es-ES", ["Solicitada", "Aprobada", "Rechazada"], "Mostrador", "Volver a la caja"],
    ["ca-ES", ["Sol·licitada", "Aprovada", "Rebutjada"], "Taulell", "Torna al taulell"],
    ["ca-ES-valencia", ["Sol·licitada", "Aprovada", "Rebutjada"], "Taulell", "Torna al taulell"],
    ["gl-ES", ["Solicitada", "Aprobada", "Rexeitada"], "Mostrador", "Volve ao Mostrador"],
  ])("shows Back and time-off statuses in %s", async (locale, labels, back, spoken) => {
    const previous = currentLocale();
    const viewport = { width: innerWidth, height: innerHeight };
    try {
      await page.viewport(390, 844);
      setLocale(locale);
      const requests = (["requested", "approved", "rejected"] as const).map((status) => ({
        ...absences[0]!,
        id: status,
        status,
      }));
      const { el } = await mount(stubApi({ listMyAbsences: vi.fn().mockResolvedValue(requests) }));
      const top = root(el).querySelector("wt-top-bar")!;
      await top.updateComplete;
      const label = top.shadowRoot!.querySelector<HTMLElement>('[part="back-label"]')!;
      expect(label.textContent).toBe(back);
      expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
      expect(page.getByRole("button", { name: spoken, exact: true }).query()).not.toBeNull();
      const statuses = Array.from(root(el).querySelectorAll(".absence .meta"));
      expect(statuses.map((status) => status.textContent)).toEqual(labels);
    } finally {
      setLocale(previous);
      await page.viewport(viewport.width, viewport.height);
    }
  });

  it("Request cover offers the chosen shift to the chosen colleague (toShiftId null)", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await setSelect(el, 'wt-combobox[name="cover-shift"]', "s1");
    await setSelect(el, 'wt-combobox[name="cover-colleague"]', "col1");
    await el.updateComplete;
    root(el).querySelector<HTMLElement>("wt-button.cover-submit")!.click();
    await flush(el);
    expect(api.requestSwap).toHaveBeenCalledWith({
      fromShiftId: "s1",
      toPersonId: "col1",
      toShiftId: null,
    });
  });

  it("picks the shift, the colleague and the kind of absence from the shared dropdowns", async () => {
    const started = {
      ...shifts[0]!,
      id: "started",
      startsAt: "2026-05-01T10:00:00Z",
      endsAt: "2026-05-01T17:00:00Z",
    };
    const api = stubApi({ listMyShifts: vi.fn().mockResolvedValue([started, ...shifts]) });
    const { el } = await mount(api);
    const dropdown = (name: string) =>
      root(el).querySelector<WtCombobox>(`wt-combobox[name="${name}"]`);
    const shift = dropdown("cover-shift");
    const colleague = dropdown("cover-colleague");
    const kind = dropdown("abs-kind");
    for (const box of [shift, colleague, kind]) {
      expect(box).not.toBeNull();
      expect(box!.getAttribute("search")).toBe("auto");
      expect(box!.searchPlaceholder).toBe(t("form.combobox_search"));
      expect(box!.noResultsLabel).toBe(t("form.combobox_no_results"));
    }
    expect(shift!.label).toBe(hoursText(currentLocale(), "schedule.cover_shift"));
    expect(shift!.placeholder).toBe("—");
    expect(shift!.options).toEqual([
      { value: "", label: "—" },
      { value: "s1", label: "Mon 4 May 09:00–17:00 · bar" },
    ]);
    expect(shift!.value).toBe("");
    expect(colleague!.label).toBe(hoursText(currentLocale(), "schedule.cover_colleague"));
    expect(colleague!.placeholder).toBe("—");
    expect(colleague!.options).toEqual([
      { value: "", label: "—" },
      { value: "col1", label: "Colleague" },
    ]);
    expect(kind!.label).toBe(hoursText(currentLocale(), "schedule.absence_kind"));
    expect(kind!.options).toEqual(
      ["holiday", "sick_leave", "leave", "unpaid"].map((value) => ({
        value,
        label: hoursText(
          currentLocale(),
          `schedule.kind.${value}` as Parameters<typeof hoursText>[1],
        ),
      })),
    );
    expect(kind!.value).toBe("holiday");

    await chooseOption(shift!, "s1");
    await chooseOption(colleague!, "col1");
    await el.updateComplete;
    root(el).querySelector<HTMLElement>("wt-button.cover-submit")!.click();
    await flush(el);
    expect(api.requestSwap).toHaveBeenCalledWith({
      fromShiftId: "s1",
      toPersonId: "col1",
      toShiftId: null,
    });
    expect(shift!.value).toBe("");
    expect(colleague!.value).toBe("");
  });

  it("lists the shifts to offer by date, not by the name of the day", async () => {
    const on = (id: string, day: string): MyShift => ({
      ...shifts[0]!,
      id,
      startsAt: `2026-05-${day}T09:00:00Z`,
      endsAt: `2026-05-${day}T17:00:00Z`,
    });
    const api = stubApi({
      listMyShifts: vi.fn().mockResolvedValue([on("mon", "04"), on("tue", "05"), on("fri", "08")]),
    });
    const { el } = await mount(api);
    expect(
      await shownOptions(root(el).querySelector<WtCombobox>('wt-combobox[name="cover-shift"]')!),
    ).toEqual([
      "—",
      "Mon 4 May 09:00–17:00 · bar",
      "Tue 5 May 09:00–17:00 · bar",
      "Fri 8 May 09:00–17:00 · bar",
    ]);
  });

  it("draws each dropdown wide enough for its whole label, before anything is chosen", async () => {
    const { el } = await mount(stubApi());
    for (const name of ["cover-shift", "cover-colleague", "abs-kind"]) {
      const box = root(el).querySelector<WtCombobox>(`wt-combobox[name="${name}"]`)!;
      await box.updateComplete;
      const label = box.shadowRoot!.querySelector<HTMLElement>(".field-label-text")!;
      expect({ name, cut: label.scrollWidth > label.clientWidth }).toEqual({ name, cut: false });
    }
  });

  it("excludes the operator from the colleague picker (you cannot offer to yourself)", async () => {
    const { el } = await mount(stubApi());
    const options = root(el)
      .querySelector<WtCombobox>('wt-combobox[name="cover-colleague"]')!
      .options.map((o) => o.value);
    expect(options).toContain("col1");
    expect(options).not.toContain("me");
  });

  it("Request time off submits the kind, dates and note", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    await setSelect(el, 'wt-combobox[name="abs-kind"]', "leave");
    setInput(el, "wt-input.abs-from", "2026-07-01");
    setInput(el, "wt-input.abs-to", "2026-07-05");
    setInput(el, "wt-input.abs-note", "Wedding");
    await el.updateComplete;
    root(el).querySelector<HTMLElement>("wt-button.abs-submit")!.click();
    await flush(el);
    expect(api.requestAbsence).toHaveBeenCalledWith({
      kind: "leave",
      startsOn: "2026-07-01",
      endsOn: "2026-07-05",
      note: "Wedding",
    });
  });

  it("surfaces an overlap rejection as a friendly message below the time-off form, never the raw code", async () => {
    const api = stubApi({
      requestAbsence: vi.fn().mockRejectedValue({ code: "absence.overlaps" }),
    });
    const { el } = await mount(api);
    setInput(el, "wt-input.abs-from", "2026-08-12");
    setInput(el, "wt-input.abs-to", "2026-08-18");
    await el.updateComplete;
    root(el).querySelector<HTMLElement>("wt-button.abs-submit")!.click();
    await flush(el);
    const actions = root(el).querySelector<HTMLElementTagNameMap["wt-form-actions"]>(
      ".request-absence wt-form-actions",
    )!;
    await actions.updateComplete;
    expect(actions.shadowRoot!.textContent).toContain(codeMessage("absence.overlaps"));
    expect(actions.shadowRoot!.textContent).not.toContain("absence.overlaps");
    expect(root(el).textContent).not.toContain("absence.overlaps");
    el.visitLocale = currentLocale() === "es-ES" ? "en-GB" : "es-ES";
    await el.updateComplete;
    root(el).querySelector<HTMLElement>("wt-button.abs-submit")!.click();
    await flush(el);
    expect(actions.shadowRoot!.textContent).toContain(
      codeMessage("absence.overlaps", el.visitLocale),
    );
  });

  it("surfaces a codeless rejection as the generic banner", async () => {
    await page.viewport(390, 844);
    const api = stubApi({ acceptSwap: vi.fn().mockRejectedValue(new Error("offline")) });
    const { el } = await mount(api);
    expect(root(el).querySelector("[data-refusal=accept]")).toBeNull();
    root(el).querySelector<HTMLElement>("wt-button.accept")!.click();
    await vi.waitFor(() =>
      expect(
        root(el).querySelector('wt-banner[variant="floating-dismissible"][role="alert"]')
          ?.textContent,
      ).toBe(codeMessage("server.internal")),
    );
    expect(api.listMySwaps).toHaveBeenCalledOnce();
    const host = el.parentElement!;
    host.style.cssText += ";position:fixed;inset:0;overflow:auto";
    const button = root(el).querySelector(".abs-submit")!;
    const box = root(el).querySelector("[data-refusal=accept]")!;
    await expect
      .poll(() => {
        host.scrollTop = host.scrollHeight;
        return box.getBoundingClientRect().top - button.getBoundingClientRect().bottom;
      })
      .toBeGreaterThanOrEqual(7.5);
  });

  it("does not offer a shift until both the shift and the colleague are chosen", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    const submit = root(el).querySelector<HTMLElement>("wt-button.cover-submit")!;
    await setSelect(el, 'wt-combobox[name="cover-shift"]', "s1");
    await el.updateComplete;
    expect(submit.hasAttribute("disabled")).toBe(false);
    submit.click();
    await el.updateComplete;
    expect(root(el).querySelector<WtCombobox>('wt-combobox[name="cover-colleague"]')!.error).toBe(
      EMPTY_REQUIRED,
    );
    await setSelect(el, 'wt-combobox[name="cover-shift"]', "");
    await setSelect(el, 'wt-combobox[name="cover-colleague"]', "col1");
    await el.updateComplete;
    expect(submit.hasAttribute("disabled")).toBe(true);
    submit.click();
    await flush(el);
    expect(api.requestSwap).not.toHaveBeenCalled();
  });

  it.each(["abs-from", "abs-to"])("explains a partly entered %s date", async (name) => {
    const { el } = await mount(stubApi());
    setInput(el, name === "abs-from" ? ".abs-to" : ".abs-from", "2026-07-01");
    await el.updateComplete;
    expect(root(el).querySelector(".abs-submit")).toHaveProperty("disabled", false);
    const field = root(el).querySelector("." + name)!.shadowRoot!;
    const input = field.querySelector("input")!;
    input.focus();
    await userEvent.keyboard("01");
    expect(input.validity.badInput).toBe(true);
    root(el).querySelector<HTMLElement>(".abs-submit")!.click();
    await el.updateComplete;
    expect(field.querySelector("[data-error]")?.textContent).toBe("Enter a valid date.");
  });

  it("does not request time off until both dates are given", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    const submit = root(el).querySelector<HTMLElement>("wt-button.abs-submit")!;
    setInput(el, "wt-input.abs-from", "2026-07-01");
    await el.updateComplete;
    expect(submit.hasAttribute("disabled")).toBe(false);
    submit.click();
    await el.updateComplete;
    expect(root(el).querySelector<HTMLElement & { error: string }>("wt-input.abs-to")!.error).toBe(
      EMPTY_REQUIRED,
    );
    setInput(el, "wt-input.abs-from", "");
    setInput(el, "wt-input.abs-to", "2026-07-05");
    await el.updateComplete;
    expect(submit.hasAttribute("disabled")).toBe(true);
    submit.click();
    await flush(el);
    expect(api.requestAbsence).not.toHaveBeenCalled();
  });

  it.each(["wt-input.abs-from", "wt-input.abs-to", "wt-input.abs-note"])(
    "Enter in %s submits the time-off request",
    async (field) => {
      const api = stubApi();
      const { el } = await mount(api);
      setInput(el, "wt-input.abs-from", "2026-07-01");
      setInput(el, "wt-input.abs-to", "2026-07-05");
      await el.updateComplete;
      const host = root(el).querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
        field,
      )!;
      await host.updateComplete;
      host
        .shadowRoot!.querySelector("input")!
        .dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }),
        );
      await vi.waitFor(() =>
        expect(api.requestAbsence).toHaveBeenCalledWith({
          kind: "holiday",
          startsOn: "2026-07-01",
          endsOn: "2026-07-05",
          note: null,
        }),
      );
    },
  );

  it("ignores a re-fired Accept while one is still in flight (the busy guard)", async () => {
    // acceptSwap never resolves, so the first tap leaves the action in flight; a synchronous second tap
    // (before the disabled re-render lands) must be a no-op — the `busy` guard, one request per action.
    const acceptSwap = vi.fn().mockReturnValue(new Promise<void>(() => {}));
    const { el } = await mount(stubApi({ acceptSwap }));
    const btn = root(el).querySelector<HTMLElement>("wt-button.accept")!;
    btn.click();
    btn.click();
    expect(acceptSwap).toHaveBeenCalledOnce();
  });

  it("centres the schedule heading with Back at its leading edge", async () => {
    const { el } = await mount(stubApi());
    const screen = page.elementLocator(el);
    const title = screen.getByRole("heading", { name: t("schedule.title"), exact: true }).element();
    const header = title.closest("header")!.getBoundingClientRect();
    const heading = title.getBoundingClientRect();
    const back = screen.getByRole("button", { name: t("schedule.back"), exact: true }).element();
    expect(
      Math.abs(heading.left + heading.width / 2 - (header.left + header.width / 2)),
    ).toBeLessThan(2);
    expect(back.getBoundingClientRect().right).toBeLessThan(heading.left);
  });

  it("emits back-to-counter when Back is tapped", async () => {
    const { el } = await mount(stubApi());
    const seen = vi.fn();
    el.addEventListener("back-to-counter", seen);
    await page
      .elementLocator(el)
      .getByRole("button", { name: t("schedule.back"), exact: true })
      .click();
    expect(seen).toHaveBeenCalledOnce();
  });

  it.each([
    ["en-GB", "schedule.back", "Back to counter"],
    ["es-ES", "schedule.back", "Volver a la caja"],
    ["en-GB", "action.back", "Back"],
    ["es-ES", "action.back", "Atrás"],
  ] as const)("in %s, the Back given %s reads %s", async (language, backKey, words) => {
    const previous = currentLocale();
    try {
      setLocale(language);
      const { el } = await mount(stubApi());
      (el as TillScheduleScreen & { backKey: string }).backKey = backKey;
      await el.updateComplete;
      await expect
        .element(page.elementLocator(el).getByRole("button", { name: words, exact: true }))
        .toBeVisible();
    } finally {
      setLocale(previous);
    }
  });

  it("shows a load-failed status when the initial load rejects", async () => {
    const api = stubApi({ listMyShifts: vi.fn().mockRejectedValue(new Error("network")) });
    const { el } = await mount(api);
    expect(root(el).querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      t("schedule.shifts_failed"),
    );
  });

  it("leaves a gap between a failed first read and the first list heading", async () => {
    const failed = () => vi.fn().mockRejectedValue(new Error("network"));
    const { el } = await mount(
      stubApi({
        listMyShifts: failed(),
        listMySwaps: failed(),
        listMyAbsences: failed(),
      }),
    );
    const panel = root(el).querySelector<HTMLElement>("[data-first-read-failed]")!;
    const heading = root(el).querySelector(".shifts h2")!;
    expect(heading.getBoundingClientRect().top).toBeGreaterThan(
      panel.getBoundingClientRect().bottom,
    );
  });

  it("does not call a list that never loaded empty when the first load fails", async () => {
    const api = stubApi({
      listMyShifts: vi.fn().mockRejectedValue(new Error("network")),
      listMySwaps: vi.fn().mockRejectedValue(new Error("network")),
      listMyAbsences: vi.fn().mockRejectedValue(new Error("network")),
    });
    const { el } = await mount(api);
    const text = root(el).textContent!;
    expect(root(el).querySelector('[role="alert"]')?.textContent).toContain(
      t("schedule.load_failed"),
    );
    expect(root(el).querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(text).not.toContain(t("schedule.loading"));
    expect(text).not.toContain(hoursText(currentLocale(), "schedule.shifts_empty"));
    expect(text).not.toContain(hoursText(currentLocale(), "schedule.swaps_empty"));
    expect(text).not.toContain(hoursText(currentLocale(), "schedule.absences_empty"));
  });

  it("keeps the loaded rows when a later reload fails", async () => {
    const listMyShifts = vi
      .fn()
      .mockResolvedValueOnce(shifts)
      .mockRejectedValueOnce(new Error("network"));
    const { el } = await mount(stubApi({ listMyShifts }));
    root(el).querySelector<HTMLElement>("wt-button.accept")!.click();
    await vi.waitFor(() =>
      expect(root(el).querySelector('[role="alert"]')?.textContent?.trim()).toBe(
        t("schedule.shifts_failed"),
      ),
    );
    expect(listMyShifts).toHaveBeenCalledTimes(2);
    const panel = root(el).querySelector<HTMLElement>("[data-first-read-failed]")!;
    expect(panel).not.toBeNull();
    expect(panel?.querySelector("[data-danger-icon]")).not.toBeNull();
    const shift = root(el).querySelector(".shift")!;
    expect(shift.getBoundingClientRect().top).toBeGreaterThan(panel.getBoundingClientRect().bottom);
    expect(root(el).querySelectorAll(".shift")).toHaveLength(1);
    expect(root(el).querySelectorAll(".swap")).toHaveLength(3);
    expect(root(el).querySelectorAll(".absence")).toHaveLength(1);
  });

  it("Try again after a failed first load loads the lists and offers the shifts for cover", async () => {
    const api = stubApi({
      listMyShifts: vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValue(shifts),
      listMySwaps: vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValue(swaps),
      listMyAbsences: vi
        .fn()
        .mockRejectedValueOnce(new Error("network"))
        .mockResolvedValue(absences),
    });
    const { el } = await mount(api);
    const shiftPicker = () =>
      root(el).querySelector<WtCombobox>('wt-combobox[name="cover-shift"]')!;
    expect(shiftPicker().options.map((o) => o.value)).toEqual([""]);
    const retry = root(el).querySelector<HTMLElement>("[data-first-read-retry]");
    expect(retry?.textContent?.trim()).toBe(t("schedule.retry"));
    retry!.click();
    await flush(el);
    expect(api.listMyShifts).toHaveBeenCalledTimes(2);
    expect(root(el).textContent).not.toContain(t("schedule.load_failed"));
    expect(root(el).querySelector("[data-first-read-retry]")).toBeNull();
    expect(root(el).querySelectorAll(".shift")).toHaveLength(1);
    expect(root(el).querySelectorAll(".swap")).toHaveLength(3);
    expect(root(el).querySelectorAll(".absence")).toHaveLength(1);
    expect(shiftPicker().options.map((o) => o.value)).toEqual(["", "s1"]);
  });

  it.each(["en-GB", "es-ES"])(
    "%s retries an unanswered GET for shifts and keeps swaps and absences",
    async (language) => {
      const previous = currentLocale();
      let first = true;
      const api = new TillApi("", async (url, init) => {
        if (String(url).includes("/shifts?")) {
          if (!first) return Response.json(shifts);
          first = false;
          return stalledRead(init?.signal);
        }
        return Response.json(String(url).endsWith("/swaps") ? swaps : absences);
      });
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        setLocale(language);
        const { el } = await mountWidget<TillScheduleScreen>("till-schedule-screen", {
          api,
          staff,
          operatorPersonId: "me",
        });
        expect(root(el).querySelector('[role="status"]')?.getAttribute("aria-label")).toBe(
          t("schedule.loading"),
        );
        await vi.advanceTimersByTimeAsync(25_000);
        vi.useRealTimers();
        expect(root(el).querySelector("[data-first-read-failed]")?.textContent).toContain(
          language === "en-GB" ? "Can't reach the box." : "No se puede conectar con el servidor.",
        );
        expect(root(el).querySelector(".swap")).not.toBeNull();
        expect(root(el).querySelector(".absence")).not.toBeNull();
        const retry = root(el).querySelector<HTMLElement>("[data-first-read-retry]")!;
        expect(retry.textContent).toContain(language === "en-GB" ? "Try again" : "Reintentar");
        retry.click();
        await expect.poll(() => root(el).querySelector(".shift")).not.toBeNull();
        expect(root(el).querySelector("[data-first-read-failed]")).toBeNull();
      } finally {
        setLocale(previous);
        vi.useRealTimers();
      }
    },
  );

  it("names the failed read once and shows the lists that loaded", async () => {
    const api = stubApi({
      listMySwaps: vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValue(swaps),
    });
    const { el } = await mount(api);
    expect(root(el).querySelectorAll(".shift")).toHaveLength(1);
    expect(root(el).querySelectorAll(".absence")).toHaveLength(1);
    expect(root(el).querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      t("schedule.swaps_failed"),
    );
    expect(root(el).querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(root(el).textContent).not.toContain(hoursText(currentLocale(), "schedule.swaps_empty"));
    root(el).querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await flush(el);
    expect(api.listMySwaps).toHaveBeenCalledTimes(2);
    expect(root(el).querySelector("[data-first-read-failed]")).toBeNull();
    expect(root(el).querySelectorAll(".swap")).toHaveLength(3);
  });

  it("does not start a second load when Try again is pressed while one is running", async () => {
    let answer: (rows: MySwap[]) => void = () => {};
    const listMySwaps = vi
      .fn()
      .mockRejectedValueOnce(new Error("network"))
      .mockReturnValueOnce(new Promise<MySwap[]>((resolve) => (answer = resolve)))
      .mockResolvedValue(swaps);
    const api = stubApi({ listMySwaps });
    const { el } = await mount(api);
    const retry = root(el).querySelector<HTMLElement>("[data-first-read-retry]")!;
    retry.click();
    retry.click();
    await el.updateComplete;
    retry.click();
    expect(listMySwaps).toHaveBeenCalledTimes(2);
    expect(api.listMyShifts).toHaveBeenCalledTimes(2);
    answer(swaps);
    await flush(el);
    expect(root(el).querySelectorAll(".swap")).toHaveLength(3);
    expect(listMySwaps).toHaveBeenCalledTimes(2);
  });

  it("clears a list's failure when an action's reload loads that list", async () => {
    const api = stubApi({
      listMyShifts: vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValue(shifts),
    });
    const { el } = await mount(api);
    expect(root(el).querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      t("schedule.shifts_failed"),
    );
    setInput(el, "wt-input.abs-from", "2026-07-01");
    setInput(el, "wt-input.abs-to", "2026-07-05");
    await el.updateComplete;
    root(el).querySelector<HTMLElement>("wt-button.abs-submit")!.click();
    await vi.waitFor(() => expect(api.listMyShifts).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(root(el).querySelector("[data-first-read-failed]")).toBeNull();
    expect(root(el).textContent).not.toContain(t("schedule.load_failed"));
    expect(root(el).querySelector("[data-first-read-retry]")).toBeNull();
    expect(root(el).querySelectorAll(".shift")).toHaveLength(1);
  });

  it("still ignores Try again while a newer load runs, after an older load finishes", async () => {
    let answerFirst: (rows: MyShift[]) => void = () => {};
    const listMyShifts = vi
      .fn()
      .mockReturnValueOnce(new Promise<MyShift[]>((resolve) => (answerFirst = resolve)))
      .mockReturnValueOnce(new Promise<MyShift[]>(() => {}))
      .mockResolvedValue(shifts);
    const api = stubApi({
      listMyShifts,
      listMySwaps: vi.fn().mockRejectedValue(new Error("network")),
    });
    const { el } = await mount(api);
    setInput(el, "wt-input.abs-from", "2026-07-01");
    setInput(el, "wt-input.abs-to", "2026-07-05");
    await el.updateComplete;
    root(el).querySelector<HTMLElement>("wt-button.abs-submit")!.click();
    await vi.waitFor(() => expect(listMyShifts).toHaveBeenCalledTimes(2));
    answerFirst(shifts);
    await flush(el);
    root(el).querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await flush(el);
    expect(listMyShifts).toHaveBeenCalledTimes(2);
  });

  it("ignores a failure that arrives from before the screen was reopened", async () => {
    let failFirst: (error: Error) => void = () => {};
    const listMySwaps = vi
      .fn()
      .mockReturnValueOnce(new Promise<MySwap[]>((_, reject) => (failFirst = reject)))
      .mockResolvedValue(swaps);
    const { el, host } = await mount(stubApi({ listMySwaps }));
    el.remove();
    host.appendChild(el);
    await flush(el);
    expect(listMySwaps).toHaveBeenCalledTimes(2);
    failFirst(new Error("network"));
    await flush(el);
    expect(root(el).querySelector("[data-first-read-failed]")).toBeNull();
    expect(root(el).querySelectorAll(".swap")).toHaveLength(3);
  });

  it("does not load when Try again is pressed after the screen has been removed", async () => {
    const api = stubApi({
      listMySwaps: vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValue(swaps),
    });
    const { el } = await mount(api);
    const retry = root(el).querySelector<HTMLElement>("[data-first-read-retry]")!;
    el.remove();
    retry.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.listMySwaps).toHaveBeenCalledOnce();
    expect(api.listMyShifts).toHaveBeenCalledOnce();
  });

  it("uses the empty sentence only for lists that answered without rows", async () => {
    const { el } = await mount(
      stubApi({
        listMyShifts: vi.fn().mockResolvedValue([]),
        listMySwaps: vi.fn().mockResolvedValue([]),
        listMyAbsences: vi.fn().mockResolvedValue([]),
      }),
    );
    expect(
      [...root(el).querySelectorAll(".empty-read-message")].map((node) => node.textContent),
    ).toEqual([
      hoursText(currentLocale(), "schedule.shifts_empty"),
      hoursText(currentLocale(), "schedule.swaps_empty"),
      hoursText(currentLocale(), "schedule.absences_empty"),
    ]);
  });

  it("shows placeholders while the first load is pending", async () => {
    const api = stubApi({ listMyShifts: vi.fn().mockReturnValue(new Promise(() => {})) });
    const { el } = await mount(api);
    const status = root(el).querySelector('[role="status"]');
    await vi.waitFor(() => expect(root(el).querySelector(".shifts wt-placeholder")).not.toBeNull());
    expect(status?.getAttribute("aria-label")).toBe(t("schedule.loading"));
  });

  it("shows one waiting notice when only shifts have arrived", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const pending = () => new Promise(() => {});
      const { el } = await mountWidget<TillScheduleScreen>("till-schedule-screen", {
        api: stubApi({ listMySwaps: vi.fn(pending), listMyAbsences: vi.fn(pending) }),
        staff,
        operatorPersonId: "me",
      });
      await vi.advanceTimersByTimeAsync(6000);
      expect(root(el).querySelector(".shift")).not.toBeNull();
      expect(root(el).querySelectorAll('[data-stage="waiting"]')).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows one loading status, and no lists, while no list has answered", async () => {
    const pending = () => vi.fn().mockReturnValue(new Promise(() => {}));
    const api = stubApi({
      listMyShifts: pending(),
      listMySwaps: pending(),
      listMyAbsences: pending(),
    });
    const { el } = await mount(api);
    const statuses = root(el).querySelectorAll('[role="status"][aria-label]');
    expect(statuses).toHaveLength(1);
    expect(statuses[0]!.getAttribute("aria-label")).toBe(t("schedule.loading"));
    expect(root(el).querySelector("section")).toBeNull();
  });

  it("shows the swaps and time off that answered while shifts are still loading", async () => {
    const api = stubApi({ listMyShifts: vi.fn().mockReturnValue(new Promise(() => {})) });
    const { el } = await mount(api);
    expect(root(el).querySelectorAll(".swap")).toHaveLength(3);
    expect(root(el).querySelectorAll(".absence")).toHaveLength(1);
    const statuses = root(el).querySelectorAll('[role="status"][aria-label]');
    expect(statuses).toHaveLength(1);
    expect(root(el).querySelector('.shifts [role="status"]')?.getAttribute("aria-label")).toBe(
      t("schedule.loading"),
    );
    expect(root(el).textContent).not.toContain(hoursText(currentLocale(), "schedule.shifts_empty"));
    const shiftPicker = root(el).querySelector<WtCombobox>('wt-combobox[name="cover-shift"]')!;
    expect(shiftPicker.options.map((o) => o.value)).toEqual([""]);
    expect(root(el).querySelector("wt-button.cover-submit")!.hasAttribute("disabled")).toBe(true);
  });

  it("shows the loading status under swaps while swaps are still loading", async () => {
    const api = stubApi({ listMySwaps: vi.fn().mockReturnValue(new Promise(() => {})) });
    const { el } = await mount(api);
    expect(root(el).querySelectorAll(".shift")).toHaveLength(1);
    expect(root(el).querySelectorAll(".absence")).toHaveLength(1);
    expect(root(el).querySelectorAll('[role="status"][aria-label]')).toHaveLength(1);
    expect(root(el).querySelector('.swaps [role="status"]')?.getAttribute("aria-label")).toBe(
      t("schedule.loading"),
    );
  });

  it("shows the loading status under a failed list while Try again asks for it again", async () => {
    const api = stubApi({
      listMySwaps: vi
        .fn()
        .mockRejectedValueOnce(new Error("network"))
        .mockReturnValueOnce(new Promise(() => {})),
    });
    const { el } = await mount(api);
    expect(root(el).querySelector('.swaps [role="status"]')).toBeNull();
    root(el).querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await flush(el);
    expect(root(el).querySelector("[data-first-read-failed]")).toBeNull();
    expect(root(el).querySelector('.swaps [role="status"]')?.getAttribute("aria-label")).toBe(
      t("schedule.loading"),
    );
    expect(root(el).querySelectorAll(".shift")).toHaveLength(1);
  });

  it("shows Try again as loading while an action's reload runs, and stops when it settles", async () => {
    let failReload!: (error: Error) => void;
    const listMySwaps = vi
      .fn()
      .mockRejectedValueOnce(new Error("network"))
      .mockReturnValueOnce(new Promise<MySwap[]>((_, reject) => (failReload = reject)));
    const { el } = await mount(stubApi({ listMySwaps }));
    const retry = () => root(el).querySelector<WtButton>("[data-first-read-retry]")!;
    expect(retry().hasAttribute("loading")).toBe(false);
    setInput(el, "wt-input.abs-from", "2026-07-01");
    setInput(el, "wt-input.abs-to", "2026-07-05");
    await el.updateComplete;
    root(el).querySelector<HTMLElement>("wt-button.abs-submit")!.click();
    await vi.waitFor(() => expect(listMySwaps).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(retry().loading).toBe(true);
    expect(retry().hasAttribute("loading")).toBe(true);
    failReload(new Error("network"));
    await flush(el);
    expect(retry().loading).toBe(false);
    expect(retry().hasAttribute("loading")).toBe(false);
  });

  it("drops an older load's rows when they arrive after a newer load's", async () => {
    let answerOld!: (rows: MySwap[]) => void;
    const listMySwaps = vi
      .fn()
      .mockReturnValueOnce(new Promise<MySwap[]>((resolve) => (answerOld = resolve)))
      .mockResolvedValue([]);
    const { el } = await mount(stubApi({ listMySwaps }));
    setInput(el, "wt-input.abs-from", "2026-07-01");
    setInput(el, "wt-input.abs-to", "2026-07-05");
    await el.updateComplete;
    root(el).querySelector<HTMLElement>("wt-button.abs-submit")!.click();
    await vi.waitFor(() => expect(listMySwaps).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(root(el).textContent).toContain(hoursText(currentLocale(), "schedule.swaps_empty"));
    answerOld(swaps);
    await flush(el);
    expect(root(el).querySelectorAll(".swap")).toHaveLength(0);
    expect(root(el).textContent).toContain(hoursText(currentLocale(), "schedule.swaps_empty"));
  });

  it("drops an older load's failure when it arrives after a newer load loaded the list", async () => {
    let failOld!: (error: Error) => void;
    const listMySwaps = vi
      .fn()
      .mockReturnValueOnce(new Promise<MySwap[]>((_, reject) => (failOld = reject)))
      .mockResolvedValue(swaps);
    const { el } = await mount(stubApi({ listMySwaps }));
    setInput(el, "wt-input.abs-from", "2026-07-01");
    setInput(el, "wt-input.abs-to", "2026-07-05");
    await el.updateComplete;
    root(el).querySelector<HTMLElement>("wt-button.abs-submit")!.click();
    await vi.waitFor(() => expect(listMySwaps).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(root(el).querySelectorAll(".swap")).toHaveLength(3);
    failOld(new Error("network"));
    await flush(el);
    expect(root(el).querySelector("[data-first-read-failed]")).toBeNull();
    expect(root(el).querySelector("[data-first-read-retry]")).toBeNull();
    expect(root(el).querySelectorAll(".swap")).toHaveLength(3);
  });

  it("drops a chosen shift that a reload no longer lists, and keeps one it still lists", async () => {
    const earlier: MyShift = {
      ...shifts[0]!,
      id: "s0",
      startsAt: "2026-05-03T09:00:00Z",
      endsAt: "2026-05-03T17:00:00Z",
    };
    const listMyShifts = vi
      .fn()
      .mockResolvedValueOnce(shifts)
      .mockResolvedValueOnce([earlier, ...shifts])
      .mockResolvedValueOnce([earlier]);
    const api = stubApi({ listMyShifts });
    const { el } = await mount(api);
    const shift = root(el).querySelector<WtCombobox>('wt-combobox[name="cover-shift"]')!;
    const submit = root(el).querySelector<HTMLElement>("wt-button.cover-submit")!;
    await setSelect(el, 'wt-combobox[name="cover-shift"]', "s1");
    await setSelect(el, 'wt-combobox[name="cover-colleague"]', "col1");
    await el.updateComplete;
    expect(submit.hasAttribute("disabled")).toBe(false);

    root(el).querySelector<HTMLElement>("wt-button.accept")!.click();
    await vi.waitFor(() => expect(listMyShifts).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(shift.value).toBe("s1");
    expect(submit.hasAttribute("disabled")).toBe(false);

    root(el).querySelector<HTMLElement>("wt-button.accept")!.click();
    await vi.waitFor(() => expect(listMyShifts).toHaveBeenCalledTimes(3));
    await flush(el);
    expect(root(el).querySelectorAll(".shift")).toHaveLength(1);
    expect(shift.value).toBe("");
    expect(submit.hasAttribute("disabled")).toBe(false);
    submit.click();
    await flush(el);
    expect(api.requestSwap).not.toHaveBeenCalled();
    expect(root(el).querySelector<WtCombobox>('wt-combobox[name="cover-shift"]')!.error).toBe(
      EMPTY_REQUIRED,
    );
  });

  it("drops a chosen colleague the staff list no longer offers, and keeps one it still offers", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    const colleague = root(el).querySelector<WtCombobox>('wt-combobox[name="cover-colleague"]')!;
    const submit = root(el).querySelector<HTMLElement>("wt-button.cover-submit")!;
    await setSelect(el, 'wt-combobox[name="cover-shift"]', "s1");
    await setSelect(el, 'wt-combobox[name="cover-colleague"]', "col1");
    await el.updateComplete;

    el.staff = [
      { personId: "me", displayName: "Me" },
      { personId: "col2", displayName: "Other" },
      { personId: "col1", displayName: "Colleague" },
    ];
    await el.updateComplete;
    expect(colleague.value).toBe("col1");
    expect(submit.hasAttribute("disabled")).toBe(false);

    el.staff = [
      { personId: "me", displayName: "Me" },
      { personId: "col2", displayName: "Other" },
    ];
    await el.updateComplete;
    expect(colleague.value).toBe("");
    expect(submit.hasAttribute("disabled")).toBe(false);
    submit.click();
    await flush(el);
    expect(api.requestSwap).not.toHaveBeenCalled();
    expect(root(el).querySelector<WtCombobox>('wt-combobox[name="cover-colleague"]')!.error).toBe(
      EMPTY_REQUIRED,
    );
  });

  it("drops a chosen colleague who becomes the operator", async () => {
    const api = stubApi();
    const { el } = await mount(api);
    const colleague = root(el).querySelector<WtCombobox>('wt-combobox[name="cover-colleague"]')!;
    const submit = root(el).querySelector<HTMLElement>("wt-button.cover-submit")!;
    await setSelect(el, 'wt-combobox[name="cover-shift"]', "s1");
    await setSelect(el, 'wt-combobox[name="cover-colleague"]', "col1");
    await el.updateComplete;
    expect(submit.hasAttribute("disabled")).toBe(false);
    el.operatorPersonId = "col1";
    await el.updateComplete;
    expect(colleague.value).toBe("");
    expect(submit.hasAttribute("disabled")).toBe(false);
    submit.click();
    await flush(el);
    expect(api.requestSwap).not.toHaveBeenCalled();
    expect(root(el).querySelector<WtCombobox>('wt-combobox[name="cover-colleague"]')!.error).toBe(
      EMPTY_REQUIRED,
    );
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
  expect(el.shadowRoot!.textContent).toContain("Mon 4 May 09:00–17:00 · Kitchen · Sous chef");
  expect(
    el.shadowRoot!.querySelector(".shift")?.textContent ?? el.shadowRoot!.textContent,
  ).not.toContain("· bar");
});
