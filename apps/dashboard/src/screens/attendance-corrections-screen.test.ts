import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createRequest, LiveData } from "@waitron/dashboard-kit";
import type {
  AttendanceCommand,
  AttendanceDayView,
  AttendanceLookups,
  CorrectionItem,
} from "@waitron/dashboard-modules";
import type { LitElement } from "lit";
import { cleanupWidgets, mountWidget, streamsOver } from "../widgets/test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import "./attendance-corrections-screen.js";
import { hoursDate } from "../hours-format.js";

const item: CorrectionItem = {
  id: "request-1",
  requestEntryIds: ["request-1"],
  personId: "worker",
  direction: "worker_request",
  status: "waiting-manager",
  readyToApply: true,
  responseEntryIds: [],
  changes: [{ target: { entryId: "out-1" }, at: "2026-10-14T16:30:00.000Z", offsetMinutes: 120 }],
  reason: "Closed the shop late",
  requestedByPersonId: "worker",
  selfApproved: false,
  history: [
    {
      entryId: "request-1",
      personId: "worker",
      nodeId: "node",
      entryKind: "correction",
      eventAt: "2026-10-14T16:30:00.000Z",
      recordedAt: "2026-10-15T04:00:00.000Z",
      offsetMinutes: 120,
      sequenceNo: 3,
      recordedByPersonId: "worker",
      correctionReason: "Closed the shop late",
      correctsEntryId: "out-1",
      correctionStatus: "requested",
      extension: {
        authorKind: "worker",
        direction: "worker_request",
        missingEntryKind: null,
        respondsToEntryId: null,
        payPeriodClosureId: null,
      },
    },
  ],
};
const day: AttendanceDayView = {
  personId: "worker",
  date: "2026-10-14",
  timeZone: "Europe/Madrid",
  revision: "revision-1",
  items: [item],
  record: {
    sessions: [],
    closures: [],
    closedPeriodImpacts: [],
    entries: [
      {
        entry: {
          entryId: "out-1",
          personId: "worker",
          nodeId: "node",
          entryKind: "out",
          eventAt: "2026-10-14T16:00:00.000Z",
          recordedAt: "2026-10-14T16:00:00.000Z",
          offsetMinutes: 120,
          sequenceNo: 2,
          recordedByPersonId: null,
          extension: {
            authorKind: "automatic",
            direction: null,
            missingEntryKind: null,
            respondsToEntryId: null,
            payPeriodClosureId: null,
          },
        },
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
};
const lookups: AttendanceLookups = {
  viewer: { personId: "manager", canSelfApprove: false },
  people: [
    { personId: "worker", displayName: "Ana Worker" },
    { personId: "manager", displayName: "Morgan Manager" },
  ],
};
type Screen = LitElement & { request: ReturnType<typeof createRequest>; liveData?: LiveData };
let locale: string;
beforeEach(() => {
  locale = currentLocale();
  setLocale("en-GB");
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
async function mount(
  options: {
    own?: boolean;
    admin?: boolean;
    empty?: boolean;
    live?: boolean;
    lookupFailure?: boolean;
    workerName?: string;
  } = {},
) {
  const data = {
    lookups: structuredClone(lookups),
    day: structuredClone(day),
    items: options.empty ? [] : structuredClone([item]),
  };
  if (options.workerName) data.lookups.people[0]!.displayName = options.workerName;
  if (options.empty)
    data.day = { ...data.day, items: [], record: { ...data.day.record, entries: [] } };
  if (options.own) data.lookups.viewer.personId = "worker";
  if (options.admin) data.lookups.viewer.canSelfApprove = true;
  const commands: AttendanceCommand[] = [];
  const reads: { path: string; passive: string | null }[] = [];
  let lookupFailure = options.lookupFailure ?? false;
  let failRead = false;
  let failWrite: string | null = null;
  let receipt: unknown = null;
  let receiptFails = false;
  let heldPost: Promise<unknown> | null = null;
  let refusalField: string | undefined;
  let held: { path: string; promise: Promise<unknown> } | null = null;
  const request = createRequest({
    fetchImpl: async (path, init) => {
      if (init.method === "POST") {
        const command = JSON.parse(init.body as string) as AttendanceCommand;
        commands.push(command);
        if (heldPost) return Response.json(await heldPost);
        if (failWrite === "lost") throw new Error("response lost");
        if (failWrite === "invalid-json") return new Response("{broken", { status: 200 });
        if (failWrite === "after-commit-error")
          return Response.json({ error: { code: "server.internal" } }, { status: 500 });
        if (failWrite)
          return Response.json(
            {
              error: {
                code: failWrite,
                params: refusalField ? { field: refusalField } : undefined,
              },
            },
            { status: 409 },
          );
        data.items = data.items.map((row) =>
          row.id === ("itemId" in command ? command.itemId : "")
            ? {
                ...row,
                status:
                  command.action === "decline" ? ("declined" as const) : ("approved" as const),
              }
            : row,
        );
        data.day = { ...data.day, revision: "revision-2", items: data.items };
        return Response.json({
          commandId: command.commandId,
          entryIds: ["approved-1"],
          replayed: false,
        });
      }
      reads.push({ path, passive: new Headers(init.headers).get("x-waitron-live") });
      if (held && path.includes(held.path)) return Response.json(await held.promise);
      if (path.includes("/commands/")) {
        if (receiptFails) throw new Error("offline");
        return Response.json(receipt);
      }
      if (failRead && !path.endsWith("lookups")) throw new Error("offline");
      if (path.endsWith("lookups")) {
        if (lookupFailure) throw new Error("lookup offline");
        return Response.json(data.lookups);
      }
      if (path.endsWith("/queue"))
        return Response.json({
          finishedDays: [],
          items: data.items.filter((row) =>
            ["waiting-manager", "waiting-worker", "disputed"].includes(row.status),
          ),
        });
      if (path.includes("/day?")) {
        const args = new URL(path, location.origin).searchParams;
        return Response.json({
          ...data.day,
          personId: args.get("personId"),
          date: args.get("date"),
          ...(args.get("personId") === "manager"
            ? { items: [], record: { ...data.day.record, entries: [] } }
            : {}),
        });
      }
      throw new Error(`Unexpected ${path}`);
    },
  });
  const liveData = options.live ? new LiveData() : undefined;
  const mounted = await mountWidget<Screen>("dashboard-attendance-corrections-screen", {
    request,
    liveData,
  });
  expect(
    mounted.el.shadowRoot,
    "the correction screen must render the manager queue",
  ).not.toBeNull();
  const root = mounted.el.shadowRoot!;
  if (lookupFailure)
    await expect.poll(() => root.querySelector("[data-read-error]")).not.toBeNull();
  else
    await expect
      .poll(
        () =>
          (root.querySelector("[name=attendancePerson]") as HTMLElement & { options: unknown[] })
            .options.length,
      )
      .toBe(2);
  return {
    ...mounted,
    root,
    data,
    commands,
    reads,
    liveData,
    failReads: () => {
      failRead = true;
    },
    allowReads: () => {
      failRead = false;
      lookupFailure = false;
    },
    refuse: (code: string | null, field?: string) => {
      failWrite = code;
      refusalField = field;
    },
    receipt: (value: unknown, fails = false) => {
      receipt = value;
      receiptFails = fails;
    },
    holdPost: (promise: Promise<unknown>) => {
      heldPost = promise;
    },
    hold: (path: string, promise: Promise<unknown>) => {
      held = { path, promise };
    },
  };
}
async function click(root: ParentNode, selector: string) {
  const button = root.querySelector<HTMLElement>(selector);
  expect(button, selector).not.toBeNull();
  await userEvent.click(button!);
}
async function change(root: ParentNode, name: string, value: string) {
  const field = root.querySelector<HTMLElement>(`[name=${name}]`)!;
  field.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  await (field.getRootNode() as ShadowRoot & { host: LitElement }).host.updateComplete;
}
async function details(root: ParentNode) {
  await expect.poll(() => root.querySelector("[data-detail]")).not.toBeNull();
  await click(root, "[data-detail]");
  await expect
    .poll(() => root.querySelector("[data-day]")?.textContent)
    .toContain(hoursDate("2026-10-14"));
}

it.each(["current", "changed"] as const)(
  "approves only displayed eligible days when the list is %s",
  async (state) => {
    vi.setSystemTime(new Date("2026-10-16T01:30:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const own = { personId: "manager", date: "2026-10-15", digest: "B".repeat(64) };
    const other = { personId: "worker", date: "2026-10-16", digest: "C".repeat(64) };
    const times = [
      { kind: "in", at: "2026-10-16T09:00:00.000Z", offsetMinutes: 120, automatic: false },
      { kind: "out", at: "2026-10-16T17:00:00.000Z", offsetMinutes: 120, automatic: true },
    ];
    const changed = { ...other, digest: "D".repeat(64) };
    let finishedDays = [
      {
        ...own,
        times: times.map((time) => ({ ...time, at: time.at.replace("10-16T", "10-15T") })),
      },
      { ...other, times },
    ];
    const submitted: unknown[] = [];
    const request = createRequest({
      fetchImpl: async (path, init) => {
        if (path.endsWith("/approve-days")) {
          submitted.push(JSON.parse(init.body as string));
          if (state === "changed" && submitted.length === 1) {
            finishedDays[1] = {
              ...changed,
              times: [times[0]!, { ...times[1]!, at: "2026-10-16T18:00:00.000Z" }],
            };
            return Response.json({ error: { code: "attendance.state_changed" } }, { status: 409 });
          }
          finishedDays = finishedDays.filter((row) => row.personId === "manager");
          return new Response(null, { status: 204 });
        }
        if (path.endsWith("/lookups")) return Response.json(lookups);
        if (path.endsWith("/queue"))
          return Response.json({
            items: [
              item,
              {
                ...item,
                id: "disputed",
                direction: "manager_proposal",
                status: "disputed",
                requestedByPersonId: "manager",
                reason: "I left earlier",
              },
              {
                ...item,
                id: "worker-reply",
                status: "waiting-worker",
                reason: "Waiting for a reply",
              },
            ],
            finishedDays,
          });
        throw new Error(`Unexpected ${path}`);
      },
    });
    const { el } = await mountWidget<Screen>("dashboard-attendance-corrections-screen", {
      request,
    });
    const root = el.shadowRoot!;
    await expect.poll(() => root.textContent).toContain("Closed the shop late");
    expect(root.textContent).toContain("Asked to change");
    expect(root.textContent).toContain("Disputed");
    expect(root.textContent).toContain("I left earlier");
    expect(root.textContent).not.toContain("Waiting for a reply");
    const section = root.querySelector("[data-finished-days]")!;
    expect(section.textContent).toContain("Finished days");
    expect(section.textContent).toContain("Ana Worker");
    expect(section.textContent).toContain("Morgan Manager");
    expect(section.querySelector('time[datetime="2026-10-15"]')?.textContent).toBe("15 Oct 2026");
    expect(section.textContent).toContain("11:00");
    expect(section.textContent).toContain("Approve all 1");
    await click(section, "[data-approve-all]");
    expect(submitted).toEqual([{ days: [other] }]);
    if (state === "changed") {
      await expect
        .poll(() => root.querySelector("[data-action-error]")?.textContent)
        .toContain("Review the latest list before approving again.");
      await expect.poll(() => section.textContent).toContain("20:00");
      await expect
        .poll(
          () =>
            root.querySelector<HTMLElement & { disabled: boolean }>("[data-approve-all]")?.disabled,
        )
        .toBe(false);
      await click(section, "[data-approve-all]");
      expect(submitted).toEqual([{ days: [other] }, { days: [changed] }]);
    }
    await expect
      .poll(() => root.querySelector("[data-finished-days]")?.textContent)
      .not.toContain("Ana Worker");
    expect(section.textContent).toContain("Morgan Manager");
    expect(root.querySelector("[data-action-error]")).toBeNull();
  },
);

describe("dashboard attendance corrections", () => {
  it.each(["light", "dark"] as const)(
    "keeps day selectors and actions inside the phone content width in %s",
    async (theme) => {
      const previous = { width: window.innerWidth, height: window.innerHeight };
      await page.viewport(390, 950);
      try {
        const m = await mount({
          workerName: "Diego Molina de los Olivos y Fernández — Terrace service shift",
        });
        m.host.setAttribute("data-theme", theme);
        m.host.style.width = "310px";
        await details(m.root);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        expect(m.el.scrollWidth).toBeLessThanOrEqual(m.el.clientWidth);
        const boundary = m.el.getBoundingClientRect();
        for (const element of m.root.querySelectorAll<HTMLElement>(
          ".selectors, section, article, ul, wt-button, wt-combobox, wt-input",
        )) {
          const rect = element.getBoundingClientRect();
          if (rect.width === 0) continue;
          expect(rect.right, element.outerHTML).toBeLessThanOrEqual(boundary.right + 1);
          expect(rect.left, element.outerHTML).toBeGreaterThanOrEqual(boundary.left - 1);
        }
        await click(m.root, "[data-edit-day]");
        const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
        await editor.updateComplete;
        const save = editor.shadowRoot!.querySelector("[data-save]")!;
        const bounds = save.getBoundingClientRect();
        expect(bounds.right).toBeLessThanOrEqual(window.innerWidth);
        expect(bounds.width).toBeGreaterThan(0);
      } finally {
        await page.viewport(previous.width, previous.height);
      }
    },
  );
  it("shows approval groups with named workers and passively read history", async () => {
    const m = await mount();
    expect(m.root.textContent).toContain("Asked to change");
    expect(m.root.textContent).toContain("Finished days");
    expect(m.root.textContent).toContain("Disputed");
    expect(m.root.querySelector("article")!.textContent!.replace(/\s+/g, " ")).toContain(
      "Ana Worker · Wed 14 Oct",
    );
    await details(m.root);
    expect(
      [...m.root.querySelectorAll("[data-entry-kind]")].map((kind) => kind.textContent),
    ).toEqual(["Clock out", "Clock out"]);
    const text = m.root.querySelector("[data-day]")!.textContent!.replace(/\s+/g, " ");
    expect(text).toContain("Clock out · Original time: Wed 14 Oct, 18:00");
    expect(text).toContain("Clock out · Proposed time: Wed 14 Oct, 18:30");
    expect(text).toContain("Recorded: 15 Oct 06:00");
    expect(text).not.toMatch(/\+02:00|T\d\d:/);
    expect(m.root.textContent).toContain("Closed the shop late");
    expect(m.root.textContent).toContain("already counts");
    expect(m.reads.every((read) => read.passive === "1")).toBe(true);
  });
  it.each(["approve", "decline"])(
    "%s submits the exact bundle with its day revision and refreshes without a feed",
    async (action) => {
      const m = await mount();
      await details(m.root);
      await click(m.root, `[data-${action}]`);
      await expect.poll(() => m.commands.length).toBe(1);
      expect(m.commands[0]).toEqual({
        action,
        itemId: "request-1",
        expectedRevision: "revision-1",
        commandId: expect.any(String),
      });
      await expect
        .poll(() => m.root.textContent)
        .toContain(action === "approve" ? "Approved" : "Declined");
      expect(m.reads.filter((read) => read.path.endsWith("/queue")).length).toBeGreaterThan(1);
    },
  );
  it("an admin can self-approve, a non-admin cannot, and nobody can self-decline", async () => {
    const m = await mount({ own: true });
    await details(m.root);
    expect(m.root.querySelector("[data-approve]")).toBeNull();
    expect(m.root.querySelector("[data-decline]")).toBeNull();
    m.host.remove();
    const admin = await mount({ own: true, admin: true });
    await details(admin.root);
    expect(admin.root.querySelector("[data-decline]")).toBeNull();
    await click(admin.root, "[data-approve]");
    await expect.poll(() => admin.commands.length).toBe(1);
  });
  it("a direct Edit on a chosen empty day sends one whole-day proposal, and closes the saved editor before a failed refresh", async () => {
    const m = await mount({ empty: true });
    await change(m.root, "attendancePerson", "worker");
    await change(m.root, "attendanceDay", "2026-10-14");
    await click(m.root, "[data-open-day]");
    await expect.poll(() => m.root.querySelector("[data-day]")).not.toBeNull();
    await click(m.root, "[data-edit-day]");
    const dialog = m.root.querySelector<LitElement & { open: boolean }>(
      "workforce-attendance-correction-dialog",
    )!;
    await dialog.updateComplete;
    await page.getByRole("button", { name: "Add a shift" }).click();
    await page.getByRole("button", { name: "Add a break" }).click();
    for (const [name, value] of [
      ["attendanceTime0", "08:00"],
      ["attendanceTime1", "12:00"],
      ["attendanceTime2", "12:30"],
      ["attendanceTime3", "16:00"],
      ["attendanceReason", "Forgot the whole shift"],
    ])
      await change(dialog.shadowRoot!, name!, value!);
    m.failReads();
    await click(dialog.shadowRoot!, "[data-save]");
    await expect.poll(() => m.commands.length).toBe(1);
    await expect.poll(() => dialog.open).toBe(false);
    expect(m.commands[0]).toEqual({
      action: "propose",
      personId: "worker",
      date: "2026-10-14",
      expectedRevision: "revision-1",
      commandId: expect.any(String),
      changes: [
        { target: { missingKind: "in" }, at: "2026-10-14T06:00:00.000Z", offsetMinutes: 120 },
        {
          target: { missingKind: "break_start" },
          at: "2026-10-14T10:00:00.000Z",
          offsetMinutes: 120,
        },
        {
          target: { missingKind: "break_end" },
          at: "2026-10-14T10:30:00.000Z",
          offsetMinutes: 120,
        },
        { target: { missingKind: "out" }, at: "2026-10-14T14:00:00.000Z", offsetMinutes: 120 },
      ],
      reason: "Forgot the whole shift",
    });
    await expect
      .poll(() => m.root.querySelector("[data-read-error]")?.textContent)
      .toContain("connect");
  });
  it("a manager's own day sends them to My hours and offers no self-proposals", async () => {
    const m = await mount({ own: true });
    await details(m.root);
    expect(m.root.querySelector("[data-edit-day]")).toBeNull();
    const ownHours = m.root.querySelector("a[data-own-hours]");
    expect(ownHours?.textContent).toBe("To change your own hours, open My hours.");
    expect(ownHours?.getAttribute("href")).toBe("/my-hours");
  });
  it("a refusal survives a later successful passive read", async () => {
    const m = await mount({ live: true });
    await details(m.root);
    m.refuse("attendance.state_changed");
    await click(m.root, "[data-approve]");
    await expect.poll(() => m.root.querySelector("[data-action-error]")?.textContent).toBeTruthy();
    const message = m.root.querySelector("[data-action-error]")!.textContent;
    m.liveData!.invalidate([{ type: "time_entries" }]);
    await expect
      .poll(() => m.reads.filter((r) => r.path.endsWith("/queue")).length)
      .toBeGreaterThan(1);
    expect(m.root.querySelector("[data-action-error]")!.textContent).toBe(message);
  });
  it("a lost POST checks its command receipt before any retry and never sends automatically", async () => {
    const m = await mount();
    await details(m.root);
    m.refuse("lost");
    m.receipt(null, true);
    await click(m.root, "[data-approve]");
    await expect.poll(() => m.root.querySelector("[data-retry-read]")).not.toBeNull();
    expect(m.commands).toHaveLength(1);
    m.receipt({ commandId: m.commands[0]!.commandId, entryIds: ["approval"], replayed: true });
    await click(m.root, "[data-retry-read]");
    await expect.poll(() => m.root.querySelector("[data-retry-read]")).toBeNull();
    expect(m.commands).toHaveLength(1);
    expect(m.reads.some((r) => r.path.endsWith(`/commands/${m.commands[0]!.commandId}`))).toBe(
      true,
    );
  });
  it("late day reads for an abandoned selection cannot replace the selected day", async () => {
    const m = await mount();
    const late = deferred<AttendanceDayView>();
    m.hold("personId=worker", late.promise);
    await change(m.root, "attendancePerson", "worker");
    await change(m.root, "attendanceDay", "2026-10-14");
    await click(m.root, "[data-open-day]");
    await change(m.root, "attendancePerson", "manager");
    await click(m.root, "[data-open-day]");
    await expect
      .poll(() => m.root.querySelector("[data-day]")?.textContent)
      .toContain("Morgan Manager");
    late.resolve(day);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await m.el.updateComplete;
    expect(m.root.querySelector("[data-day]")!.textContent).toContain("Morgan Manager");
    expect(m.root.querySelector("[data-day]")!.textContent).not.toContain("Ana Worker");
  });
  it("an overtaken live request loses its settlement controls and shows its history", async () => {
    const m = await mount({ live: true });
    await details(m.root);
    m.data.items[0] = { ...m.data.items[0]!, status: "overtaken", readyToApply: false };
    m.data.day = { ...m.data.day, items: m.data.items, revision: "overtaken" };
    m.liveData!.invalidate([{ type: "time_entries" }]);
    await expect.poll(() => m.root.querySelector("[data-approve]")).toBeNull();
    expect(m.root.textContent).toContain("replaced this request");
  });
});

it.each([
  ["19:00", "17:00", "9 hours"],
  ["18:00", "16:00", "8 hours"],
])(
  "edits the whole day and explicitly answers the worker's requested time with %s",
  async (time, utc, total) => {
    const m = await mount();
    const out = m.data.day.record.entries[0]!;
    m.data.day.record.entries.unshift({
      ...out,
      author: { kind: "worker", personId: "worker" },
      entry: {
        ...out.entry,
        entryId: "in-1",
        entryKind: "in",
        eventAt: "2026-10-14T08:00:00.000Z",
        sequenceNo: 1,
      },
    });
    await details(m.root);
    await click(m.root, "[data-edit-day]");
    const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
    await editor.updateComplete;
    const form = editor.shadowRoot!;
    expect(form.querySelector("wt-top-bar")?.heading).toContain("Ana ·");
    expect(form.querySelector("wt-top-bar")?.backLabel).toBe("To approve");
    expect(form.querySelector("[name=attendanceTime0]")).toHaveProperty("value", "10:00");
    expect(form.querySelector("[name=attendanceTime1]")).toHaveProperty("value", "18:30");
    expect(form.textContent).toContain("Waitron: 18:00 · Ana asked for 18:30.");
    await change(form, "attendanceTime1", time!);
    expect(form.textContent).toContain(`Worked would be ${total}`);
    await change(form, "attendanceReason", "Confirmed with the shift lead");
    expect(form.querySelector("[data-save]")?.textContent).toBe("Save and send to Ana");
    await click(form, "[data-save]");
    await expect
      .poll(() => m.commands[0])
      .toMatchObject({
        action: "propose",
        date: "2026-10-14",
        replaces: "request-1",
        reason: "Confirmed with the shift lead",
        changes: [
          { target: { entryId: "out-1" }, at: `2026-10-14T${utc}:00.000Z`, offsetMinutes: 120 },
        ],
      });
  },
);

it("resending a disputed edit leaves the unchanged worker time out of the new proposal", async () => {
  const m = await mount({ live: true });
  const out = m.data.day.record.entries[0]!;
  m.data.day.record.entries.unshift({
    ...out,
    entry: { ...out.entry, entryId: "in-1", entryKind: "in", eventAt: "2026-10-14T08:00:00.000Z" },
  });
  const dispute: CorrectionItem = {
    ...item,
    direction: "manager_proposal",
    status: "disputed",
    requestedByPersonId: "manager",
    workerVersion: {
      changes: [
        {
          target: { entryId: "out-1" },
          at: out.entry.eventAt,
          offsetMinutes: out.entry.offsetMinutes,
        },
      ],
    },
  };
  m.data.items = [dispute];
  m.data.day.items = [dispute];
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect.poll(() => m.root.querySelector("[data-dispute-comparison]")).not.toBeNull();
  await details(m.root);
  await click(m.root, "[data-edit-day]");
  const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
  await editor.updateComplete;
  await change(editor.shadowRoot!, "attendanceTime0", "09:30");
  await change(editor.shadowRoot!, "attendanceReason", "Confirmed the start");
  await click(editor.shadowRoot!, "[data-save]");
  await expect.poll(() => m.commands.length).toBe(1);
  expect(m.commands[0]).toMatchObject({
    replaces: dispute.id,
    changes: [{ target: { entryId: "in-1" }, at: "2026-10-14T07:30:00.000Z", offsetMinutes: 120 }],
  });
});

it("a changed live day preserves an edited proposal, blocks its stale submission, and retains the new history", async () => {
  const m = await mount({ live: true });
  await details(m.root);
  await click(m.root, "[data-edit-day]");
  const dialog = m.root.querySelector<LitElement>("workforce-attendance-correction-dialog")!;
  await dialog.updateComplete;
  await change(dialog.shadowRoot!, "attendanceReason", "Count the actual finish");
  m.data.day = {
    ...m.data.day,
    revision: "external-change",
    items: [{ ...item, status: "disputed" }],
  };
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect.poll(() => m.root.querySelector("[data-day]")?.textContent).toContain("Disputed");
  await dialog.updateComplete;
  expect(
    (dialog.shadowRoot!.querySelector("[name=attendanceReason]") as HTMLElement & { value: string })
      .value,
  ).toBe("Count the actual finish");
  expect(
    (dialog.shadowRoot!.querySelector("[data-save]") as HTMLElement & { disabled: boolean })
      .disabled,
  ).toBe(true);
  expect(dialog.shadowRoot!.textContent).toContain("The attendance record changed.");
  expect(
    [...m.root.querySelectorAll("[role=status]")].map((status) => status.textContent).join(),
  ).toContain("The attendance record changed.");
  dialog.dispatchEvent(
    new CustomEvent("correction-save", {
      detail: { changes: item.changes, reason: "Count the actual finish" },
      bubbles: true,
      composed: true,
    }),
  );
  expect(m.commands).toEqual([]);
});
it("a known absent receipt offers an explicit retry of only the original command", async () => {
  const m = await mount();
  await details(m.root);
  m.refuse("lost");
  m.receipt(null);
  await click(m.root, "[data-approve]");
  await expect.poll(() => m.root.querySelector("[data-retry-command]")).not.toBeNull();
  expect(m.commands).toHaveLength(1);
  await expect
    .poll(
      () =>
        m.root.querySelector<HTMLElement & { disabled: boolean }>("[data-retry-command]")?.disabled,
    )
    .toBe(false);
  const original = structuredClone(m.commands[0]);
  expect(
    (m.root.querySelector("[data-decline]") as HTMLElement & { disabled: boolean }).disabled,
  ).toBe(true);
  expect(
    (m.root.querySelector("[name=attendancePerson]") as HTMLElement & { disabled: boolean })
      .disabled,
  ).toBe(true);
  await click(m.root, "[data-decline]");
  expect(m.commands).toHaveLength(1);
  m.refuse(null);
  await click(m.root, "[data-retry-command]");
  await expect.poll(() => m.commands.length).toBe(2);
  expect(m.commands[1]).toEqual(original);
  await expect.poll(() => m.root.querySelector("[data-retry-command]")).toBeNull();
});
it("a receipt naming another command remains uncertain and never unlocks another write", async () => {
  const m = await mount();
  await details(m.root);
  m.refuse("lost");
  m.receipt({ commandId: "somebody-else", entryIds: ["wrong"], replayed: true });
  await click(m.root, "[data-approve]");
  await expect.poll(() => m.root.querySelector("[data-retry-read]")).not.toBeNull();
  expect(m.root.querySelector("[data-retry-command]")).toBeNull();
  await click(m.root, "[data-decline]");
  expect(m.commands).toHaveLength(1);
});
it("a late successful write from a disconnected screen cannot close the next opening or replace its state", async () => {
  const m = await mount();
  await details(m.root);
  const late = deferred<unknown>();
  m.holdPost(late.promise);
  await click(m.root, "[data-approve]");
  await expect.poll(() => m.commands.length).toBe(1);
  m.el.remove();
  await m.el.updateComplete;
  m.host.append(m.el);
  await m.el.updateComplete;
  await details(m.root);
  await click(m.root, "[data-edit-day]");
  const dialog = m.root.querySelector<LitElement & { open: boolean }>(
    "workforce-attendance-correction-dialog",
  )!;
  await dialog.updateComplete;
  await change(dialog.shadowRoot!, "attendanceReason", "New opening");
  const count = m.reads.length;
  late.resolve({ commandId: m.commands[0]!.commandId, entryIds: ["done"], replayed: false });
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  await m.el.updateComplete;
  expect(dialog.open).toBe(true);
  expect(
    (dialog.shadowRoot!.querySelector("[name=attendanceReason]") as HTMLElement & { value: string })
      .value,
  ).toBe("New opening");
  expect(m.reads).toHaveLength(count);
});
it("a refused proposal naming reason marks the field and retains the draft for a retry", async () => {
  const m = await mount();
  await details(m.root);
  await click(m.root, "[data-edit-day]");
  const dialog = m.root.querySelector<LitElement>("workforce-attendance-correction-dialog")!;
  await dialog.updateComplete;
  await change(dialog.shadowRoot!, "attendanceReason", "The real end");
  await change(dialog.shadowRoot!, "attendanceTime0", "19:00");
  m.refuse("management.request_invalid", "reason");
  await click(dialog.shadowRoot!, "[data-save]");
  await expect
    .poll(
      () =>
        (
          dialog.shadowRoot!.querySelector("[name=attendanceReason]") as HTMLElement & {
            error: string;
          }
        ).error,
    )
    .toBe("Check the reason for the change.");
  expect(
    (dialog.shadowRoot!.querySelector("[data-save]") as HTMLElement & { disabled: boolean })
      .disabled,
  ).toBe(false);
  m.refuse(null);
  await click(dialog.shadowRoot!, "[data-save]");
  await expect.poll(() => (dialog as LitElement & { open: boolean }).open).toBe(false);
  expect(m.commands).toHaveLength(2);
});
it("a worker's dispute delivered by the live feed updates the mounted manager detail", async () => {
  const m = await mount({ live: true });
  m.data.items = [
    {
      ...item,
      direction: "manager_proposal",
      status: "waiting-worker",
      requestedByPersonId: "manager",
    },
  ];
  m.data.day = { ...m.data.day, items: m.data.items };
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect
    .poll(() => m.reads.filter((r) => r.path.endsWith("/queue")).length)
    .toBeGreaterThan(1);
  await change(m.root, "attendancePerson", "worker");
  await change(m.root, "attendanceDay", "2026-10-14");
  await click(m.root, "[data-open-day]");
  await expect
    .poll(() => m.root.querySelector("[data-day]")?.textContent)
    .toContain("Waiting for the worker");
  expect(m.root.querySelector("[data-approve]")).toBeNull();
  expect(m.root.querySelector("[data-decline]")).toBeNull();
  m.data.items = [
    {
      ...m.data.items[0]!,
      status: "disputed",
      responseEntryIds: ["worker-response"],
      workerVersion: {
        changes: [
          { target: { entryId: "out-1" }, at: "2026-10-14T16:00:00.000Z", offsetMinutes: 120 },
        ],
      },
      history: [
        ...item.history,
        {
          ...item.history[0]!,
          entryId: "worker-response",
          correctionStatus: "disputed",
          recordedAt: "2026-10-15T06:00:00Z",
          correctionReason: "I left at the original time",
          extension: { ...item.history[0]!.extension!, respondsToEntryId: "request-1" },
        },
      ],
    },
  ];
  m.data.day = { ...m.data.day, revision: "worker-response", items: m.data.items };
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect
    .poll(() => m.root.querySelector("[data-day]")?.textContent)
    .toContain("I left at the original time");
  expect(m.root.querySelector("[data-day]")!.textContent).toContain("Recorded response");
  expect(m.root.textContent).toContain("Disputed");
  await expect
    .poll(() => m.root.querySelector("[data-dispute-comparison]")?.textContent)
    .toContain("Manager proposed 18:30");
  const card = m.root.querySelector("[data-dispute-comparison]")!;
  expect(card.textContent).toContain("Worker’s time 18:00");
  expect(card.textContent).toContain("I left at the original time");
  await details(m.root);
  expect(m.root.querySelector("[data-approve]")?.textContent).toContain("Take the worker’s time");
  await click(m.root, "[data-approve]");
  await expect.poll(() => m.commands[0]).toMatchObject({ action: "approve", itemId: item.id });
});

it("a direct Edit adds one missing clock-out to an unfinished shift without inventing a clock-in", async () => {
  const m = await mount({ empty: true });
  const out = day.record.entries[0]!;
  m.data.day.record.entries = [
    {
      ...out,
      author: { kind: "worker", personId: "worker" },
      entry: {
        ...out.entry,
        entryId: "in-1",
        entryKind: "in",
        eventAt: "2026-10-14T08:00:00.000Z",
        recordedByPersonId: "worker",
        sequenceNo: 1,
      },
    },
  ];
  await change(m.root, "attendancePerson", "worker");
  await change(m.root, "attendanceDay", "2026-10-14");
  await click(m.root, "[data-open-day]");
  await expect.poll(() => m.root.querySelector("[data-entry-kind]")?.textContent).toBe("Clock in");
  await click(m.root, "[data-edit-day]");
  const form = m.root.querySelector<LitElement>("workforce-attendance-correction-dialog")!;
  await form.updateComplete;
  expect(form.shadowRoot!.querySelector("[name=attendanceTime0]")).toHaveProperty("value", "10:00");
  expect(form.shadowRoot!.querySelector("[name=attendanceTime1]")).toHaveProperty("value", "");
  await change(form.shadowRoot!, "attendanceTime1", "20:30");
  await change(form.shadowRoot!, "attendanceReason", "Missed the finish");
  await click(form.shadowRoot!, "[data-save]");
  await expect.poll(() => m.commands.length).toBe(1);
  expect(m.commands[0]).toEqual({
    action: "propose",
    personId: "worker",
    expectedRevision: "revision-1",
    commandId: expect.any(String),
    changes: [
      { target: { missingKind: "out" }, at: "2026-10-14T18:30:00.000Z", offsetMinutes: 120 },
    ],
    reason: "Missed the finish",
    date: "2026-10-14",
  });
});

it.each(["keyboard and Escape", "pointer and Back"] as const)(
  "returns focus to Details' Edit after the editor closes, opened by %s",
  async (how) => {
    const m = await mount();
    await details(m.root);
    const edit = m.root.querySelector<HTMLElement>("[data-edit-day]")!;
    const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
    if (how === "keyboard and Escape") {
      edit.focus();
      await userEvent.keyboard("{Enter}");
    } else await userEvent.click(edit);
    await expect.poll(() => editor.open).toBe(true);
    await editor.updateComplete;
    const bar = editor.shadowRoot!.querySelector("wt-top-bar")!;
    expect(bar.backLabel).toBe("To approve");
    if (how === "keyboard and Escape") await userEvent.keyboard("{Escape}");
    else await userEvent.click(bar.shadowRoot!.querySelector<HTMLElement>("wt-button")!);
    await expect.poll(() => editor.open).toBe(false);
    await expect.poll(() => m.root.activeElement).toBe(edit);
    expect(edit.shadowRoot!.activeElement?.localName).toBe("button");
  },
);

it("names To approve on the editor's back control in Spanish", async () => {
  setLocale("es-ES");
  const m = await mount();
  await details(m.root);
  await click(m.root, "[data-edit-day]");
  const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
  await editor.updateComplete;
  expect(editor.shadowRoot!.querySelector("wt-top-bar")!.backLabel).toBe("Por aprobar");
  expect(editor.backLabel).toBe(m.root.querySelector("h1")!.textContent);
});

it("a POST that never answers reaches receipt recovery at the deadline and late success cannot create a new command", async () => {
  const m = await mount();
  await details(m.root);
  const late = deferred<unknown>();
  m.holdPost(late.promise);
  vi.useFakeTimers();
  try {
    m.root.querySelector<HTMLElement>("[data-approve]")!.click();
    await vi.advanceTimersByTimeAsync(25_000);
  } finally {
    vi.useRealTimers();
  }
  await expect.poll(() => m.root.querySelector("[data-retry-command]")).not.toBeNull();
  expect(m.commands).toHaveLength(1);
  expect(m.reads.some((read) => read.path.endsWith(`/commands/${m.commands[0]!.commandId}`))).toBe(
    true,
  );
  late.resolve({ commandId: m.commands[0]!.commandId, entryIds: ["late"], replayed: false });
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  await m.el.updateComplete;
  expect(m.commands).toHaveLength(1);
  expect(m.root.querySelector("[data-retry-command]")).not.toBeNull();
});

it("a failed lookup can be retried and does not keep announcing a load while showing its refusal", async () => {
  const m = await mount({ lookupFailure: true });
  expect(m.root.textContent).not.toContain("Reading attendance");
  m.allowReads();
  await click(m.root, "[data-retry-read]");
  await expect.poll(() => m.root.textContent).toContain("Ana Worker");
  expect(m.root.querySelector("[data-read-error]")).toBeNull();
});

it.each([
  [
    "attendance.state_changed",
    "The attendance record changed. Read its latest history before responding.",
  ],
  [
    "correction.not_pending",
    "This request has changed. Read its latest history before responding.",
  ],
  ["correction.not_permitted", "You cannot authorise this change. Ask another eligible manager."],
  [
    "correction.invalid",
    "These times cannot be applied to the current attendance record. Check the day and times.",
  ],
])("explains the refused %s action without losing the selected history", async (code, message) => {
  const m = await mount();
  await details(m.root);
  m.refuse(code);
  await click(m.root, "[data-approve]");
  await expect.poll(() => m.root.querySelector("[data-action-error]")?.textContent).toBe(message);
  expect(m.root.querySelector("[data-day]")!.textContent).toContain("Closed the shop late");
});

it("a pending day's late answer stays hidden when the selection changes without opening another day", async () => {
  const m = await mount();
  const late = deferred<AttendanceDayView>();
  m.hold("personId=worker", late.promise);
  await change(m.root, "attendanceDay", "2026-10-14");
  await click(m.root, "[data-open-day]");
  await change(m.root, "attendanceDay", "2026-10-15");
  late.resolve(day);
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  await m.el.updateComplete;
  expect(m.root.querySelector("[data-day]")).toBeNull();
});
it("reads the queue as soon as lookups arrive", async () => {
  const m = await mount();
  await expect.poll(() => m.reads.some((read) => read.path.endsWith("/queue"))).toBe(true);
});
it("a passive read's recovery clears its own failure and leaves a completed selected day", async () => {
  const m = await mount({ live: true });
  await details(m.root);
  m.failReads();
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect.poll(() => m.root.querySelector("[data-read-error]")).not.toBeNull();
  m.allowReads();
  await click(m.root, "[data-retry-read]");
  await expect.poll(() => m.root.querySelector("[data-read-error]")).toBeNull();
  expect(m.root.querySelector("[data-day]")).not.toBeNull();
});
it("a day for the wrong person is refused without exposing its history", async () => {
  const m = await mount();
  m.hold("/day?", Promise.resolve({ ...day, personId: "foreign" }));
  await change(m.root, "attendanceDay", "2026-10-14");
  await click(m.root, "[data-open-day]");
  await expect.poll(() => m.root.querySelector("[data-read-error]")).not.toBeNull();
  expect(m.root.querySelector("[data-day]")).toBeNull();
});
it("a busy write rejects double clicks and departed controls cannot start another action", async () => {
  const m = await mount();
  await details(m.root);
  const late = deferred<unknown>();
  m.holdPost(late.promise);
  const approve = m.root.querySelector<HTMLElement>("[data-approve]")!;
  const decline = m.root.querySelector<HTMLElement>("[data-decline]")!;
  const detail = m.root.querySelector<HTMLElement>("[data-detail]")!;
  const edit = m.root.querySelector<HTMLElement>("[data-edit-day]")!;
  approve.click();
  approve.click();
  decline.click();
  detail.click();
  edit.click();
  await change(m.root, "attendancePerson", "manager");
  expect(m.commands).toHaveLength(1);
  expect(m.root.querySelector("[data-day]")!.textContent).toContain("Ana Worker");
  m.el.remove();
  approve.click();
  decline.click();
  detail.click();
  edit.click();
  expect(m.commands).toHaveLength(1);
  late.resolve({ commandId: m.commands[0]!.commandId, entryIds: ["one"], replayed: false });
});
it("shows a negative offset's recorded wall time, automatic authors, worker acknowledgment and stored self-approval", async () => {
  const m = await mount();
  const automatic = {
    ...day.record.entries[0]!,
    entry: {
      ...day.record.entries[0]!.entry,
      recordedByPersonId: null,
      offsetMinutes: -240,
      extension: {
        authorKind: "automatic" as const,
        direction: null,
        missingEntryKind: null,
        respondsToEntryId: null,
        payPeriodClosureId: null,
      },
    },
    confirmedByWorker: true,
    selfApproved: true,
  };
  m.data.day = {
    ...m.data.day,
    record: {
      ...m.data.day.record,
      entries: [
        automatic,
        {
          ...automatic,
          effective: false,
          author: { kind: "manager", personId: "retired-manager" },
          entry: {
            ...item.history[0]!,
            recordedByPersonId: "retired-manager",
            extension: {
              ...item.history[0]!.extension!,
              missingEntryKind: "out",
              selfApproved: true,
            },
          },
        },
      ],
    },
  };
  await details(m.root);
  const text = m.root.querySelector("[data-day]")!.textContent!;
  expect(text).toContain("Wed 14 Oct, 12:00");
  expect(text).toContain("Automatic");
  expect(text).toContain("Confirmed by the worker");
  expect(text).toContain("Self-approved by an admin");
  expect(text).toContain("retired-manager");
});

it("a replaced automatic finish remains visible as history but is not described as still counting", async () => {
  const m = await mount();
  m.data.day = {
    ...m.data.day,
    record: { ...m.data.day.record, entries: [{ ...day.record.entries[0]!, effective: false }] },
  };
  await details(m.root);
  expect(m.root.querySelector("[data-day]")!.textContent).toContain("Wed 14 Oct, 18:00");
  expect(m.root.querySelector("[data-day]")!.textContent).not.toContain("already counts");
});
it("the proposal's own recovery controls check a lost command before explicitly resending the same body", async () => {
  const m = await mount();
  await details(m.root);
  await click(m.root, "[data-edit-day]");
  const form = m.root.querySelector<LitElement & { open: boolean }>(
    "workforce-attendance-correction-dialog",
  )!;
  await form.updateComplete;
  await change(form.shadowRoot!, "attendanceReason", "Late close");
  await change(form.shadowRoot!, "attendanceTime0", "19:00");
  m.refuse("lost");
  m.receipt(null, true);
  await click(form.shadowRoot!, "[data-save]");
  await expect.poll(() => form.shadowRoot!.querySelector("[data-retry-read]")).not.toBeNull();
  await expect
    .poll(
      () =>
        (form.shadowRoot!.querySelector("[data-retry-read]") as HTMLElement & { disabled: boolean })
          .disabled,
    )
    .toBe(false);
  m.receipt(null);
  await click(form.shadowRoot!, "[data-retry-read]");
  await expect.poll(() => form.shadowRoot!.querySelector("[data-retry-command]")).not.toBeNull();
  const original = structuredClone(m.commands[0]);
  m.refuse(null);
  await click(form.shadowRoot!, "[data-retry-command]");
  await expect.poll(() => form.open).toBe(false);
  expect(m.commands).toEqual([original, original]);
});

it("a failed queue reread can be retried before choosing a date, and passive lookup refresh keeps the current day", async () => {
  const m = await mount({ live: true });
  m.failReads();
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect.poll(() => m.root.querySelector("[data-read-error]")).not.toBeNull();
  m.allowReads();
  await click(m.root, "[data-retry-read]");
  await expect.poll(() => m.root.querySelector("[data-read-error]")).toBeNull();
  expect(m.commands).toEqual([]);
  await details(m.root);
  const view = m.root.querySelector("[data-day]")!.textContent;
  const count = m.reads.filter((read) => read.path.endsWith("lookups")).length;
  m.liveData!.invalidate([{ type: "persons" }]);
  await expect
    .poll(() => m.reads.filter((read) => read.path.endsWith("lookups")).length)
    .toBeGreaterThan(count);
  expect(m.root.querySelector("[data-day]")!.textContent).toBe(view);
});

it("a receipt read from a departed opening cannot close the new proposal", async () => {
  const m = await mount();
  await details(m.root);
  const late = deferred<unknown>();
  m.refuse("lost");
  m.hold("/commands/", late.promise);
  m.root.querySelector<HTMLElement>("[data-approve]")!.click();
  await expect.poll(() => m.reads.some((read) => read.path.includes("/commands/"))).toBe(true);
  m.el.remove();
  await m.el.updateComplete;
  m.host.append(m.el);
  await m.el.updateComplete;
  await details(m.root);
  await click(m.root, "[data-edit-day]");
  const form = m.root.querySelector<LitElement & { open: boolean }>(
    "workforce-attendance-correction-dialog",
  )!;
  await form.updateComplete;
  await change(form.shadowRoot!, "attendanceReason", "New proposal");
  late.resolve({ commandId: m.commands[0]!.commandId, entryIds: ["saved"], replayed: true });
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  await m.el.updateComplete;
  expect(form.open).toBe(true);
  expect(
    (form.shadowRoot!.querySelector("wt-textarea") as HTMLElement & { value: string }).value,
  ).toBe("New proposal");
});

it("a request that no longer fits the record explains the refusal, blocks an old Approve control and still allows decline", async () => {
  const m = await mount({ live: true });
  await details(m.root);
  const oldApprove = m.root.querySelector<HTMLElement>("[data-approve]")!;
  m.data.day = {
    ...m.data.day,
    revision: "incompatible",
    items: [{ ...item, readyToApply: false }],
  };
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect.poll(() => m.root.querySelector("[data-approve]")).toBeNull();
  expect(m.root.querySelector("[data-day]")!.textContent).toContain(
    "These times cannot be applied",
  );
  oldApprove.click();
  expect(m.commands).toEqual([]);
  await click(m.root, "[data-decline]");
  await expect.poll(() => m.commands.length).toBe(1);
  expect(m.commands[0]!.action).toBe("decline");
});

it.each(["invalid-json", "after-commit-error"])(
  "an unreadable or failed successful write (%s) checks the receipt before allowing another command",
  async (failure) => {
    const m = await mount();
    await details(m.root);
    const receipt = deferred<unknown>();
    m.hold("/commands/", receipt.promise);
    m.refuse(failure);
    await click(m.root, "[data-approve]");
    await expect.poll(() => m.reads.some((read) => read.path.includes("/commands/"))).toBe(true);
    expect(m.commands).toHaveLength(1);
    receipt.resolve({
      commandId: m.commands[0]!.commandId,
      entryIds: ["recorded"],
      replayed: true,
    });
    await expect
      .poll(
        () =>
          (m.root.querySelector("[data-edit-day]") as HTMLElement & { disabled: boolean }).disabled,
      )
      .toBe(false);
    expect(m.root.querySelector("[data-action-error]")).toBeNull();
    expect(m.commands).toHaveLength(1);
  },
);

it("in Spanish an incompatible manager request directs review before the available Decline action", async () => {
  setLocale("es-ES");
  const m = await mount();
  m.data.day = { ...m.data.day, items: [{ ...item, readyToApply: false }] };
  await details(m.root);
  expect(m.root.querySelector("[data-approve]")).toBeNull();
  expect(m.root.querySelector("[data-decline]")!.textContent).toBe("Rechazar");
  expect(m.root.querySelector("[data-day]")!.textContent).toContain(
    "Revisa el historial antes de rechazar la solicitud.",
  );
});

it("starts one stream with corrections despite failed lookups, hiding self-actions until recovery", async () => {
  const m = await mount({ live: true, own: true, lookupFailure: true });
  const { streams, liveUpdates } = streamsOver(m.liveData!);
  try {
    liveUpdates.start();
    await m.el.updateComplete;
    await new Promise((r) => setTimeout(r, 0));
    expect(streams).toHaveLength(1);
    expect(decodeURIComponent(streams[0]!.url)).toContain('"type":"time_entries"');
    expect(m.root.querySelector("[data-detail]")).toBeNull();
    expect(
      m.root.querySelector("[data-open-day]")!.shadowRoot!.querySelector("button")!.disabled,
    ).toBe(true);
    expect(
      m.root.querySelector('[name="attendanceDay"]')!.shadowRoot!.querySelector("input")!.disabled,
    ).toBe(true);
    m.allowReads();
    m.liveData!.invalidate([{ type: "persons" }]);
    await details(m.root);
    expect(m.root.querySelector("[data-approve]")).toBeNull();
    expect(m.root.querySelector("[data-decline]")).toBeNull();
    expect(m.root.querySelector("[data-own-hours]")).not.toBeNull();
    expect(m.reads.every((read) => read.passive === "1")).toBe(true);
    expect(streams).toHaveLength(1);
    expect(streams[0]!.close).not.toHaveBeenCalled();
  } finally {
    m.el.remove();
    liveUpdates.stop();
  }
});

it("shows why approving finished days was refused, and dates a clock-out after midnight", async () => {
  const finished = {
    personId: "former-worker",
    date: "2026-10-15",
    digest: "E".repeat(64),
    times: [
      { kind: "in", at: "2026-10-15T18:00:00.000Z", offsetMinutes: 120, automatic: false },
      { kind: "out", at: "2026-10-15T23:30:00.000Z", offsetMinutes: 120, automatic: false },
    ],
  };
  const submitted: unknown[] = [];
  const request = createRequest({
    fetchImpl: async (path, init) => {
      if (path.endsWith("/approve-days")) {
        submitted.push(JSON.parse(init.body as string));
        return Response.json({ error: { code: "authorization.not_permitted" } }, { status: 403 });
      }
      if (path.endsWith("/lookups")) return Response.json(lookups);
      if (path.endsWith("/queue")) return Response.json({ items: [], finishedDays: [finished] });
      throw new Error(`Unexpected ${path}`);
    },
  });
  const { el } = await mountWidget<Screen>("dashboard-attendance-corrections-screen", {
    request,
  });
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("[data-finished-days]")).not.toBeNull();
  const section = root.querySelector("[data-finished-days]")!;
  expect(section.querySelector(".finished-facts strong")?.textContent).toBe("former-worker");
  const times = [...section.querySelectorAll(".finished-times time")].map((t) => t.textContent);
  expect(times).toEqual(["20:00", "16 Oct 2026 01:30"]);
  await click(section, "[data-approve-all]");
  await expect
    .poll(() => root.querySelector("[data-action-error]")?.textContent)
    .toContain(codeMessage("authorization.not_permitted"));
  expect(submitted).toEqual([
    { days: [{ personId: "former-worker", date: "2026-10-15", digest: "E".repeat(64) }] },
  ]);
});
