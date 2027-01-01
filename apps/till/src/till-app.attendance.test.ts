import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, openTillMore } from "./widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { en } from "./i18n/strings.js";
import {
  askAtClockIn,
  clockApp,
  clockPage,
  clockState,
  deferred,
  pageButton,
  shellAction,
  signIn,
  working,
} from "../test/clock-app.js";
import {
  attendanceEntry,
  attendanceInbox,
  attendanceItem,
  attendancePrompt,
  attendanceRotaPrompt,
  attendanceTillUsePrompt,
} from "../test/attendance-fixtures.js";
import type { AttendanceCommandResult, AttendanceInbox } from "./api/client.js";
import type { TimeEntryRecord } from "@waitron/workforce/projection";
import type { TillClockState } from "./api/attendance-api.js";
import { codeMessage } from "./i18n/codes.js";
import { liveReadFixture } from "../test/live-connection.js";
import { NO_BOX_ANSWERING, ServerRouter } from "./api/server-router.js";
import type { TillApp } from "./till-app.js";
import type { AttendanceQuestions } from "@waitron/workforce/attendance-questions";

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  localStorage.clear();
  setLocale(locale);
});
const questions = (el: TillApp) =>
  el.shadowRoot!.querySelector<AttendanceQuestions>("workforce-attendance-questions");
async function questionButton(el: TillApp, selector: string) {
  await vi.waitFor(() =>
    expect(questions(el)?.shadowRoot!.querySelector(selector) ?? null).not.toBeNull(),
  );
  await userEvent.click(questions(el)!.shadowRoot!.querySelector<HTMLElement>(selector)!);
}
async function openHoursDay(el: TillApp) {
  await userEvent.click(await myHoursRow(el));
  const row = await vi.waitFor(() => {
    const target = el
      .shadowRoot!.querySelector("till-hours-screen")
      ?.shadowRoot!.querySelector<HTMLButtonElement>('[data-fix="2026-01-05"]');
    expect(target?.disabled).toBe(false);
    return target!;
  });
  await userEvent.click(row);
  return vi.waitFor(() => {
    const day = el.shadowRoot!.querySelector("till-attendance-day-dialog");
    expect(day?.view?.date).toBe("2026-01-05");
    return day!;
  });
}
function inbox(): AttendanceInbox {
  const entry = attendanceEntry({ personId: "p1" });
  return {
    ...attendanceInbox([
      attendancePrompt({
        personId: "p1",
        timeZone: "Europe/Madrid",
        history: [entry],
      }),
    ]),
    personId: "p1",
    timeZone: "Europe/Madrid",
  };
}
async function myHoursRow(el: TillApp) {
  const shell = el.shadowRoot!.querySelector("till-shell")!;
  const menu = await openTillMore(shell, "you");
  return vi.waitFor(() => {
    const row = menu.querySelector<HTMLButtonElement>("button[data-my-hours]");
    expect(row).not.toBeNull();
    return row!;
  });
}
const empty = (): AttendanceInbox => ({ ...inbox(), prompts: [], items: [] });

describe("till attendance at sign-in and Clock in", () => {
  it("sign-in with an open question shows Clock in, not Check your times, and counts it on My hours", async () => {
    const f = await clockApp();
    f.api.getAttendanceInbox.mockResolvedValue(inbox());
    await signIn(f.el);
    await vi.waitFor(() => expect(f.api.getAttendanceInbox).toHaveBeenCalledTimes(1));
    await f.api.getAttendanceInbox.mock.results[0]!.value;
    await vi.waitFor(() =>
      expect(clockPage(f.el)?.shadowRoot!.querySelector("[data-clock-in]")).toBeTruthy(),
    );
    await f.el.updateComplete;
    expect(questions(f.el)).toBeNull();
    await pageButton(f.el, "[data-cancel]");
    await working(f.el);
    expect(questions(f.el)).toBeNull();
    const row = await myHoursRow(f.el);
    expect(row.getAttribute("aria-label")).toBe(`${t("hours.mine")} 1`);
    expect(row.querySelector("wt-count-badge")!.tone).toBe("warning");
    expect(f.api.clockIn).not.toHaveBeenCalled();
  });

  const tipDepartments = [
    { id: "bar", name: "Bar" },
    { id: "deli", name: "Deli" },
  ];
  it("keeps the assigned department visible after refusal and lets staff retry", async () => {
    const state = { ...clockState("working", "in"), tipDepartments, currentTipDepartment: "bar" };
    const f = await clockApp({ state });
    const retry = deferred<TillClockState>();
    f.api.changeClockDepartment
      .mockRejectedValueOnce(new Error())
      .mockReturnValueOnce(retry.promise)
      .mockResolvedValue({ ...state, currentTipDepartment: "deli" });
    await signIn(f.el);
    await working(f.el);
    const menu = await openTillMore(f.el.shadowRoot!.querySelector("till-shell")!, "you");
    const row = menu.querySelector<HTMLElementTagNameMap["wt-menu-row"]>(
      "wt-menu-row[data-tip-department]",
    )!;
    await userEvent.click(row);
    const deli = page.getByText("Deli", { exact: true });
    await deli.click();
    await expect.element(page.getByText(en["first_read.failed"]), { timeout: 1500 }).toBeVisible();
    await expect.element(deli).toBeVisible();
    expect(row.value).toBe("Bar");
    await deli.click();
    await expect.element(page.getByText(en["first_read.failed"])).not.toBeInTheDocument();
    retry.reject({ code: NO_BOX_ANSWERING });
    await vi.waitFor(() =>
      expect(menu.querySelector("till-own-account-editor")!.shadowRoot!.textContent).toContain(
        en["server.none_answering"],
      ),
    );
    await deli.click();
    await vi.waitFor(() => expect(row.value).toBe("Deli"));
  });

  it("changes to Both in the signed-in You menu", async () => {
    const state = { ...clockState("working", "in"), tipDepartments, currentTipDepartment: "bar" };
    const f = await clockApp({ state });
    f.api.changeClockDepartment.mockResolvedValue({ ...state, currentTipDepartment: null });
    await signIn(f.el);
    await working(f.el);
    const menu = await openTillMore(f.el.shadowRoot!.querySelector("till-shell")!, "you");
    const row = menu.querySelector<HTMLElementTagNameMap["wt-menu-row"]>(
      "wt-menu-row[data-tip-department]",
    );
    expect(row?.value).toBe("Bar");
    await userEvent.click(row!);
    const choices = menu
      .querySelector("till-own-account-editor")!
      .shadowRoot!.querySelectorAll("wt-choice-tile");
    expect(choices[0]?.selected).toBe(true);
    await userEvent.click(choices[2]!);
    await vi.waitFor(() => expect(row?.value).toBe("Both"));
    await vi.waitFor(() => expect(row!.matches(":focus-within")).toBe(true));
  });

  it("keeps the chosen tip department through Answer later", async () => {
    const f = await clockApp({ state: { ...clockState(), tipDepartments } });
    f.api.getAttendanceInbox.mockResolvedValue(inbox());
    await signIn(f.el);
    await vi.waitFor(() =>
      expect(clockPage(f.el)?.shadowRoot?.querySelectorAll("wt-choice-tile")).toHaveLength(3),
    );
    const root = clockPage(f.el)!.shadowRoot!;
    expect(
      getComputedStyle(root.querySelector("wt-choice-tile")!.shadowRoot!.querySelector("button")!)
        .fontSize,
    ).toBe("16px");
    expect(root.querySelector("wt-button")!.disabled).toBe(true);
    await userEvent.click(root.querySelectorAll("wt-choice-tile")[1]!);
    await askAtClockIn(f);
    await questionButton(f.el, "[data-cancel]");
    await working(f.el);
    expect(f.api.clockIn).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ tipDepartment: "deli" }),
    );
  });

  it("opens the department question from the menu and remembers Both", async () => {
    const f = await clockApp({
      state: { ...clockState(), tipDepartments, lastTipDepartment: null },
    });
    await signIn(f.el);
    await pageButton(f.el, "[data-cancel]");
    await working(f.el);
    await shellAction(f.el, '[data-clock-action="in"]');
    await vi.waitFor(() =>
      expect(clockPage(f.el)?.shadowRoot?.querySelectorAll("wt-choice-tile")[2]?.selected).toBe(
        true,
      ),
    );
    await pageButton(f.el, "[data-clock-in]");
    await working(f.el);
    expect(f.api.clockIn).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ tipDepartment: null }),
    );
  });

  it("Clock in on the sign-in prompt asks first, and Answer later goes on to the clock-in", async () => {
    const f = await clockApp();
    f.api.getAttendanceInbox.mockResolvedValue(inbox());
    await signIn(f.el);
    await askAtClockIn(f);
    await vi.waitFor(() =>
      expect(questions(f.el)?.shadowRoot!.querySelector("[data-confirm]")).toBeTruthy(),
    );
    expect(f.api.clockIn).not.toHaveBeenCalled();
    await questionButton(f.el, "[data-cancel]");
    await working(f.el);
    expect(f.api.clockIn).toHaveBeenCalledTimes(1);
    expect(f.state().state).toBe("working");
    expect(questions(f.el)).toBeNull();
    expect(clockPage(f.el)).toBeNull();
    expect(f.api.sendAttendanceCommand).not.toHaveBeenCalled();
    expect((await myHoursRow(f.el)).querySelector("wt-count-badge")!.count).toBe(1);
  });

  it("with no open questions, Clock in clocks in straight away and nothing is counted", async () => {
    const f = await clockApp();
    await signIn(f.el);
    await vi.waitFor(() => expect(f.api.getAttendanceInbox).toHaveBeenCalledTimes(1));
    await f.api.getAttendanceInbox.mock.results[0]!.value;
    await pageButton(f.el, "[data-clock-in]");
    await working(f.el);
    expect(f.api.clockIn).toHaveBeenCalledTimes(1);
    expect(f.api.getAttendanceInbox).toHaveBeenCalledTimes(1);
    expect(questions(f.el)).toBeNull();
    expect((await myHoursRow(f.el)).querySelector("wt-count-badge")).toBeNull();
  });

  it("answering from the menu's Clock in drops the count", async () => {
    const f = await clockApp();
    f.api.getAttendanceInbox.mockResolvedValue(inbox());
    await signIn(f.el);
    await pageButton(f.el, "[data-cancel]");
    await working(f.el);
    const hours = await myHoursRow(f.el);
    expect(hours.querySelector("wt-count-badge")!.count).toBe(1);
    await userEvent.click(
      hours.closest("wt-row-actions")!.querySelector<HTMLElement>("[data-floor-layer-back]")!,
    );
    await userEvent.keyboard("{Escape}");
    await shellAction(f.el, '[data-clock-action="in"]');
    await vi.waitFor(() =>
      expect(questions(f.el)?.shadowRoot!.querySelector("[data-confirm]")).toBeTruthy(),
    );
    f.api.getAttendanceInbox.mockResolvedValue(empty());
    await questionButton(f.el, "[data-confirm]");
    await working(f.el);
    expect(f.api.clockIn).toHaveBeenCalledTimes(1);
    expect((await myHoursRow(f.el)).querySelector("wt-count-badge")).toBeNull();
  });

  it("keeps Check your times open through an outage and its refused Retry", async () => {
    const origin = "https://box.example.test";
    let reply: "offline" | "backup" | "trading" = "offline";
    const router = new ServerRouter({
      origin,
      fetchImpl: async (input) => {
        if (reply === "backup" && new URL(String(input)).origin === origin)
          return Response.json({
            acceptingSales: false,
            term: 1,
            nodeId: "node",
            standing: "serving-primary",
            waitingFor: "bucket",
          });
        if (reply !== "trading") throw new TypeError("Failed to fetch");
        return Response.json({ acceptingSales: true, term: 1 });
      },
    });
    const f = await clockApp({ props: { router } });
    router.setServers([
      { nodeId: "node", url: origin, standing: "serving-primary" },
      { url: "https://spare.example.test", standing: "serving-secondary" },
    ]);
    const pending = deferred<AttendanceInbox>();
    const offline = { code: "server.waiting_sales", status: 503 };
    f.api.getAttendanceInbox.mockReturnValueOnce(pending.promise).mockRejectedValue(offline);
    await signIn(f.el);
    await vi.waitFor(() => expect(f.api.getAttendanceInbox).toHaveBeenCalled());
    await pageButton(f.el, "[data-clock-in]");
    await vi.waitFor(() => expect(questions(f.el)).not.toBeNull());
    const open = questions(f.el)!;
    const banner = () =>
      f.el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        "wt-banner[data-server-notice]",
      );
    const words = "Can't reach the box.";

    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    try {
      await router.probeNow();
      await vi.advanceTimersByTimeAsync(21_000);
      await f.el.updateComplete;
      expect(banner()?.message).toBe(words);
      expect(f.el.shadowRoot!.querySelector("till-main-server-strip")).toBeNull();
      expect(questions(f.el)).toBe(open);
    } finally {
      vi.useRealTimers();
      pending.reject(offline);
    }

    const retry = () => open.shadowRoot!.querySelector("[data-first-read-retry]");
    await questionButton(f.el, "[data-first-read-retry]");
    await vi.waitFor(() => {
      expect(f.api.getAttendanceInbox).toHaveBeenCalledTimes(2);
      expect(
        open
          .shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")
          ?.textContent?.trim(),
      ).toBe(words);
    });
    expect(open.shadowRoot!.querySelector('[data-stage="unreachable"]')).not.toBeNull();
    expect(open.shadowRoot!.textContent).not.toContain("WiFi");
    expect(retry()).not.toBeNull();
    expect(banner()).toBeNull();

    reply = "backup";
    await router.probeNow();
    await f.el.updateComplete;
    expect(open.readError?.message).toBe(t("server.checking_backup"));
    expect(retry()).not.toBeNull();

    reply = "trading";
    await router.probeNow();
    await open.updateComplete;
    expect(
      open.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")?.textContent?.trim(),
    ).toBe("Your hours could not be loaded.");
    expect(retry()).not.toBeNull();
    f.api.getAttendanceInbox.mockResolvedValue(inbox());
    await questionButton(f.el, "[data-first-read-retry]");
    await vi.waitFor(() => expect(open.inbox?.prompts).toHaveLength(1));
    expect(open.shadowRoot!.textContent).not.toContain(words);
    expect(questions(f.el)).toBe(open);

    reply = "offline";
    await router.probeNow();
    f.api.sendAttendanceCommand.mockRejectedValueOnce(offline);
    await questionButton(f.el, "[data-confirm]");
    await vi.waitFor(() => expect(open.error).toBe(words));
    reply = "trading";
    await router.probeNow();
    await f.el.updateComplete;
    expect(open.error).toBe("Your response could not be recorded.");
  });

  it("keeps the full-disk strip while attendance questions are open", async () => {
    const f = await clockApp({
      api: {
        getDeviceEquipment: vi.fn().mockResolvedValue({
          roles: [],
          notices: [
            {
              owner: "box",
              key: "storage.disk_full",
              code: "storage.disk_full",
              severity: "error",
              params: {},
            },
          ],
        }),
      },
    });
    f.api.getAttendanceInbox.mockResolvedValue(inbox());
    await signIn(f.el);
    await askAtClockIn(f);
    await vi.waitFor(() =>
      expect(
        f.el.shadowRoot!.querySelector("till-notice-strip")?.shadowRoot?.textContent,
      ).toContain("Tell a manager"),
    );
    expect(f.el.shadowRoot!.querySelector("till-shell")).toBeNull();
  });

  it("shows other notices while attendance questions are open, with no buttons", async () => {
    const openDrawer = vi.fn().mockResolvedValue(undefined);
    const f = await clockApp({
      api: {
        openDrawer,
        getDeviceEquipment: vi.fn().mockResolvedValue({
          roles: [],
          opensDrawer: true,
          notices: [
            {
              owner: "box-clock",
              key: "clock.check_time",
              code: "clock.check_time",
              severity: "notice",
              params: {},
            },
            {
              owner: "box",
              key: "clock.unusable",
              code: "clock.unusable",
              severity: "error",
              params: {},
            },
            {
              owner: "drawers",
              key: "drawer",
              code: "print_job.drawer_expired",
              severity: "warning",
              params: {},
            },
          ],
        }),
      },
    });
    f.api.getAttendanceInbox.mockResolvedValue(inbox());
    await signIn(f.el);
    await askAtClockIn(f);
    await vi.waitFor(() =>
      expect(
        f.el.shadowRoot!.querySelector("till-notice-strip")?.shadowRoot?.textContent,
      ).toContain(en["staff_notice.clock.unusable"]),
    );
    const seen = f.el as unknown as {
      checkTimeOffered: boolean;
      deviceEquipment: { opensDrawer?: boolean } | null;
    };
    expect(seen.checkTimeOffered).toBe(true);
    expect(seen.deviceEquipment?.opensDrawer).toBe(true);
    const strip = f.el.shadowRoot!.querySelector("till-notice-strip")!.shadowRoot!;
    strip.querySelector<HTMLButtonElement>('[aria-controls="notice-list"]')!.click();
    await vi.waitFor(() =>
      expect(strip.textContent).toContain(en["staff_notice.print_job.drawer_expired"]),
    );
    expect(strip.querySelector("[data-check-time]")).toBeNull();
    expect(strip.querySelector("[data-open-drawer]")).toBeNull();
    expect(strip.querySelector("wt-button")).toBeNull();
    expect(strip.querySelector(".hint")).toBeNull();
    const host = f.el.shadowRoot!.querySelector("till-notice-strip")!;
    for (const name of ["till-check-time", "till-open-drawer"]) {
      host.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true }));
    }
    await f.el.updateComplete;
    expect(f.el.shadowRoot!.querySelector("till-box-time-dialog")).toBeNull();
    expect(openDrawer).not.toHaveBeenCalled();
  });

  it("Clock in on the sign-in prompt asks first, and confirmation appends once before the clock-in", async () => {
    const f = await clockApp();
    f.api.getAttendanceInbox.mockResolvedValueOnce(inbox()).mockResolvedValue(empty());
    await signIn(f.el);
    await askAtClockIn(f);
    expect(clockPage(f.el)).toBeNull();
    expect(f.el.shadowRoot!.querySelector("till-shell")).toBeNull();
    expect(f.api.clockIn).not.toHaveBeenCalled();
    await questionButton(f.el, "[data-confirm]");
    await working(f.el);
    expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(1);
    expect(f.api.sendAttendanceCommand).toHaveBeenCalledWith(
      {
        commandId: expect.any(String),
        expectedRevision: "revision",
        action: "confirm",
        questionId: "question",
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(f.api.clockIn).toHaveBeenCalledTimes(1);
    expect(f.api.sendAttendanceCommand.mock.invocationCallOrder[0]).toBeLessThan(
      f.api.clockIn.mock.invocationCallOrder[0]!,
    );
    expect(clockPage(f.el)).toBeNull();
    expect(questions(f.el)).toBeNull();
  });

  it("I wasn't working on a till-use question at Clock in sends that answer once, then clocks in", async () => {
    const f = await clockApp();
    f.api.getAttendanceInbox
      .mockResolvedValueOnce({
        ...attendanceInbox([attendanceTillUsePrompt({ personId: "p1" })]),
        personId: "p1",
        timeZone: "Europe/Madrid",
      })
      .mockResolvedValue(empty());
    await signIn(f.el);
    await askAtClockIn(f);
    await questionButton(f.el, "[data-not-working]");
    await working(f.el);
    expect(f.api.sendAttendanceCommand.mock.calls).toEqual([
      [
        {
          commandId: expect.any(String),
          expectedRevision: "revision",
          action: "not-working",
          questionId: "till-use",
        },
        { signal: expect.any(AbortSignal) },
      ],
    ]);
    expect(f.api.clockIn).toHaveBeenCalledTimes(1);
  });

  describe.each([
    ["clocks in on a read begun after the last answer was saved", undefined, true],
    ["is refused when another device clocked the person in meanwhile", "elsewhere", false],
  ])(
    "with a clock read under way as the last question is answered",
    (name, elsewhere, clockedIn) => {
      it(name, async () => {
        const stream = liveReadFixture();
        const f = await clockApp({ api: { readLiveEvents: stream.read } });
        const before = clockState("out", "before", "p1", true);
        f.setState(before);
        let lastEntryId = "before";
        f.api.clockIn.mockImplementation(async (expected) => {
          if (expected !== lastEntryId) throw { code: "attendance.state_changed" };
          const now = clockState("working", "clocked-in");
          f.setState(now);
          return now;
        });
        const item = attendanceItem({ personId: "p1" });
        const prompt = attendancePrompt({
          kind: "proposal",
          questionId: null,
          itemId: item.id,
          personId: "p1",
          businessDay: null,
          day: null,
          history: item.history,
        });
        f.api.getAttendanceInbox
          .mockResolvedValueOnce({ ...empty(), prompts: [prompt], items: [item] })
          .mockResolvedValue(empty());
        await signIn(f.el);
        await askAtClockIn(f);
        await vi.waitFor(() =>
          expect(questions(f.el)?.shadowRoot!.querySelector("[data-accept]")).toBeTruthy(),
        );
        const underWay = deferred<TillClockState>();
        const sent = f.api.sendAttendanceCommand.getMockImplementation()!;
        f.api.sendAttendanceCommand.mockImplementationOnce(async (command, options) => {
          const reads = f.api.getClockState.mock.calls.length;
          f.api.getClockState.mockReturnValueOnce(underWay.promise);
          stream.event("ready");
          await vi.waitFor(() => expect(f.api.getClockState).toHaveBeenCalledTimes(reads + 1));
          lastEntryId = "accepted";
          f.setState(clockState("out", lastEntryId, "p1", true));
          return sent(command, options);
        });
        if (elsewhere) {
          const read = f.api.getClockState.getMockImplementation()!;
          f.api.getClockState.mockImplementation(async (options) => {
            const answer = await read(options);
            if (answer.lastEntryId === "accepted") lastEntryId = elsewhere;
            return answer;
          });
        }
        await questionButton(f.el, "[data-accept]");
        await vi.waitFor(() => expect(f.api.clockIn).toHaveBeenCalledTimes(1));
        if (clockedIn) await working(f.el);
        else
          await vi.waitFor(() =>
            expect(clockPage(f.el)?.shadowRoot!.textContent).toContain(
              codeMessage("attendance.state_changed"),
            ),
          );
        underWay.resolve(before);
        await f.el.updateComplete;
        expect(f.api.clockIn.mock.calls.map(([expected]) => expected)).toEqual(["accepted"]);
      });
    },
  );

  it("a proposal waiting for the worker is asked at Clock in with distinct times, then clocks in", async () => {
    const f = await clockApp();
    const item = attendanceItem({ personId: "p1" });
    const prompt = attendancePrompt({
      kind: "proposal",
      questionId: null,
      itemId: item.id,
      personId: "p1",
      businessDay: null,
      day: null,
      history: item.history,
    });
    f.api.getAttendanceInbox
      .mockResolvedValueOnce({ ...empty(), prompts: [prompt], items: [item] })
      .mockResolvedValue(empty());
    await signIn(f.el);
    await askAtClockIn(f);
    await vi.waitFor(() =>
      expect(questions(f.el)?.shadowRoot!.textContent).toMatch(
        /A manager proposed\s+18:00\s+instead of\s+17:00/,
      ),
    );
    expect(f.api.clockIn).not.toHaveBeenCalled();
    await questionButton(f.el, "[data-accept]");
    await working(f.el);
    expect(f.api.sendAttendanceCommand).toHaveBeenCalledWith(
      expect.objectContaining({ action: "accept", itemId: "proposal" }),
      { signal: expect.any(AbortSignal) },
    );
    expect(clockPage(f.el)).toBeNull();
    expect(f.api.clockIn).toHaveBeenCalledTimes(1);
  });

  it("an already-working operator with a proposal goes to work with it counted, unasked", async () => {
    const f = await clockApp({ state: clockState("working", "in") });
    const item = attendanceItem({ personId: "p1" });
    const prompt = attendancePrompt({
      kind: "proposal",
      questionId: null,
      itemId: item.id,
      personId: "p1",
      businessDay: null,
      day: null,
      history: item.history,
    });
    f.api.getAttendanceInbox.mockResolvedValue({ ...empty(), prompts: [prompt], items: [item] });
    await signIn(f.el);
    await working(f.el);
    const row = await myHoursRow(f.el);
    expect(row.getAttribute("aria-label")).toBe(`${t("hours.mine")} 1`);
    expect(questions(f.el)).toBeNull();
    expect(clockPage(f.el)).toBeNull();
    expect(f.api.sendAttendanceCommand).not.toHaveBeenCalled();
    expect(f.api.clockIn).not.toHaveBeenCalled();
  });

  it("empty questions go directly to work for an existing shift, without any hours step", async () => {
    const f = await clockApp({ state: clockState("working", "in") });
    await signIn(f.el);
    await working(f.el);
    expect(f.api.getAttendanceInbox).toHaveBeenCalledTimes(1);
    expect(questions(f.el)).toBeNull();
    expect(clockPage(f.el)).toBeNull();
    expect(f.api.sendAttendanceCommand).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "Answer later works while the inbox is held at Clock in and its late answer never reopens the gate (empty=%s)",
    async (emptyReply) => {
      const f = await clockApp();
      const held = deferred<AttendanceInbox>();
      f.api.getAttendanceInbox.mockReturnValueOnce(held.promise);
      await signIn(f.el);
      await vi.waitFor(() => expect(f.api.getAttendanceInbox).toHaveBeenCalledTimes(1));
      await pageButton(f.el, "[data-clock-in]");
      await vi.waitFor(() => expect(questions(f.el)).not.toBeNull());
      expect(f.api.getAttendanceInbox).toHaveBeenCalledTimes(1);
      expect(f.api.clockIn).not.toHaveBeenCalled();
      await questionButton(f.el, "[data-cancel]");
      await working(f.el);
      expect(f.api.clockIn).toHaveBeenCalledTimes(1);
      held.resolve(emptyReply ? empty() : inbox());
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      await f.el.updateComplete;
      expect(questions(f.el)).toBeNull();
      expect(clockPage(f.el)).toBeNull();
      expect(f.api.clockIn).toHaveBeenCalledTimes(1);
      expect(f.api.sendAttendanceCommand).not.toHaveBeenCalled();
      await shellAction(f.el, ".logout");
      await vi.waitFor(() =>
        expect(f.el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull(),
      );
      f.setState(clockState());
      f.api.getAttendanceInbox.mockResolvedValueOnce(inbox());
      await signIn(f.el);
      await askAtClockIn(f);
      await vi.waitFor(() =>
        expect(questions(f.el)?.shadowRoot!.querySelector("[data-confirm]")).not.toBeNull(),
      );
    },
  );

  it("menu Clock in asks new questions before recording the clock-in", async () => {
    const f = await clockApp();
    await signIn(f.el);
    await pageButton(f.el, "[data-cancel]");
    await working(f.el);
    f.api.getAttendanceInbox.mockResolvedValue(inbox());
    await shellAction(f.el, '[data-clock-action="in"]');
    await vi.waitFor(() => expect(questions(f.el)).not.toBeNull());
    expect(f.api.clockIn).not.toHaveBeenCalled();
    f.api.getAttendanceInbox.mockResolvedValue(empty());
    await questionButton(f.el, "[data-confirm]");
    await working(f.el);
    expect(f.api.clockIn).toHaveBeenCalledTimes(1);
    expect(f.state().state).toBe("working");
    expect(clockPage(f.el)).toBeNull();
  });

  it("a failed clock read at sign-in shows on the clock-in page, and Not now goes to work", async () => {
    const f = await clockApp();
    f.api.getClockState.mockRejectedValueOnce(new TypeError("clock offline"));
    await signIn(f.el);
    await vi.waitFor(() =>
      expect((clockPage(f.el) as (HTMLElement & { error: string }) | null)?.error).toBe(
        t("clock.read_error"),
      ),
    );
    expect(questions(f.el)).toBeNull();
    await pageButton(f.el, "[data-cancel]");
    await working(f.el);
    expect(questions(f.el)).toBeNull();
    expect(clockPage(f.el)).toBeNull();
    expect(f.api.getAttendanceInbox).not.toHaveBeenCalled();
    expect(f.api.clockIn).not.toHaveBeenCalled();
    expect(f.api.endBreak).not.toHaveBeenCalled();
  });

  it("End break is offered at sign-in after the questions read failed, and asks nothing", async () => {
    const f = await clockApp({ state: clockState("on_break", "break") });
    f.api.getAttendanceInbox.mockRejectedValueOnce(new TypeError("offline"));
    await signIn(f.el);
    await vi.waitFor(() => expect(f.api.getAttendanceInbox).toHaveBeenCalledTimes(1));
    await Promise.allSettled([f.api.getAttendanceInbox.mock.results[0]!.value]);
    await vi.waitFor(() =>
      expect(clockPage(f.el)?.shadowRoot?.querySelector("[data-end-break]")).toBeTruthy(),
    );
    expect(questions(f.el)).toBeNull();
    expect(f.api.sendAttendanceCommand).not.toHaveBeenCalled();
    expect(f.api.endBreak).not.toHaveBeenCalled();
    await pageButton(f.el, "[data-end-break]");
    await working(f.el);
    expect(f.api.endBreak).toHaveBeenCalledTimes(1);
    expect(questions(f.el)).toBeNull();
  });

  it("a refused read offers Retry, then Answer later makes the clock-in without a write", async () => {
    const f = await clockApp();
    f.api.getAttendanceInbox
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValueOnce(inbox());
    await signIn(f.el);
    await askAtClockIn(f);
    await vi.waitFor(() =>
      expect(questions(f.el)?.shadowRoot!.querySelector("[data-first-read-retry]")).not.toBeNull(),
    );
    expect(questions(f.el)?.shadowRoot!.querySelector("[data-retry]")).toBeNull();
    expect(questions(f.el)?.shadowRoot!.querySelector('[data-stage="unreachable"]')).not.toBeNull();
    await questionButton(f.el, "[data-first-read-retry]");
    await vi.waitFor(() =>
      expect(questions(f.el)?.shadowRoot!.querySelector("[data-confirm]")).not.toBeNull(),
    );
    expect(f.api.clockIn).not.toHaveBeenCalled();
    await questionButton(f.el, "[data-cancel]");
    await working(f.el);
    expect(f.api.sendAttendanceCommand).not.toHaveBeenCalled();
    expect(f.api.clockIn).toHaveBeenCalledTimes(1);
  });

  it("a keyboard Retry read that loads the questions hands focus to their heading", async () => {
    const f = await clockApp();
    f.api.getAttendanceInbox
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValueOnce(inbox());
    await signIn(f.el);
    await askAtClockIn(f);
    const retry = await vi.waitFor(() => {
      const button = questions(f.el)?.shadowRoot!.querySelector<HTMLElement>(
        "[data-first-read-retry]",
      );
      expect(button ?? null).not.toBeNull();
      return button!;
    });
    retry.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() =>
      expect(questions(f.el)?.shadowRoot!.querySelector("[data-confirm]")).not.toBeNull(),
    );
    const heading = questions(f.el)!.shadowRoot!.querySelector("h1")!;
    await vi.waitFor(() => expect(questions(f.el)!.shadowRoot!.activeElement).toBe(heading));
  });

  it("uncertain writes use Retry read to recover the receipt without a second POST", async () => {
    const f = await clockApp();
    f.api.getAttendanceInbox.mockResolvedValueOnce(inbox()).mockResolvedValue(empty());
    let commandId = "";
    f.api.sendAttendanceCommand.mockImplementationOnce(async (command) => {
      commandId = command.commandId;
      throw new TypeError("lost response");
    });
    f.api.getAttendanceCommand
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockImplementationOnce(async () => ({ commandId, entryIds: ["answer"], replayed: true }));
    await signIn(f.el);
    await askAtClockIn(f);
    await questionButton(f.el, "[data-confirm]");
    await vi.waitFor(() =>
      expect(questions(f.el)?.shadowRoot!.textContent).toContain(
        "Could not confirm whether your response was recorded.",
      ),
    );
    expect(
      questions(f.el)!.shadowRoot!.querySelector("[data-confirm]")!.hasAttribute("disabled"),
    ).toBe(true);
    expect(f.api.clockIn).not.toHaveBeenCalled();
    await questionButton(f.el, "[data-retry]");
    await working(f.el);
    expect(f.api.clockIn).toHaveBeenCalledTimes(1);
    expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(1);
    expect(f.api.getAttendanceCommand).toHaveBeenCalledWith(commandId, {
      signal: expect.any(AbortSignal),
    });
  });

  it("a late old operator answer cannot expose work or clear the next operator's gate", async () => {
    const f = await clockApp();
    const held = deferred<AttendanceCommandResult>();
    f.api.getAttendanceInbox.mockResolvedValueOnce(inbox());
    f.api.sendAttendanceCommand.mockReturnValueOnce(held.promise);
    await signIn(f.el);
    await askAtClockIn(f);
    await questionButton(f.el, "[data-confirm]");
    await vi.waitFor(() => expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(1));
    questions(f.el)!.dispatchEvent(new CustomEvent("logout", { bubbles: true, composed: true }));
    await vi.waitFor(() =>
      expect(f.el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull(),
    );
    f.api.getAttendanceInbox.mockResolvedValueOnce({
      ...inbox(),
      personId: "p2",
      prompts: inbox().prompts.map((p) => ({ ...p, personId: "p2" })),
    });
    await signIn(f.el, "p2");
    await askAtClockIn(f);
    await vi.waitFor(() => expect(questions(f.el)?.inbox?.personId).toBe("p2"));
    const commandId = f.api.sendAttendanceCommand.mock.calls[0]![0].commandId;
    held.resolve({ commandId, entryIds: ["old-answer"], replayed: false });
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await f.el.updateComplete;
    expect(questions(f.el)?.inbox?.personId).toBe("p2");
    expect(f.el.shadowRoot!.querySelector("till-shell")).toBeNull();
    expect(f.api.logout).toHaveBeenCalledTimes(1);
    expect(f.api.clockIn).not.toHaveBeenCalled();
  });

  it("a second Answer later while the clock-in is being made is ignored, and clocks in once", async () => {
    const f = await clockApp();
    f.api.getAttendanceInbox.mockResolvedValue(inbox());
    await signIn(f.el);
    await askAtClockIn(f);
    const reads = f.api.getClockState.mock.calls.length;
    const held = deferred<TillClockState>();
    f.api.getClockState.mockReturnValueOnce(held.promise);
    await questionButton(f.el, "[data-cancel]");
    await vi.waitFor(() => expect(f.api.getClockState).toHaveBeenCalledTimes(reads + 1));
    await questionButton(f.el, "[data-cancel]");
    held.resolve(f.state());
    await vi.waitFor(() => expect(f.api.clockIn).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(questions(f.el)).toBeNull());
    await working(f.el);
    expect(f.state().state).toBe("working");
    expect(clockPage(f.el)).toBeNull();
    expect(f.api.clockIn).toHaveBeenCalledTimes(1);
  });

  it("Answer later keeps Check your times still while it reads the clock and clocks in, then shows the floor", async () => {
    const f = await clockApp();
    f.api.getAttendanceInbox.mockResolvedValue(inbox());
    await signIn(f.el);
    await askAtClockIn(f);
    const reads = f.api.getClockState.mock.calls.length;
    const read = deferred<TillClockState>();
    f.api.getClockState.mockReturnValueOnce(read.promise);
    const made = deferred<void>();
    const clockIn = f.api.clockIn.getMockImplementation()!;
    f.api.clockIn.mockImplementationOnce(async (...args) => {
      await made.promise;
      return clockIn(...args);
    });
    const card = questions(f.el)!;
    await questionButton(f.el, "[data-cancel]");
    await vi.waitFor(() => expect(f.api.getClockState).toHaveBeenCalledTimes(reads + 1));
    await card.updateComplete;
    const still = () => {
      expect(questions(f.el)).toBe(card);
      expect(clockPage(f.el)).toBeNull();
      expect(card.shadowRoot!.querySelector('[role="status"]')).toBeNull();
      expect(
        card.shadowRoot!.querySelector("wt-button[data-cancel]")!.hasAttribute("loading"),
      ).toBe(true);
    };
    still();
    read.resolve(f.state());
    await vi.waitFor(() => expect(f.api.clockIn).toHaveBeenCalledTimes(1));
    await card.updateComplete;
    still();
    made.resolve();
    await working(f.el);
    expect(questions(f.el)).toBeNull();
    expect(clockPage(f.el)).toBeNull();
    expect(f.api.clockIn).toHaveBeenCalledTimes(1);
  });

  it("Answer later at Clock in on the floor clocks in once and reads the floor's tables", async () => {
    history.replaceState(null, "", "/app/tabs/floor");
    const f = await clockApp();
    f.api.getAttendanceInbox.mockResolvedValue(inbox());
    await signIn(f.el);
    await askAtClockIn(f);
    expect(f.api.getTablesState).not.toHaveBeenCalled();
    await questionButton(f.el, "[data-cancel]");
    await working(f.el);
    expect(
      (f.el.shadowRoot!.querySelector("till-shell") as unknown as { activeScreen: string })
        .activeScreen,
    ).toBe("floor");
    await vi.waitFor(() => expect(f.api.getTablesState).toHaveBeenCalled());
    expect(f.api.clockIn).toHaveBeenCalledTimes(1);
    expect(questions(f.el)).toBeNull();
    expect(clockPage(f.el)).toBeNull();
  });

  it.each(["page", "menu"] as const)(
    "a refused clock-in after Answer later is made by the next Clock in and Answer later (%s)",
    async (from) => {
      const f = await clockApp();
      f.api.getAttendanceInbox.mockResolvedValue(inbox());
      f.api.clockIn.mockRejectedValueOnce({ code: "server.internal", status: 500 });
      await signIn(f.el);
      const clockIn = async () => {
        if (from === "page") return askAtClockIn(f);
        await shellAction(f.el, '[data-clock-action="in"]');
        await vi.waitFor(() => expect(questions(f.el)).not.toBeNull());
      };
      if (from === "menu") {
        await pageButton(f.el, "[data-cancel]");
        await working(f.el);
      }
      await clockIn();
      await questionButton(f.el, "[data-cancel]");
      await vi.waitFor(() => expect(f.api.clockIn).toHaveBeenCalledTimes(1));
      await vi.waitFor(() => expect(questions(f.el)).toBeNull());
      await clockIn();
      await questionButton(f.el, "[data-cancel]");
      await vi.waitFor(() => expect(f.api.clockIn).toHaveBeenCalledTimes(2));
      await vi.waitFor(() => expect(questions(f.el)).toBeNull());
      await working(f.el);
      expect(clockPage(f.el)).toBeNull();
      expect(f.state().state).toBe("working");
    },
  );

  it("when Answer later cannot read the clock, the clock-in page says so and nothing is clocked", async () => {
    const f = await clockApp();
    f.api.getAttendanceInbox.mockResolvedValue(inbox());
    await signIn(f.el);
    await askAtClockIn(f);
    f.api.getClockState.mockRejectedValueOnce(new TypeError("clock offline"));
    await questionButton(f.el, "[data-cancel]");
    await vi.waitFor(() =>
      expect((clockPage(f.el) as (HTMLElement & { error: string }) | null)?.error).toBe(
        t("clock.read_error"),
      ),
    );
    expect(questions(f.el)).toBeNull();
    expect(f.el.shadowRoot!.querySelector("till-shell")).toBeNull();
    expect(f.api.clockIn).not.toHaveBeenCalled();
  });

  it("when Answer later from the menu cannot read the clock, More says so as for any Clock in", async () => {
    const f = await clockApp();
    f.api.getAttendanceInbox.mockResolvedValue(inbox());
    await signIn(f.el);
    await pageButton(f.el, "[data-cancel]");
    await working(f.el);
    await shellAction(f.el, '[data-clock-action="in"]');
    await vi.waitFor(() => expect(questions(f.el)).not.toBeNull());
    f.api.getClockState.mockRejectedValueOnce(new TypeError("clock offline"));
    await questionButton(f.el, "[data-cancel]");
    await vi.waitFor(() => expect(questions(f.el)).toBeNull());
    const shell = f.el.shadowRoot!.querySelector("till-shell")!;
    await vi.waitFor(() =>
      expect(
        shell
          .shadowRoot!.querySelector("wt-banner[variant='floating-dismissible'][role=alert]")
          ?.textContent?.trim(),
      ).toBe(t("clock.read_error")),
    );
    expect(f.api.clockIn).not.toHaveBeenCalled();
  });

  it("reads the open questions again each time More opens", async () => {
    const f = await clockApp();
    f.api.getAttendanceInbox.mockResolvedValue(inbox());
    await signIn(f.el);
    await pageButton(f.el, "[data-cancel]");
    await working(f.el);
    const shell = f.el.shadowRoot!.querySelector("till-shell")!;
    await openTillMore(shell);
    await vi.waitFor(() =>
      expect(
        shell.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-count-badge"]>(
          '[data-floor-layer-link="you"] wt-count-badge',
        )?.count,
      ).toBe(1),
    );
    await userEvent.keyboard("{Escape}");
    f.api.getAttendanceInbox.mockResolvedValue(empty());
    await openTillMore(shell);
    await vi.waitFor(() => expect(shell.shadowRoot!.querySelector("wt-count-badge")).toBeNull());
  });

  it.each([{ enabled: false }, { action: false }])(
    "no attendance calls without clock capability %j",
    async (options) => {
      const f = await clockApp(options);
      await signIn(f.el);
      await working(f.el);
      expect(f.api.getAttendanceInbox).not.toHaveBeenCalled();
      expect(questions(f.el)).toBeNull();
    },
  );
});

async function correction(el: TillApp) {
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("till-attendance-correction-dialog")).not.toBeNull(),
  );
  const dialog = el.shadowRoot!.querySelector("till-attendance-correction-dialog")!;
  await dialog.updateComplete;
  return dialog;
}
async function fillCorrection(el: TillApp, name: string, value: string) {
  const { page } = await import("vitest/browser");
  const dialog = await correction(el);
  const field = dialog.shadowRoot!.querySelector<
    HTMLElement & { updateComplete: Promise<unknown> }
  >(`[name="${name}"]`)!;
  await field.updateComplete;
  await userEvent.fill(
    page.elementLocator(
      field.shadowRoot!.querySelector<HTMLInputElement | HTMLTextAreaElement>("input,textarea")!,
    ),
    value,
  );
  await dialog.updateComplete;
}
async function saveCorrection(el: TillApp) {
  const dialog = await correction(el);
  await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-save]")!);
}
function dayOf(f: Awaited<ReturnType<typeof clockApp>>, entries: TimeEntryRecord[]) {
  f.api.getAttendanceDay.mockImplementation(async (date: string) => ({
    personId: "p1",
    date,
    revision: "day-revision",
    timeZone: "Europe/Madrid",
    record: {
      entries: entries.map((entry) => ({
        entry: { ...entry, personId: "p1" },
        author: { kind: "automatic" as const, personId: null },
        effective: true,
        confirmed: true,
        confirmedByWorker: false,
        selfApproved: false,
        corrected: false,
        disputed: false,
        closedPeriodIds: [],
      })),
      sessions: [],
      closures: [],
      closedPeriodImpacts: [],
    },
    items: [],
  }));
}
describe("till correction editors", () => {
  it("Fix my hours on Waitron's clock-out card opens the whole day and sends it with the question", async () => {
    const f = await clockApp();
    f.api.getAttendanceInbox.mockResolvedValueOnce(inbox()).mockResolvedValue(empty());
    dayOf(f, [
      attendanceEntry({
        entryId: "in",
        entryKind: "in",
        eventAt: "2026-10-13T18:00:00.000Z",
        extension: null,
      }),
      attendanceEntry(),
    ]);
    await signIn(f.el);
    await askAtClockIn(f);
    await questionButton(f.el, "[data-edit]");
    const editor = await correction(f.el);
    await vi.waitFor(() =>
      expect(
        [...editor.shadowRoot!.querySelectorAll("wt-input")].map((field) => field.value),
      ).toEqual(["20:00", "01:30"]),
    );
    expect(f.api.getAttendanceDay).toHaveBeenCalledWith("2026-10-13", expect.anything());
    await fillCorrection(f.el, "attendanceTime1", "02:10");
    await fillCorrection(f.el, "attendanceReason", "Closed late");
    await saveCorrection(f.el);
    await vi.waitFor(() => expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(1));
    expect(f.api.sendAttendanceCommand.mock.calls[0]![0]).toEqual({
      commandId: expect.any(String),
      expectedRevision: "revision",
      action: "request",
      questionId: "question",
      date: "2026-10-13",
      changes: [
        {
          target: { entryId: "automatic-out" },
          at: "2026-10-14T00:10:00.000Z",
          offsetMinutes: 120,
        },
      ],
      reason: "Closed late",
    });
  });

  it("Fix my hours on a till-use card reads the day, offers its choices and sends one change with the question", async () => {
    const f = await clockApp();
    const tillUse = attendanceTillUsePrompt({ personId: "p1" });
    f.api.getAttendanceInbox
      .mockResolvedValueOnce({ ...attendanceInbox([tillUse]), personId: "p1" })
      .mockResolvedValue(empty());
    dayOf(f, tillUse.history);
    await signIn(f.el);
    await askAtClockIn(f);
    await questionButton(f.el, "[data-prompt=till-use] [data-edit]");
    const editor = await correction(f.el);
    expect(f.api.getAttendanceDay).toHaveBeenCalledWith("2026-11-26", expect.anything());
    const choice = await vi.waitFor(() => {
      const rows = [...editor.shadowRoot!.querySelectorAll("wt-choice-tile")];
      expect(rows.map((row) => [row.label, row.hint])).toEqual([
        ["Change clock-in", "17:10"],
        ["Add a separate shift", ""],
      ]);
      return rows[0]!;
    });
    await choice.updateComplete;
    choice.shadowRoot!.querySelector("button")!.click();
    await fillCorrection(f.el, "attendanceTime0", "16:50");
    await fillCorrection(f.el, "attendanceReason", "Came in early to set up the bar.");
    const reads = f.api.getAttendanceInbox.mock.calls.length;
    await saveCorrection(f.el);
    await vi.waitFor(() => expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(1));
    expect(f.api.sendAttendanceCommand.mock.calls[0]![0]).toEqual({
      commandId: expect.any(String),
      expectedRevision: "revision",
      action: "request",
      questionId: "till-use",
      date: "2026-11-26",
      changes: [
        { target: { entryId: "clock-in" }, at: "2026-11-26T15:50:00.000Z", offsetMinutes: 60 },
      ],
      reason: "Came in early to set up the bar.",
    });
    await vi.waitFor(() =>
      expect(f.api.getAttendanceInbox.mock.calls.length).toBeGreaterThan(reads),
    );
  });

  it("Fix my hours on a rota-shift card reads the day, offers that shift's Rota pill and sends both times with the question", async () => {
    const f = await clockApp();
    const rota = attendanceRotaPrompt({ personId: "p1" });
    f.api.getAttendanceInbox
      .mockResolvedValueOnce({ ...attendanceInbox([rota]), personId: "p1" })
      .mockResolvedValue(empty());
    dayOf(f, []);
    await signIn(f.el);
    await askAtClockIn(f);
    await questionButton(f.el, "[data-prompt=rota] [data-edit]");
    const editor = await correction(f.el);
    expect(f.api.getAttendanceDay).toHaveBeenCalledWith("2026-11-26", expect.anything());
    const pill = await vi.waitFor(() => {
      const pills = [
        ...editor.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-choice-tile"]>(
          'wt-choice-tile[variant="pill"]',
        ),
      ];
      expect(pills.map((tile) => tile.label)).toEqual(["Rota 17:00–23:30"]);
      return pills[0]!;
    });
    await pill.updateComplete;
    pill.shadowRoot!.querySelector("button")!.click();
    await fillCorrection(f.el, "attendanceReason", "Forgot to clock in.");
    await saveCorrection(f.el);
    await vi.waitFor(() => expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(1));
    expect(f.api.sendAttendanceCommand.mock.calls[0]![0]).toEqual({
      commandId: expect.any(String),
      expectedRevision: "revision",
      action: "request",
      questionId: "rota",
      date: "2026-11-26",
      changes: [
        { target: { missingKind: "in" }, at: "2026-11-26T16:00:00.000Z", offsetMinutes: 60 },
        { target: { missingKind: "out" }, at: "2026-11-26T22:30:00.000Z", offsetMinutes: 60 },
      ],
      reason: "Forgot to clock in.",
    });
  });

  const nightRota = () =>
    attendanceRotaPrompt({
      personId: "p1",
      subject: {
        kind: "rota-shift",
        startsAt: "2026-11-26T23:30:00.000Z",
        startsOffsetMinutes: 60,
        endsAt: "2026-11-27T02:00:00.000Z",
        endsOffsetMinutes: 60,
      },
    });

  it("opens My hours on the night rota card’s date with the same shift range", async () => {
    const f = await clockApp({ state: clockState("working", "in") });
    f.api.getAttendanceInbox.mockResolvedValue({
      ...attendanceInbox([nightRota()]),
      personId: "p1",
    });
    await signIn(f.el);
    await working(f.el);
    await userEvent.click(await myHoursRow(f.el));
    const day = () => f.el.shadowRoot!.querySelector("till-attendance-day-dialog")?.shadowRoot;
    await vi.waitFor(() => expect(day()?.querySelector("wt-top-bar")?.heading).toBe("Fri 27 Nov"));
    await vi.waitFor(() =>
      expect(day()?.querySelector("[data-prompt=rota] .short-time")?.textContent).toBe(
        "00:30–03:00",
      ),
    );
  });

  it("Fix my hours on a rota-shift card starting after midnight opens the shift’s whole day and sends both times on the next date", async () => {
    const f = await clockApp();
    const night = nightRota();
    f.api.getAttendanceInbox
      .mockResolvedValueOnce({ ...attendanceInbox([night]), personId: "p1" })
      .mockResolvedValue(empty());
    dayOf(f, []);
    await signIn(f.el);
    await askAtClockIn(f);
    await vi.waitFor(() =>
      expect(questions(f.el)?.shadowRoot!.querySelector("[data-prompt=rota] h2")?.textContent).toBe(
        "Fri 27 Nov",
      ),
    );
    expect(
      questions(f.el)!.shadowRoot!.querySelector("[data-prompt=rota] .short-time")?.textContent,
    ).toBe("00:30–03:00");
    await questionButton(f.el, "[data-prompt=rota] [data-edit]");
    const editor = await correction(f.el);
    expect(f.api.getAttendanceDay).toHaveBeenCalledWith("2026-11-27", expect.anything());
    expect(
      [...editor.shadowRoot!.querySelectorAll("wt-input")].map((field) => field.value),
    ).toEqual(["", ""]);
    expect(editor.shadowRoot!.querySelector("wt-choice-tile")?.label).toBe("Rota 00:30–03:00");
    await fillCorrection(f.el, "attendanceTime0", "00:30");
    await fillCorrection(f.el, "attendanceTime1", "03:00");
    await fillCorrection(f.el, "attendanceReason", "Covered the night.");
    await saveCorrection(f.el);
    await vi.waitFor(() => expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(1));
    expect(f.api.sendAttendanceCommand.mock.calls[0]![0]).toEqual({
      commandId: expect.any(String),
      expectedRevision: "revision",
      action: "request",
      questionId: "rota",
      date: "2026-11-27",
      changes: [
        { target: { missingKind: "in" }, at: "2026-11-26T23:30:00.000Z", offsetMinutes: 60 },
        { target: { missingKind: "out" }, at: "2026-11-27T02:00:00.000Z", offsetMinutes: 60 },
      ],
      reason: "Covered the night.",
    });
  });

  it("Fix my hours opens the recorded time, submits a reasoned change, then closes before refresh", async () => {
    const f = await clockApp();
    f.api.getAttendanceInbox
      .mockResolvedValueOnce(inbox())
      .mockRejectedValueOnce(new TypeError("refresh offline"));
    dayOf(f, [
      attendanceEntry({
        entryId: "in",
        entryKind: "in",
        eventAt: "2026-10-13T18:00:00.000Z",
        extension: null,
      }),
      attendanceEntry(),
    ]);
    await signIn(f.el);
    await askAtClockIn(f);
    await questionButton(f.el, "[data-edit]");
    await fillCorrection(f.el, "attendanceTime1", "02:10");
    await fillCorrection(f.el, "attendanceReason", "Closed late");
    await saveCorrection(f.el);
    await vi.waitFor(() =>
      expect(f.el.shadowRoot!.querySelector("till-attendance-correction-dialog")).toBeNull(),
    );
    expect(f.api.sendAttendanceCommand).toHaveBeenCalledWith(
      {
        commandId: expect.any(String),
        expectedRevision: "revision",
        action: "request",
        questionId: "question",
        date: "2026-10-13",
        changes: [
          {
            target: { entryId: "automatic-out" },
            at: "2026-10-14T00:10:00.000Z",
            offsetMinutes: 120,
          },
        ],
        reason: "Closed late",
      },
      { signal: expect.any(AbortSignal) },
    );
    await vi.waitFor(() =>
      expect(questions(f.el)?.shadowRoot!.textContent).toContain("Can't reach the box."),
    );
    expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(1);
  });

  it("a missing clock-out after a clock-in past midnight, outside the day read, keeps the single-time window", async () => {
    const f = await clockApp();
    const missing = attendancePrompt({
      kind: "missing-times",
      personId: "p1",
      timeZone: "Europe/Madrid",
      automaticEntryId: null,
      history: [
        attendanceEntry({
          entryId: "late-in",
          entryKind: "in",
          eventAt: "2026-10-13T23:00:00.000Z",
          extension: null,
        }),
      ],
      missingKinds: ["out"],
    });
    f.api.getAttendanceInbox
      .mockResolvedValueOnce({ ...empty(), prompts: [missing] })
      .mockResolvedValue(empty());
    dayOf(f, []);
    await signIn(f.el);
    await askAtClockIn(f);
    await questionButton(f.el, "[data-edit]");
    const editor = await correction(f.el);
    await vi.waitFor(() =>
      expect(
        [...editor.shadowRoot!.querySelectorAll("wt-input")].map(({ type, value }) => [
          type,
          value,
        ]),
      ).toEqual([
        ["date", ""],
        ["time", ""],
      ]),
    );
    await fillCorrection(f.el, "attendanceDate0", "2026-10-14");
    await fillCorrection(f.el, "attendanceTime0", "03:00");
    await fillCorrection(f.el, "attendanceReason", "Forgot the clock");
    await saveCorrection(f.el);
    await vi.waitFor(() => expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(1));
    expect(f.api.sendAttendanceCommand.mock.calls[0]![0]).toEqual({
      commandId: expect.any(String),
      expectedRevision: "revision",
      action: "request",
      questionId: "question",
      changes: [
        { target: { missingKind: "out" }, at: "2026-10-14T01:00:00.000Z", offsetMinutes: 120 },
      ],
      reason: "Forgot the clock",
    });
  });

  it("a missing pair opens with blank dates and times, and sends both explicitly chosen entries", async () => {
    const f = await clockApp();
    const missing = attendancePrompt({
      kind: "missing-times",
      personId: "p1",
      timeZone: "Europe/Madrid",
      automaticEntryId: null,
      history: [],
      missingKinds: ["in", "out"],
    });
    f.api.getAttendanceInbox
      .mockResolvedValueOnce({ ...empty(), prompts: [missing] })
      .mockResolvedValue(empty());
    await signIn(f.el);
    await askAtClockIn(f);
    await questionButton(f.el, "[data-edit]");
    const editor = await correction(f.el);
    expect(
      [...editor.shadowRoot!.querySelectorAll("wt-input")].map((field) => field.value),
    ).toEqual(["", "", "", ""]);
    await fillCorrection(f.el, "attendanceDate0", "2026-10-13");
    await fillCorrection(f.el, "attendanceTime0", "22:00");
    await fillCorrection(f.el, "attendanceDate1", "2026-10-14");
    await fillCorrection(f.el, "attendanceTime1", "01:30");
    await fillCorrection(f.el, "attendanceReason", "Forgot the clock");
    await saveCorrection(f.el);
    await vi.waitFor(() => expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(1));
    expect(f.api.sendAttendanceCommand.mock.calls[0]![0]).toEqual({
      commandId: expect.any(String),
      expectedRevision: "revision",
      action: "request",
      questionId: "question",
      changes: [
        { target: { missingKind: "in" }, at: "2026-10-13T20:00:00.000Z", offsetMinutes: 120 },
        { target: { missingKind: "out" }, at: "2026-10-13T23:30:00.000Z", offsetMinutes: 120 },
      ],
      reason: "Forgot the clock",
    });
  });

  it("disagreement requires a reason and sends no invented time or manager identity", async () => {
    const f = await clockApp();
    const item = attendanceItem({ personId: "p1" });
    f.api.getAttendanceInbox
      .mockResolvedValueOnce({
        ...empty(),
        items: [item],
        prompts: [
          attendancePrompt({
            kind: "proposal",
            itemId: item.id,
            questionId: null,
            personId: "p1",
            // The inbox's own shape for a proposal: no business day, no day.
            businessDay: null,
            day: null,
            history: item.history,
          }),
        ],
      })
      .mockResolvedValue(empty());
    await signIn(f.el);
    await askAtClockIn(f);
    await questionButton(f.el, "[data-disagree]");
    const editor = await correction(f.el);
    expect(editor.shadowRoot!.querySelector("wt-input")).toBeNull();
    expect(editor.shadowRoot!.querySelector("[data-save]")!.hasAttribute("disabled")).toBe(true);
    await fillCorrection(f.el, "attendanceReason", "The original time is right");
    await saveCorrection(f.el);
    await working(f.el);
    expect(f.api.sendAttendanceCommand.mock.calls[0]![0]).toEqual({
      commandId: expect.any(String),
      expectedRevision: "revision",
      action: "disagree",
      itemId: "proposal",
      reason: "The original time is right",
    });
    expect(f.api.clockIn).toHaveBeenCalledTimes(1);
  });

  it("My hours' Fix my hours opens the whole day, offering a shift to fill on a day with no times", async () => {
    const f = await clockApp({ state: clockState("working", "in") });
    dayOf(f, []);
    const readDay = f.api.getAttendanceDay.getMockImplementation()!;
    f.api.getAttendanceDay.mockImplementation(async (...args) => ({
      ...(await readDay(...args)),
      tipChoices: [
        {
          start: Date.parse("2026-01-05T05:00Z"),
          end: Date.parse("2026-01-06T05:00Z"),
          departments: [
            { id: "bar", name: "Bar" },
            { id: "deli", name: "Deli" },
          ],
        },
      ],
    }));
    await signIn(f.el);
    await working(f.el);
    const day = await openHoursDay(f.el);
    await userEvent.click(day.shadowRoot!.querySelector<HTMLElement>("[data-fix-entry]")!);
    const editor = await correction(f.el);
    expect(editor.shadowRoot!.querySelector("wt-combobox")).toBeNull();
    expect(
      [...editor.shadowRoot!.querySelectorAll("wt-input")].map(({ type, label, value }) => [
        type,
        label,
        value,
      ]),
    ).toEqual([
      ["time", "Clocked in", ""],
      ["time", "Clocked out", ""],
    ]);
    await fillCorrection(f.el, "attendanceTime0", "09:00");
    await fillCorrection(f.el, "attendanceTime1", "13:00");
    await fillCorrection(f.el, "attendanceReason", "Forgot the clock");
    await userEvent.click(editor.shadowRoot!.querySelectorAll("wt-choice-tile")[2]!);
    await saveCorrection(f.el);
    await vi.waitFor(() => expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(1));
    expect(f.api.sendAttendanceCommand.mock.calls[0]![0]).toMatchObject({
      action: "request",
      tipDepartment: null,
      questionId: null,
      date: "2026-01-05",
      changes: [
        { target: { missingKind: "in" }, at: "2026-01-05T08:00:00.000Z", offsetMinutes: 60 },
        { target: { missingKind: "out" }, at: "2026-01-05T12:00:00.000Z", offsetMinutes: 60 },
      ],
      reason: "Forgot the clock",
    });
  });

  const wholeDayEntries = () => [
    attendanceEntry({
      entryId: "in",
      entryKind: "in",
      eventAt: "2026-10-13T18:00:00.000Z",
      extension: null,
    }),
    attendanceEntry(),
  ];

  it("Retry read after Fix my hours could not read the day reads it again and opens the whole day", async () => {
    const f = await clockApp();
    f.api.getAttendanceInbox.mockResolvedValue(inbox());
    dayOf(f, wholeDayEntries());
    f.api.getAttendanceDay.mockRejectedValueOnce(new TypeError("day offline"));
    await signIn(f.el);
    await askAtClockIn(f);
    await questionButton(f.el, "[data-edit]");
    await vi.waitFor(() => expect(f.api.getAttendanceDay).toHaveBeenCalledTimes(1));
    await questionButton(f.el, "[data-first-read-retry]");
    await vi.waitFor(() => expect(f.api.getAttendanceDay).toHaveBeenCalledTimes(2));
    const editor = await correction(f.el);
    await vi.waitFor(() =>
      expect(
        [...editor.shadowRoot!.querySelectorAll("wt-input")].map((field) => field.value),
      ).toEqual(["20:00", "01:30"]),
    );
    expect(f.api.getAttendanceDay).toHaveBeenLastCalledWith("2026-10-13", expect.anything());
    expect(f.api.sendAttendanceCommand).not.toHaveBeenCalled();
  });

  it.each([
    { action: "confirm", promptId: "question" },
    { action: "not-working", promptId: "till-use" },
    { action: "accept", promptId: "proposal-prompt" },
  ])(
    "Retry read that finds a lost $action saved does not open the question whose day failed to load",
    async ({ action, promptId }) => {
      const f = await clockApp();
      const item = attendanceItem({ personId: "p1" });
      const open: AttendanceInbox = {
        ...inbox(),
        prompts: [
          ...inbox().prompts,
          attendanceTillUsePrompt({ personId: "p1" }),
          attendancePrompt({
            id: "proposal-prompt",
            kind: "proposal",
            questionId: null,
            itemId: item.id,
            personId: "p1",
            businessDay: null,
            day: null,
            history: item.history,
          }),
        ],
        items: [item],
      };
      f.api.getAttendanceInbox.mockResolvedValueOnce(open).mockResolvedValue({
        ...open,
        prompts: open.prompts.filter((prompt) => prompt.id !== promptId),
      });
      dayOf(f, wholeDayEntries());
      f.api.getAttendanceDay.mockRejectedValueOnce(new TypeError("day offline"));
      f.api.sendAttendanceCommand.mockRejectedValueOnce(new TypeError("lost response"));
      f.api.getAttendanceCommand
        .mockRejectedValueOnce(new TypeError("offline"))
        .mockImplementationOnce(async (commandId) => ({
          commandId,
          entryIds: ["answer"],
          replayed: true,
        }));
      await signIn(f.el);
      await askAtClockIn(f);
      await questionButton(f.el, "[data-prompt=question] [data-edit]");
      await vi.waitFor(() =>
        expect(
          questions(f.el)!.shadowRoot!.querySelector("[data-first-read-retry]"),
        ).not.toBeNull(),
      );
      await questionButton(f.el, `[data-prompt=${promptId}] [data-${action}]`);
      await vi.waitFor(() =>
        expect(questions(f.el)!.shadowRoot!.textContent).toContain(
          "Could not confirm whether your response was recorded.",
        ),
      );
      await questionButton(f.el, "[data-retry]");
      await vi.waitFor(() =>
        expect(questions(f.el)!.shadowRoot!.querySelector(`[data-prompt=${promptId}]`)).toBeNull(),
      );
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      await f.el.updateComplete;
      expect({
        windowOpen: f.el.shadowRoot!.querySelector("till-attendance-correction-dialog") !== null,
        dayReads: f.api.getAttendanceDay.mock.calls.length,
      }).toEqual({ windowOpen: false, dayReads: 1 });
      expect(f.api.getAttendanceCommand).toHaveBeenCalledTimes(2);
      expect(f.api.sendAttendanceCommand.mock.calls.map(([command]) => command.action)).toEqual([
        action,
      ]);
    },
  );

  it.each([false, true])(
    "a day read answering after Answer later opens no window (after Retry read: %s)",
    async (afterRetry) => {
      const f = await clockApp();
      f.api.getAttendanceInbox.mockResolvedValue(inbox());
      dayOf(f, wholeDayEntries());
      const held = deferred<Awaited<ReturnType<typeof f.api.getAttendanceDay>>>();
      if (afterRetry) f.api.getAttendanceDay.mockRejectedValueOnce(new TypeError("day offline"));
      f.api.getAttendanceDay.mockReturnValueOnce(held.promise);
      await signIn(f.el);
      await askAtClockIn(f);
      await questionButton(f.el, "[data-edit]");
      if (afterRetry) await questionButton(f.el, "[data-first-read-retry]");
      await vi.waitFor(() =>
        expect(f.api.getAttendanceDay).toHaveBeenCalledTimes(afterRetry ? 2 : 1),
      );
      await questionButton(f.el, "[data-cancel]");
      await working(f.el);
      held.resolve(await f.api.getAttendanceDay.getMockImplementation()!("2026-10-13"));
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      await f.el.updateComplete;
      expect(f.el.shadowRoot!.querySelector("till-attendance-correction-dialog")).toBeNull();
      expect(f.api.clockIn).toHaveBeenCalledTimes(1);
    },
  );
});

it("a known absent receipt offers an explicit retry of the identical command, without auto-sending", async () => {
  const f = await clockApp();
  f.api.getAttendanceInbox.mockResolvedValue(inbox());
  f.api.sendAttendanceCommand.mockRejectedValueOnce(new TypeError("lost response"));
  f.api.getAttendanceCommand.mockResolvedValueOnce(null);
  await signIn(f.el);
  await askAtClockIn(f);
  await questionButton(f.el, "[data-confirm]");
  await vi.waitFor(() =>
    expect(
      questions(f.el)?.shadowRoot!.querySelector("[data-retry-command]") ?? null,
    ).not.toBeNull(),
  );
  expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(1);
  const sent = structuredClone(f.api.sendAttendanceCommand.mock.calls[0]![0]);
  f.api.getAttendanceInbox.mockResolvedValue(empty());
  expect(f.api.clockIn).not.toHaveBeenCalled();
  await questionButton(f.el, "[data-retry-command]");
  await working(f.el);
  expect(f.api.clockIn).toHaveBeenCalledTimes(1);
  expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(2);
  expect(f.api.sendAttendanceCommand.mock.calls[1]![0]).toEqual(sent);
});

it.each(["editor", "day"])("retries a lost retime from the %s", async (surface) => {
  const f = await clockApp({ state: clockState("working", "in") });
  f.api.getAttendanceInbox.mockResolvedValue(empty());
  f.api.getAttendanceDay.mockImplementation(async (date) => ({
    personId: "p1",
    date,
    revision: "day-revision",
    timeZone: "Europe/Madrid",
    record: {
      entries:
        date === "2026-01-05"
          ? [
              attendanceEntry({
                personId: "p1",
                entryId: "in",
                entryKind: "in",
                eventAt: "2026-01-05T00:00:00.000Z",
                offsetMinutes: 60,
                extension: null,
              }),
              attendanceEntry({
                personId: "p1",
                eventAt: "2026-01-05T00:30:00.000Z",
                offsetMinutes: 60,
              }),
            ].map((entry) => ({
              entry,
              author: { kind: "automatic" as const, personId: null },
              effective: true,
              confirmed: true,
              confirmedByWorker: false,
              selfApproved: false,
              corrected: false,
              disputed: false,
              closedPeriodIds: [],
            }))
          : [],
      sessions: [],
      closures: [],
      closedPeriodImpacts: [],
    },
    items: [],
  }));
  f.api.sendAttendanceCommand.mockRejectedValueOnce(new TypeError("lost reply"));
  f.api.getAttendanceCommand
    .mockRejectedValueOnce(new TypeError("receipt offline"))
    .mockResolvedValueOnce(null);
  await signIn(f.el);
  await working(f.el);
  const day = await openHoursDay(f.el);
  await vi.waitFor(() => expect(day.shadowRoot!.querySelector("[data-fix-entry]")).not.toBeNull());
  await userEvent.click(day.shadowRoot!.querySelector<HTMLElement>("[data-fix-entry]")!);
  await fillCorrection(f.el, "attendanceTime1", "02:10");
  await fillCorrection(f.el, "attendanceReason", "Finished the delivery");
  await saveCorrection(f.el);
  const editor = await correction(f.el);
  await vi.waitFor(() => expect(editor.recovery).toBe("uncertain"));
  expect(editor.blocked).toBe(true);
  const originalCommand = structuredClone(f.api.sendAttendanceCommand.mock.calls[0]![0]);
  expect(originalCommand).toEqual({
    commandId: expect.any(String),
    expectedRevision: "day-revision",
    action: "request",
    questionId: null,
    date: "2026-01-05",
    reason: "Finished the delivery",
    changes: [
      { target: { entryId: "automatic-out" }, at: "2026-01-05T01:10:00.000Z", offsetMinutes: 60 },
    ],
  });
  await userEvent.click(editor.shadowRoot!.querySelector<HTMLElement>("[data-retry-read]")!);
  await vi.waitFor(() => expect(editor.recovery).toBe("retry"));
  await vi.waitFor(() => expect(editor.busy).toBe(false));
  expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(1);
  if (surface === "day") {
    await userEvent.keyboard("{Escape}");
    const leave = await vi.waitFor(() => {
      const question = f.el.shadowRoot!.querySelector("wt-unsaved-changes");
      expect(question?.open).toBe(true);
      return question!;
    });
    await leave.updateComplete;
    await userEvent.click(leave.shadowRoot!.querySelector<HTMLElement>('[data-choice="discard"]')!);
    await vi.waitFor(() =>
      expect(f.el.shadowRoot!.querySelector("till-attendance-correction-dialog")).toBeNull(),
    );
    expect(day.view?.date).toBe("2026-01-05");
    expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(1);
  }
  const retrySurface = surface === "day" ? day : editor;
  await userEvent.click(
    retrySurface.shadowRoot!.querySelector<HTMLElement>("[data-retry-command]")!,
  );
  await vi.waitFor(() => expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(2));
  expect(f.api.sendAttendanceCommand.mock.calls[1]![0]).toEqual(originalCommand);
  await vi.waitFor(() =>
    expect(f.el.shadowRoot!.querySelector("till-attendance-correction-dialog")).toBeNull(),
  );
});

it("a keyboard Retry read that recovers the correction's receipt closes the window and hands focus back to the day it was opened from", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  f.api.getAttendanceInbox.mockResolvedValue(empty());
  dayOf(f, [
    attendanceEntry({
      entryId: "in",
      entryKind: "in",
      eventAt: "2026-01-05T00:00:00.000Z",
      offsetMinutes: 60,
      extension: null,
    }),
    attendanceEntry({ eventAt: "2026-01-05T00:30:00.000Z", offsetMinutes: 60 }),
  ]);
  let commandId = "";
  f.api.sendAttendanceCommand.mockImplementationOnce(async (command) => {
    commandId = command.commandId;
    throw new TypeError("lost reply");
  });
  f.api.getAttendanceCommand
    .mockRejectedValueOnce(new TypeError("receipt offline"))
    .mockImplementationOnce(async () => ({ commandId, entryIds: ["request"], replayed: true }));
  await signIn(f.el);
  await working(f.el);
  const day = await openHoursDay(f.el);
  await vi.waitFor(() => expect(day.shadowRoot!.querySelector("[data-fix-entry]")).not.toBeNull());
  await userEvent.click(day.shadowRoot!.querySelector<HTMLElement>("[data-fix-entry]")!);
  await fillCorrection(f.el, "attendanceTime1", "02:10");
  await fillCorrection(f.el, "attendanceReason", "Finished the delivery");
  await saveCorrection(f.el);
  const editor = await correction(f.el);
  const retryRead = await vi.waitFor(() => {
    const button = editor.shadowRoot!.querySelector<HTMLElement>("[data-retry-read]");
    expect(button?.hasAttribute("disabled")).toBe(false);
    return button!;
  });
  retryRead.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(f.el.shadowRoot!.querySelector("till-attendance-correction-dialog")).toBeNull(),
  );
  const back = day.shadowRoot!.querySelector("wt-top-bar")!;
  await vi.waitFor(() => expect(day.shadowRoot!.activeElement).toBe(back));
  expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(1);
});

it("a keyboard Save that succeeds closes the correction window and hands focus back to the day it was opened from", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  f.api.getAttendanceInbox.mockResolvedValue(empty());
  dayOf(f, [
    attendanceEntry({
      entryId: "in",
      entryKind: "in",
      eventAt: "2026-01-05T00:00:00.000Z",
      offsetMinutes: 60,
      extension: null,
    }),
    attendanceEntry({ eventAt: "2026-01-05T00:30:00.000Z", offsetMinutes: 60 }),
  ]);
  f.api.sendAttendanceCommand.mockImplementationOnce(async (command) => ({
    commandId: command.commandId,
    entryIds: ["request"],
    replayed: false,
  }));
  await signIn(f.el);
  await working(f.el);
  const day = await openHoursDay(f.el);
  await vi.waitFor(() => expect(day.shadowRoot!.querySelector("[data-fix-entry]")).not.toBeNull());
  await userEvent.click(day.shadowRoot!.querySelector<HTMLElement>("[data-fix-entry]")!);
  await fillCorrection(f.el, "attendanceTime1", "02:10");
  await fillCorrection(f.el, "attendanceReason", "Finished the delivery");
  const editor = await correction(f.el);
  const save = await vi.waitFor(() => {
    const button = editor.shadowRoot!.querySelector<HTMLElement>("[data-save]");
    expect(button?.hasAttribute("disabled")).toBe(false);
    return button!;
  });
  save.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(f.el.shadowRoot!.querySelector("till-attendance-correction-dialog")).toBeNull(),
  );
  const back = day.shadowRoot!.querySelector("wt-top-bar")!;
  await vi.waitFor(() => expect(day.shadowRoot!.activeElement).toBe(back));
  expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(1);
});

it("a submitted correction goes to the manager and the clock-in goes ahead", async () => {
  const f = await clockApp();
  const item = attendanceItem({
    id: "new-request",
    requestEntryIds: ["new-request"],
    direction: "worker_request",
    status: "waiting-manager",
    personId: "p1",
  });
  f.api.getAttendanceInbox
    .mockResolvedValueOnce(inbox())
    .mockResolvedValue({ ...empty(), items: [item] });
  dayOf(f, [
    attendanceEntry({
      entryId: "in",
      entryKind: "in",
      eventAt: "2026-10-13T18:00:00.000Z",
      extension: null,
    }),
    attendanceEntry(),
  ]);
  f.api.sendAttendanceCommand.mockImplementationOnce(async (command) => ({
    commandId: command.commandId,
    entryIds: ["new-request"],
    replayed: false,
  }));
  await signIn(f.el);
  await askAtClockIn(f);
  await questionButton(f.el, "[data-edit]");
  await fillCorrection(f.el, "attendanceTime1", "02:15");
  await fillCorrection(f.el, "attendanceReason", "Closed late");
  expect(f.api.clockIn).not.toHaveBeenCalled();
  await saveCorrection(f.el);
  await working(f.el);
  expect(f.api.clockIn).toHaveBeenCalledTimes(1);
  expect(f.el.shadowRoot!.querySelector("[data-attendance-pin]")).toBeNull();
  expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(1);
});

it("Answer later can return to work during uncertainty, and My hours can recover it without another POST", async () => {
  const f = await clockApp();
  f.api.getAttendanceInbox.mockResolvedValueOnce(inbox()).mockResolvedValue(empty());
  let commandId = "";
  f.api.sendAttendanceCommand.mockImplementationOnce(async (command) => {
    commandId = command.commandId;
    throw new TypeError("lost response");
  });
  f.api.getAttendanceCommand
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockImplementationOnce(async () => ({ commandId, entryIds: ["answer"], replayed: true }));
  await signIn(f.el);
  await askAtClockIn(f);
  await questionButton(f.el, "[data-confirm]");
  await vi.waitFor(() =>
    expect(questions(f.el)?.shadowRoot!.textContent).toContain(
      "Could not confirm whether your response was recorded.",
    ),
  );
  await questionButton(f.el, "[data-cancel]");
  await working(f.el);
  const shell = f.el.shadowRoot!.querySelector("till-shell")!;
  expect(
    shell.shadowRoot!.querySelector('[data-clock-action="in"]')!.hasAttribute("disabled"),
  ).toBe(true);
  const myHours = await myHoursRow(f.el);
  expect(myHours.hasAttribute("disabled")).toBe(false);
  expect(myHours.hasAttribute("aria-disabled")).toBe(false);
  await userEvent.click(myHours);
  await vi.waitFor(() =>
    expect(f.el.shadowRoot!.querySelector("till-hours-screen")?.blocked).toBe(false),
  );
  expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(1);
  expect(f.api.getAttendanceCommand).toHaveBeenCalledTimes(2);
  expect(f.api.clockIn).not.toHaveBeenCalled();
  expect(questions(f.el)).toBeNull();
});

it("My hours resends an absent response only when the worker presses Retry response", async () => {
  const f = await clockApp();
  f.api.getAttendanceInbox.mockResolvedValueOnce(inbox()).mockResolvedValue(empty());
  f.api.sendAttendanceCommand.mockRejectedValueOnce(new TypeError("lost response"));
  f.api.getAttendanceCommand
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce(null);
  await signIn(f.el);
  await askAtClockIn(f);
  await questionButton(f.el, "[data-confirm]");
  await vi.waitFor(() =>
    expect(questions(f.el)?.shadowRoot!.textContent).toContain(
      "Could not confirm whether your response was recorded.",
    ),
  );
  await questionButton(f.el, "[data-cancel]");
  await working(f.el);
  await userEvent.click(await myHoursRow(f.el));
  const hours = () => f.el.shadowRoot!.querySelector("till-hours-screen");
  const retry = await vi.waitFor(() => {
    const button =
      hours()?.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-retry-response]",
      );
    expect(button?.disabled).toBe(false);
    return button!;
  });
  expect(f.api.getAttendanceCommand).toHaveBeenCalledTimes(2);
  expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(1);
  const original = structuredClone(f.api.sendAttendanceCommand.mock.calls[0]![0]);

  await userEvent.click(retry);

  await vi.waitFor(() => expect(hours()?.blocked).toBe(false));
  expect(f.api.sendAttendanceCommand.mock.calls.map(([command]) => command)).toEqual([
    original,
    original,
  ]);
  expect(hours()?.shadowRoot!.querySelector("[data-retry-response]")).toBeNull();
  expect(f.api.clockIn).not.toHaveBeenCalled();
});

it("returns to sign-in when revisiting My hours finds the attendance session closed", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  f.api.getAttendanceInbox.mockResolvedValue(empty());
  await signIn(f.el);
  await working(f.el);
  const shell = f.el.shadowRoot!.querySelector("till-shell")!;
  await openTillMore(shell);
  await vi.waitFor(() => expect(f.api.getAttendanceInbox).toHaveBeenCalledTimes(2));
  await f.api.getAttendanceInbox.mock.results[1]!.value;
  f.api.getAttendanceInbox.mockRejectedValueOnce({ code: "session.not_open" });

  await userEvent.click(await myHoursRow(f.el));

  await vi.waitFor(() => expect(f.el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull());
  expect(f.el.shadowRoot!.querySelector("till-hours-screen")).toBeNull();
  expect(f.api.sendAttendanceCommand).not.toHaveBeenCalled();
});

it("returns to the roster when the initial clock read refuses a closed sign-in", async () => {
  const f = await clockApp();
  f.api.getClockState.mockRejectedValueOnce({ code: "session.not_open" });

  await signIn(f.el);

  await vi.waitFor(() => expect(f.api.logout).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(f.el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull());
  expect(clockPage(f.el)).toBeNull();
  expect(questions(f.el)).toBeNull();
  expect(f.api.clockIn).not.toHaveBeenCalled();
});

it("keeps Retry read usable when the initial clock read fails before attendance loads", async () => {
  const router = new ServerRouter({
    origin: "https://box.example.test",
    fetchImpl: async () => {
      throw new TypeError("Failed to fetch");
    },
  });
  const f = await clockApp({ props: { router } });
  f.api.getClockState.mockRejectedValueOnce(new TypeError("clock offline"));
  await signIn(f.el);
  const retry = () =>
    clockPage(f.el)?.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-first-read-retry]",
    );
  await vi.waitFor(() => expect(retry() ?? null).not.toBeNull());
  expect(retry()!.disabled).toBe(false);
  expect(questions(f.el)).toBeNull();
  expect(f.api.getAttendanceInbox).not.toHaveBeenCalled();

  await router.probeNow();
  f.api.getClockState.mockRejectedValueOnce({ code: "server.waiting_sales", status: 503 });
  await userEvent.click(retry()!);
  await vi.waitFor(() =>
    expect(clockPage(f.el)?.shadowRoot?.textContent).toContain(t("server.none_answering")),
  );
  expect(f.el.shadowRoot!.querySelector("wt-banner[data-server-notice]")).toBeNull();
  expect(questions(f.el)).toBeNull();

  f.api.getAttendanceInbox.mockResolvedValueOnce(inbox());
  await vi.waitFor(() => expect(retry()?.disabled).toBe(false));
  await userEvent.click(retry()!);
  await askAtClockIn(f);
  await vi.waitFor(() => expect(questions(f.el)?.inbox?.prompts.length).toBe(1));
  expect(f.api.getClockState).toHaveBeenCalledTimes(3);
  expect(f.api.sendAttendanceCommand).not.toHaveBeenCalled();
  expect(f.api.clockIn).not.toHaveBeenCalled();
});
