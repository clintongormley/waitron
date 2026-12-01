import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { attendanceEntry, attendanceItem } from "../../test/attendance-fixtures.js";
import type { AttendanceDayView } from "../api/client.js";
import type { AttendanceDayDialog } from "./attendance-day-dialog.js";
import "./attendance-day-dialog.js";
import { currentLocale, setLocale } from "../i18n/t.js";

afterEach(cleanupWidgets);
function view(): AttendanceDayView {
  return {
    personId: "worker",
    date: "2026-10-14",
    timeZone: "Europe/Madrid",
    revision: "revision",
    record: {
      sessions: [],
      closures: [],
      closedPeriodImpacts: [],
      entries: [
        {
          entry: attendanceEntry(),
          author: { kind: "automatic", personId: null },
          effective: true,
          confirmed: true,
          confirmedByWorker: false,
          selfApproved: false,
          corrected: false,
          disputed: false,
          closedPeriodIds: [],
        },
      ],
    },
    items: [],
  };
}
async function mount(props: Partial<AttendanceDayDialog> = {}) {
  const mounted = await mountWidget<AttendanceDayDialog>("till-attendance-day-dialog", {
    open: true,
    view: view(),
    date: "2026-10-14",
    ...props,
  });
  await mounted.el.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return mounted;
}
function watch(el: HTMLElement, type: string) {
  const seen: CustomEvent[] = [];
  el.addEventListener(type, (event) => seen.push(event as CustomEvent));
  return seen;
}
function button(el: AttendanceDayDialog, selector: string) {
  return el.shadowRoot!.querySelector<HTMLElement>(selector)!;
}

describe("chosen-day attendance detail", () => {
  it("uncertain day actions offer separate receipt reads and explicit response retries", async () => {
    const { el } = await mount({ blocked: true, canRetry: true, error: "The answer was lost." });
    const reads = watch(el, "retry-attendance");
    const retries = watch(el, "retry-attendance-command");
    const fixes = watch(el, "fix-entry");
    expect(button(el, "[data-fix-entry]").hasAttribute("disabled")).toBe(true);
    await userEvent.click(button(el, "[data-retry]"));
    await userEvent.click(button(el, "[data-retry-command]"));
    expect(reads.map((event) => [event.bubbles, event.composed])).toEqual([[true, true]]);
    expect(retries.map((event) => [event.bubbles, event.composed])).toEqual([[true, true]]);
    expect(fixes).toEqual([]);
    el.reading = true;
    await el.updateComplete;
    expect(button(el, "[data-retry]").hasAttribute("disabled")).toBe(true);
    expect(button(el, "[data-retry-command]").hasAttribute("disabled")).toBe(true);
    button(el, "[data-retry]").click();
    button(el, "[data-retry-command]").click();
    expect(reads).toHaveLength(1);
    expect(retries).toHaveLength(1);
    el.reading = false;
    el.busy = true;
    await el.updateComplete;
    button(el, "[data-retry]").click();
    expect(reads).toHaveLength(1);
    const retry = button(el, "[data-retry-command]");
    el.remove();
    retry.click();
    expect(retries).toHaveLength(1);
  });

  it("shows effective stored times and their automatic/worker confirmation separately", async () => {
    const { el } = await mount();
    const time = el.shadowRoot!.querySelector("[data-effective] time")!;
    expect(time.textContent).toBe("01:30");
    expect(time.getAttribute("title")).toBe("2026-10-14 01:30 +02:00");
    expect(time.getAttribute("datetime")).toBe("2026-10-13T23:30:00.000Z");
    expect(el.shadowRoot!.textContent).toContain("Added by Waitron");
    expect(el.shadowRoot!.textContent).not.toContain("Confirmed by the worker");
    const next = view();
    next.record.entries[0]!.confirmedByWorker = true;
    el.view = next;
    await el.updateComplete;
    expect(el.shadowRoot!.textContent).toContain("Confirmed by the worker");
  });

  it("shows the worker a pending request without any manager decision buttons", async () => {
    const { el } = await mount({
      view: {
        ...view(),
        items: [attendanceItem({ direction: "worker_request", status: "waiting-manager" })],
      },
    });
    expect(el.shadowRoot!.textContent).toContain("Waiting for a manager");
    expect(el.shadowRoot!.querySelector("[data-approve]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-decline]")).toBeNull();
  });

  it("terminal/disputed/proposed history stays visible without manager settlement buttons", async () => {
    const data = view();
    data.items = [
      attendanceItem({ status: "disputed" }),
      attendanceItem({ id: "other", status: "approved", selfApproved: true }),
      attendanceItem({ id: "waiting", status: "waiting-worker" }),
    ];
    const { el } = await mount({ view: data });
    expect(el.shadowRoot!.textContent).toContain("Disputed — both versions stay on record");
    expect(el.shadowRoot!.textContent).toContain("Self-approved by an admin");
    expect(el.shadowRoot!.textContent).toContain("Waiting for the worker");
    expect(el.shadowRoot!.querySelector("[data-approve]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-decline]")).toBeNull();
    expect(el.shadowRoot!.textContent).toContain("Finished the stock count");
  });

  it("a successful read can show no entries and still offer missing times", async () => {
    const data = view();
    data.record.entries = [];
    data.items = [];
    const { el } = await mount({ view: data });
    expect(el.shadowRoot!.textContent).toContain("No recorded times on this date.");
    expect(button(el, "[data-fix-entry]").hasAttribute("disabled")).toBe(false);
  });

  it("loading/unknown day prevents writes, while a request refusal alone does not", async () => {
    const { el } = await mount({ reading: true });
    expect(el.shadowRoot!.querySelector("[data-fix-entry]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-fix-entry]")).toBeNull();
    el.reading = false;
    el.error = "Could not send the request";
    await el.updateComplete;
    expect(button(el, "[data-fix-entry]").hasAttribute("disabled")).toBe(false);
    expect(el.shadowRoot!.querySelector("[role=status]")!.textContent).toBe(
      "Could not send the request",
    );
    el.busy = true;
    await el.updateComplete;
    expect(button(el, "[data-fix-entry]").hasAttribute("disabled")).toBe(true);
  });

  it("a close announced by a field inside the dialog leaves it open", async () => {
    const { el } = await mount();
    const closes = watch(el, "attendance-day-close");
    el.shadowRoot!.querySelector("wt-top-bar")!.dispatchEvent(
      new CustomEvent("wt-close", { bubbles: true, composed: true }),
    );
    await el.updateComplete;
    expect(closes).toEqual([]);
    expect(el.open).toBe(true);
  });
  it("Cancel closes without a save and a detached control cannot send a fix", async () => {
    const { el } = await mount();
    const closes = watch(el, "attendance-day-close");
    const fixes = watch(el, "fix-entry");
    const fix = button(el, "[data-fix-entry]");
    const closed = new Promise((resolve) =>
      el.addEventListener("attendance-day-close", resolve, { once: true }),
    );
    await userEvent.click(
      el.shadowRoot!.querySelector("wt-top-bar")!.shadowRoot!.querySelector("wt-button")!,
    );
    await closed;
    expect(closes).toHaveLength(1);
    expect(fixes).toEqual([]);
    el.remove();
    fix.click();
    expect(fixes).toEqual([]);
  });
});

it("shows the pending request with its proposed time and no Fix my hours action", async () => {
  const { el } = await mount({
    view: {
      ...view(),
      items: [attendanceItem({ direction: "worker_request", status: "waiting-manager" })],
    },
  });
  expect(el.shadowRoot!.querySelector("[data-waiting]")?.textContent ?? "").toContain(
    "Waiting for a manager",
  );
  expect(el.shadowRoot!.querySelector("[data-waiting]")?.textContent).toMatch(
    /You asked to change your clock-out to/,
  );
  expect(el.shadowRoot!.querySelector("[data-waiting] time")?.textContent ?? "").toContain("18:00");
  expect(el.shadowRoot!.querySelector("[data-fix-entry]")).toBeNull();
});
it("says when the request was sent on the 24-hour clock in the venue's time zone, in English", async () => {
  const previous = currentLocale();
  try {
    setLocale("en");
    const item = attendanceItem({ direction: "worker_request", status: "waiting-manager" });
    const { el } = await mount({
      view: {
        ...view(),
        items: [
          {
            ...item,
            history: item.history.map((entry) =>
              entry.entryId === "proposed-out"
                ? { ...entry, recordedAt: "2026-10-14T19:02:00.000Z" }
                : entry,
            ),
          },
        ],
      },
    });
    expect(el.shadowRoot!.querySelector("[data-waiting] small")?.textContent).toBe(
      "Sent to the managers at 21:02.",
    );
  } finally {
    setLocale(previous);
  }
});
