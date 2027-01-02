import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createRequest, LiveData } from "@waitron/dashboard-kit";
import type {
  AttendanceCommand,
  CorrectionItem,
  FinishedAttendanceDay,
} from "@waitron/dashboard-modules";
import type { LitElement } from "lit";
import { cleanupWidgets, mountWidget, streamsOver } from "../widgets/test-helpers.js";
import { loadPhoneFont, PHONE_FONT } from "@waitron/ui/src/test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { es } from "../i18n/strings.js";
import type { HoursApprovalScreen } from "./hours-approval-screen.js";
import "./hours-approval-screen.js";
import { day, item, lookups } from "../../test/manager-day-fixtures.js";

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
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
async function mount(
  options: {
    own?: boolean;
    admin?: boolean;
    empty?: boolean;
    live?: boolean;
    lookupFailure?: boolean;
    firstQueue?: Promise<void>;
    finishedDays?: FinishedAttendanceDay[];
    items?: CorrectionItem[];
  } = {},
) {
  const data = {
    lookups: structuredClone(lookups),
    day: structuredClone(day),
    items: options.empty ? [] : structuredClone(options.items ?? [item]),
    finishedDays: options.finishedDays ?? [],
  };
  if (options.empty)
    data.day = { ...data.day, items: [], record: { ...data.day.record, entries: [] } };
  if (options.own) {
    data.lookups.viewer.personId = "worker";
    data.lookups.people.push({ personId: "other", displayName: "Olga Other" });
  }
  if (options.admin) data.lookups.viewer.canSelfApprove = true;
  const commands: AttendanceCommand[] = [];
  const approvals: unknown[] = [];
  const reads: { path: string; passive: string | null }[] = [];
  let lookupFailure = options.lookupFailure ?? false;
  let failRead = false;
  let failDay: boolean | string = false;
  let failWrite: string | null = null;
  let refusalField: string | undefined;
  let receipt: unknown = null;
  let receiptFails = false;
  let held: { path: string; promise: Promise<unknown> } | null = null;
  const request = createRequest({
    fetchImpl: async (path, init) => {
      if (path.endsWith("/approve-days")) {
        if (held?.path === "approve") await held.promise;
        approvals.push(JSON.parse(init.body as string));
        if (failWrite)
          return Response.json(
            { error: { code: failWrite, params: { reason: refusalField } } },
            { status: 409 },
          );
        data.finishedDays = data.finishedDays.filter(
          (row) => row.personId === data.lookups.viewer.personId,
        );
        return new Response(null, { status: 204 });
      }
      if (init.method === "POST") {
        const command = JSON.parse(init.body as string) as AttendanceCommand;
        commands.push(command);
        if (held?.path === "POST") return Response.json(await held.promise);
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
        return Response.json({ commandId: command.commandId, entryIds: ["one"], replayed: false });
      }
      reads.push({ path, passive: new Headers(init.headers).get("x-waitron-live") });
      if (held && path.includes(held.path)) return Response.json(await held.promise);
      if (path.includes("/commands/")) {
        if (receiptFails) throw new Error("offline");
        return Response.json(receipt);
      }
      if (typeof failDay === "string" && path.includes("/day?"))
        return Response.json({ error: { code: failDay } }, { status: 403 });
      if (failDay && path.includes("/day?")) throw new Error("offline");
      if (failRead && !path.endsWith("lookups")) throw new Error("offline");
      if (path.endsWith("lookups")) {
        if (lookupFailure) throw new Error("lookup offline");
        return Response.json(data.lookups);
      }
      if (options.firstQueue && path.endsWith("/queue")) await options.firstQueue;
      if (path.endsWith("/queue"))
        return Response.json({
          finishedDays: data.finishedDays,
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
        });
      }
      throw new Error(`Unexpected ${path}`);
    },
  });
  const liveData = options.live ? new LiveData() : undefined;
  const mounted = await mountWidget<HoursApprovalScreen>("dashboard-hours-approval-screen", {
    request,
    liveData,
  });
  const root = mounted.el.shadowRoot!;
  const queue = root.querySelector("workforce-hours-approval-queue")!;
  const view = queue.shadowRoot!;
  if (!lookupFailure && !options.firstQueue) await expect.poll(() => queue.queue).not.toBeNull();
  return {
    ...mounted,
    root,
    queue,
    view,
    data,
    commands,
    approvals,
    reads,
    liveData,
    failReads: (value = true) => {
      failRead = value;
    },
    allowLookups: () => {
      lookupFailure = false;
    },
    failLookups: () => {
      lookupFailure = true;
    },
    failDay: (value: boolean | string = true) => {
      failDay = value;
    },
    refuse: (code: string | null, field?: string) => {
      failWrite = code;
      refusalField = field;
    },
    receipt: (value: unknown, fails = false) => {
      receipt = value;
      receiptFails = fails;
    },
    hold: (path: string, promise: Promise<unknown>) => {
      held = { path, promise };
    },
  };
}
type Mounted = Awaited<ReturnType<typeof mount>>;
function button(root: ParentNode, label: string) {
  return [...root.querySelectorAll<HTMLElement & { disabled: boolean }>("wt-button")].find(
    (candidate) => candidate.textContent!.trim() === label,
  );
}
async function press(root: ParentNode, label: string) {
  const target = button(root, label);
  expect(target, label).toBeTruthy();
  await userEvent.click(target!);
}
async function change(root: ParentNode, name: string, value: string) {
  const field = root.querySelector<HTMLElement>(`[name=${name}]`)!;
  field.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  await (field.getRootNode() as ShadowRoot & { host: LitElement }).host.updateComplete;
}
function rowMessage(m: Mounted) {
  return (
    m.queue.querySelector<HTMLElementTagNameMap["wt-banner"]>('[slot="row-refusal"] > wt-banner')
      ?.message ?? ""
  );
}
function atApprovalList() {
  const { href } = location;
  const state = history.state;
  history.replaceState(null, "", "/approvals");
  onTestFinished(() => history.replaceState(state, "", href));
}
async function openEditor(m: Mounted, label = "Edit") {
  await press(m.view, label);
  const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
  await expect.poll(() => editor.open).toBe(true);
  await editor.updateComplete;
  return editor;
}
async function openChosenDay(m: Mounted) {
  await change(m.root, "attendancePerson", "worker");
  await change(m.root, "attendanceDay", "2026-10-14");
  await userEvent.click(m.root.querySelector<HTMLElement>("[data-open-day]")!);
  const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
  await expect.poll(() => editor.open).toBe(true);
  await editor.updateComplete;
  return editor;
}

it("shows the shared queue under Approvals, passively read as soon as lookups arrive, with no export", async () => {
  const m = await mount();
  expect(m.root.querySelector("h1")!.textContent).toBe("Approvals");
  expect(m.queue.dashboard).toBe(true);
  for (const label of ["Approve", "Edit", "Decline…"])
    expect
      .soft(button(m.view, label)?.ariaLabel)
      .toContain(label.replace("…", "") + ": Ana Worker, Wed 14 Oct");
  expect(m.view.querySelector("article h3")?.textContent).toBe("Ana Worker");
  expect(
    m.queue.compareDocumentPosition(m.root.querySelector("[name=attendancePerson]")!) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(m.view.querySelector("h2")?.getAttribute("aria-label")).toBe("Hours, 1");
  expect(m.view.textContent).not.toContain("Finished days");
  expect(m.view.textContent).toContain("Closed the shop late");
  expect(m.view.textContent).toContain("Ana Worker");
  expect(m.reads.some((read) => read.path.endsWith("/queue"))).toBe(true);
  expect(m.reads.every((read) => read.passive === "1")).toBe(true);
  expect(m.root.querySelector("[data-export]")).toBeNull();
  expect(m.root.querySelector("dashboard-attendance-export-dialog")).toBeNull();
});

it.each(["approve", "decline"] as const)(
  "%s sends the exact command with the day's current revision and refreshes without a feed",
  async (action) => {
    const m = await mount();
    const title = m.root.querySelector("h1")!;
    const top = title.getBoundingClientRect().top;
    await press(m.view, action === "approve" ? "Approve" : "Decline…");
    if (action === "decline") {
      expect(title.getBoundingClientRect().top).toBe(top);
      expect(m.root.querySelector("wt-modal[open]")?.getAttribute("heading")).toContain(
        "Ana Worker",
      );
      expect(m.root.querySelector("wt-modal[open]")?.getAttribute("description")).toBe(
        "Wed 14 Oct · 18:30",
      );
      expect(m.commands).toHaveLength(0);
      const field = m.root.querySelector("wt-textarea");
      expect(field?.label).toBe("Reason Ana will see (optional)");
      await userEvent.fill(
        page.elementLocator(field!.shadowRoot!.querySelector("textarea")!),
        "No cover",
      );
      await press(m.root, "Decline request");
    }
    await expect.poll(() => m.commands.length).toBe(1);
    expect(m.commands[0]).toEqual({
      action,
      ...(action === "decline" && { reason: "No cover" }),
      itemId: "request-1",
      expectedRevision: "revision-1",
      commandId: expect.any(String),
    });
    expect(m.reads.some((read) => read.path.includes("/day?personId=worker&date=2026-10-14"))).toBe(
      true,
    );
    await expect.poll(() => m.view.textContent).not.toContain("Closed the shop late");
    if (action === "decline") expect(m.root.activeElement).toBe(title);
    const toast = m.root.querySelector("wt-toast");
    expect(toast?.open).toBe(true);
    expect(toast?.duration).toBe(8000);
    expect(toast?.message).toContain(
      action === "approve" ? "Hours approved: Ana Worker" : "Hours declined: Ana Worker",
    );
    expect(m.reads.filter((read) => read.path.endsWith("/queue")).length).toBeGreaterThan(1);
  },
);

it("moves focus to the next hours request name after approval", async () => {
  const m = await mount({ items: [item, { ...item, id: "second" }] });
  await press(m.view, "Approve");
  await expect.poll(() => m.view.querySelectorAll("article").length).toBe(1);
  expect(m.view.activeElement).toBe(m.view.querySelector("article h3"));
});

it("names an overnight shift in the Decline question", async () => {
  const m = await mount({
    items: [
      {
        ...item,
        changes: [
          { target: { missingKind: "in" }, at: "2026-10-14T16:30:00Z", offsetMinutes: 120 },
          { target: { missingKind: "out" }, at: "2026-10-14T23:15:00Z", offsetMinutes: 120 },
        ],
      },
    ],
  });
  await press(m.view, "Decline…");
  expect(m.root.querySelector("wt-modal[open]")?.getAttribute("description")).toBe(
    "Wed 14 Oct · 18:30\u2060–\u206001:15 (+1)",
  );
});

it("an admin can self-approve, a non-admin cannot, and nobody can self-decline or self-edit", async () => {
  const m = await mount({ own: true });
  expect(m.view.textContent).toContain("Closed the shop late");
  expect(button(m.view, "Approve")).toBeUndefined();
  expect(button(m.view, "Decline…")).toBeUndefined();
  expect(button(m.view, "Edit")).toBeUndefined();
  m.host.remove();
  const admin = await mount({ own: true, admin: true });
  expect(button(admin.view, "Decline…")).toBeUndefined();
  expect(button(admin.view, "Edit")).toBeUndefined();
  await press(admin.view, "Approve");
  await expect.poll(() => admin.commands.length).toBe(1);
});

it.each([
  ["en-GB", "These times cannot be applied to the current record."],
  ["es-ES", es["attendance.sequence_blocked"]],
] as const)("shows incompatible times on a live request in %s", async (language, message) => {
  setLocale(language);
  const m = await mount({ live: true });
  expect(m.view.textContent).not.toContain(message);
  m.data.items = [{ ...item, readyToApply: false }];
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect.poll(() => m.view.querySelector("article")?.textContent).toContain(message);
  expect(m.view.querySelector("[data-approve-request]")).toBeNull();
  expect(m.commands).toEqual([]);
});

it.each([
  ["no longer ready", { readyToApply: false }],
  ["overtaken", { status: "overtaken" as const }],
])("a request %s since the list was read is refused without sending", async (_name, patch) => {
  const m = await mount();
  m.data.day = { ...m.data.day, revision: "changed", items: [{ ...item, ...patch }] };
  await press(m.view, "Approve");
  await expect.poll(() => rowMessage(m)).toBe("This request has changed: Ana Worker, Wed 14 Oct.");
  expect(m.commands).toEqual([]);
});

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
    ] as FinishedAttendanceDay["times"];
    const changed = { ...other, digest: "D".repeat(64) };
    const m = await mount({
      finishedDays: [
        {
          ...own,
          times: times.map((time) => ({ ...time, at: time.at.replace("10-16T", "10-15T") })),
        },
        { ...other, times },
      ],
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
        { ...item, id: "worker-reply", status: "waiting-worker", reason: "Waiting for a reply" },
      ],
    });
    expect(m.view.textContent).toContain("Closed the shop late");
    expect([...m.view.querySelectorAll("h2")].map((h) => h.getAttribute("aria-label"))).toEqual([
      "Hours, 2",
      "Finished days, 1",
    ]);
    expect(m.view.textContent).toContain("Disputed");
    expect(m.view.querySelector("article[data-disputed]")).not.toBeNull();
    expect(m.view.textContent).not.toContain("Waiting for a reply");
    const section = () => m.view.querySelector("[data-finished-days]")!;
    expect(section().textContent).toContain("Finished days");
    expect(section().textContent).toContain("Ana Worker");
    expect(section().textContent).toContain("Morgan Manager");
    expect(section().textContent).toContain("11:00");
    expect(section().querySelector("[data-approve-all]")?.textContent?.trim()).toBe("Approve");
    if (state === "changed") {
      m.refuse("attendance.state_changed");
      m.data.finishedDays[1] = {
        ...changed,
        times: [times[0]!, { ...times[1]!, at: "2026-10-16T18:00:00.000Z" }],
      };
    }
    await userEvent.click(section().querySelector<HTMLElement>("[data-approve-all]")!);
    expect(m.approvals).toEqual([{ days: [other] }]);
    if (state === "changed") {
      await expect.poll(() => rowMessage(m)).toContain("The hours changed before approval.");
      expect(
        section().querySelector<HTMLSlotElement>('slot[name="row-refusal"]')?.assignedElements(),
      ).toHaveLength(1);
      expect(m.queue.querySelector("wt-banner")!.getBoundingClientRect().top).toBe(
        section().querySelector("ul")!.getBoundingClientRect().top,
      );
      m.refuse(null);
      await expect.poll(() => section().textContent).toContain("20:00");
      await expect
        .poll(
          () =>
            section().querySelector<HTMLElement & { disabled: boolean }>("[data-approve-all]")
              ?.disabled,
        )
        .toBe(false);
      await userEvent.click(section().querySelector<HTMLElement>("[data-approve-all]")!);
      expect(m.approvals).toEqual([{ days: [other] }, { days: [changed] }]);
    }
    await expect.poll(() => section().textContent).not.toContain("Ana Worker");
    expect(section().textContent).toContain("Morgan Manager");
    expect(rowMessage(m)).toBe("");
  },
);

it("Open day on a chosen empty day sends one whole-day proposal, and closes the saved editor before a failed refresh", async () => {
  const m = await mount({ empty: true });
  const dialog = await openChosenDay(m);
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
  await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-save]")!);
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
      { target: { missingKind: "break_end" }, at: "2026-10-14T10:30:00.000Z", offsetMinutes: 120 },
      { target: { missingKind: "out" }, at: "2026-10-14T14:00:00.000Z", offsetMinutes: 120 },
    ],
    reason: "Forgot the whole shift",
  });
  await expect
    .poll(() => m.view.querySelector("[role=alert]")?.textContent)
    .toContain("Can't reach the box.");
});

it("choosing the manager's own day sends them to My hours and opens no editor", async () => {
  const m = await mount();
  await change(m.root, "attendancePerson", "manager");
  await change(m.root, "attendanceDay", "2026-10-14");
  expect(m.root.querySelector("[data-open-day]")).toBeNull();
  const ownHours = m.root.querySelector("a[data-own-hours]");
  expect(ownHours?.textContent).toBe("To change your own hours, open My hours.");
  expect(ownHours?.getAttribute("href")).toBe("/my-hours");
});

it("starts with no worker chosen and opens a day only once a worker and a date are chosen", async () => {
  const m = await mount();
  const picker = m.root.querySelector<HTMLElement & { value: string; placeholder: string }>(
    "[name=attendancePerson]",
  )!;
  const openDay = () => m.root.querySelector("[data-open-day]")!.shadowRoot!;
  expect(picker.value).toBe("");
  expect(picker.placeholder).toBe("Choose a worker");
  expect(picker.shadowRoot!.querySelector("[part=value]")!.textContent!.trim()).toBe(
    "Choose a worker",
  );
  expect(openDay().querySelector("button")?.disabled).toBe(true);
  await change(m.root, "attendanceDay", "2026-10-14");
  expect(openDay().querySelector("button")?.disabled).toBe(true);
  await change(m.root, "attendancePerson", "worker");
  expect(openDay().querySelector("a")?.getAttribute("href")).toBe(
    "/approvals/person/worker/day/2026-10-14",
  );
  await change(m.root, "attendanceDay", "");
  expect(openDay().querySelector("button")?.disabled).toBe(true);
});

it.each([
  { width: 1440, oneLine: true },
  { width: 390, oneLine: false },
])(
  "keeps the page in the hours column at $width px, the chooser on one line: $oneLine",
  async ({ width, oneLine }) => {
    const size = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    try {
      const m = await mount({ finishedDays: [finishedDay] });
      const box = (selector: string) => m.root.querySelector(selector)!.getBoundingClientRect();
      const heading = box("h1");
      const rect = (selector: string) => m.view.querySelector(selector)!.getBoundingClientRect();
      expect
        .soft([
          rect("section").top - heading.bottom,
          rect("article").top - rect("section > header").bottom,
          rect("[data-finished-days] header").top - rect("article").bottom,
          rect(".finished").top - rect("[data-finished-days] header").bottom,
          box(".chooser").top - rect(".finished").bottom,
        ])
        .toEqual([24, 12, 24, 12, 24]);
      if (!oneLine) expect(rect(".day-facts").height).toBeGreaterThanOrEqual(64);
      if (!oneLine)
        expect(rect(".day-facts time").top).toBeGreaterThanOrEqual(
          rect(".day-facts strong").bottom,
        );
      const parts = [
        box("[name=attendancePerson]"),
        box("[name=attendanceDay]"),
        box("[data-open-day]"),
      ];
      for (const part of [...parts, box("workforce-hours-approval-queue")]) {
        expect(part.left).toBeGreaterThanOrEqual(heading.left);
        expect(part.right - heading.left).toBeLessThanOrEqual(Math.min(760, width));
      }
      const sameLine =
        Math.max(...parts.map((part) => part.top)) < Math.min(...parts.map((part) => part.bottom));
      expect(sameLine).toBe(oneLine);
      const approve = button(m.view, "Approve")!.getBoundingClientRect();
      if (oneLine)
        expect(approve.width).toBe(
          8 * parseFloat(getComputedStyle(document.documentElement).fontSize),
        );
      else {
        const decline = button(m.view, "Decline…")!.getBoundingClientRect();
        const edit = button(m.view, "Edit")!.getBoundingClientRect();
        expect(edit.width).toBeLessThan(Math.min(decline.width, approve.width));
        expect(edit.left).toBeCloseTo(decline.right + 8, 0);
        expect(approve.left).toBeCloseTo(edit.right + 8, 0);
      }
      if (!oneLine) expect(parts[1]!.top).toBeGreaterThanOrEqual(parts[0]!.bottom);
    } finally {
      await page.viewport(size.width, size.height);
    }
  },
);

it("at 1440 px, the My hours link's text sits on the line of the chosen worker's name", async () => {
  const size = { width: window.innerWidth, height: window.innerHeight };
  const font = await loadPhoneFont();
  await page.viewport(1440, 900);
  try {
    const m = await mount();
    m.el.style.setProperty("--wt-font-family", PHONE_FONT);
    // CI's Linux Chromium places each glyph at a whole pixel; this sentence has about 10 px to spare.
    m.el.style.textRendering = "geometricPrecision";
    await change(m.root, "attendancePerson", "manager");
    const middle = (element: Element) => {
      const box = element.getBoundingClientRect();
      return (box.top + box.bottom) / 2;
    };
    const workerName = m.root
      .querySelector("[name=attendancePerson]")!
      .shadowRoot!.querySelector("[part=value]")!;
    const ownHours = m.root.querySelector("a[data-own-hours]")!;
    expect(getComputedStyle(ownHours).fontFamily).toBe(PHONE_FONT);
    expect(Math.abs(middle(ownHours) - middle(workerName))).toBeLessThanOrEqual(3);
  } finally {
    document.fonts.delete(font);
    await page.viewport(size.width, size.height);
  }
});

it("at 390 px, the wrapped My hours link sits one row gap below the Date field", async () => {
  const size = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(390, 900);
  try {
    const m = await mount();
    await change(m.root, "attendancePerson", "manager");
    const dateBottom = m.root.querySelector("[name=attendanceDay]")!.getBoundingClientRect().bottom;
    const linkTop = m.root.querySelector("a[data-own-hours]")!.getBoundingClientRect().top;
    expect(linkTop).toBeGreaterThanOrEqual(dateBottom);
    expect(linkTop - dateBottom).toBeLessThanOrEqual(12 + 1);
  } finally {
    await page.viewport(size.width, size.height);
  }
});

it("at 1440 px, Open day's bottom lines up with the fields' bottoms", async () => {
  const size = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  try {
    const m = await mount();
    await change(m.root, "attendancePerson", "worker");
    const bottom = (selector: string) =>
      m.root.querySelector(selector)!.getBoundingClientRect().bottom;
    const fieldBottom = bottom("[name=attendancePerson]");
    expect(Math.abs(bottom("[name=attendanceDay]") - fieldBottom)).toBeLessThanOrEqual(1);
    expect(Math.abs(bottom("[data-open-day]") - fieldBottom)).toBeLessThanOrEqual(1);
  } finally {
    await page.viewport(size.width, size.height);
  }
});

it("names the empty worker choice in Spanish", async () => {
  setLocale("es-ES");
  const m = await mount();
  expect(
    m.root.querySelector<HTMLElement & { placeholder: string }>("[name=attendancePerson]")!
      .placeholder,
  ).toBe(es["attendance.choose_worker"]);
});

it("draws the My hours link in the link colour, not the browser's default blue", async () => {
  const m = await mount();
  await change(m.root, "attendancePerson", "manager");
  const ownHours = m.root.querySelector<HTMLElement>("a[data-own-hours]")!;
  const reference = document.createElement("span");
  reference.style.color = "var(--wt-color-primary-text)";
  ownHours.parentElement!.append(reference);
  const linkColour = getComputedStyle(reference).color;
  expect(linkColour).not.toBe("rgb(0, 0, 238)");
  expect(getComputedStyle(ownHours).color).toBe(linkColour);
});

it("retries just the day when Edit cannot load a request", async () => {
  atApprovalList();
  const m = await mount();
  m.failDay();
  await press(m.view, "Edit");
  const retry = () =>
    m.root.querySelector<HTMLElement>("h1 + .first-read-notice [data-first-read-retry]");
  await expect.poll(retry).not.toBeNull();
  const before = m.reads.length;
  m.failDay(false);
  await userEvent.click(retry()!);
  await expect
    .poll(() => m.root.querySelector("workforce-attendance-correction-dialog")!.open)
    .toBe(true);
  expect(m.reads.slice(before).map((r) => r.path)).toEqual([expect.stringContaining("/day?")]);
  expect(retry()).toBeNull();
});

it("shows a refused saved link above the groups even when Hours has requests", async () => {
  atApprovalList();
  const m = await mount();
  history.pushState(null, "", "/approvals/person/worker/day/2026-10-14/request/gone");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await expect.poll(() => rowMessage(m)).toBeTruthy();
  expect(
    m.view.querySelector<HTMLSlotElement>('.list > slot[name="row-refusal"]')?.assignedElements(),
  ).toHaveLength(1);
});

it("retries a failed request link with the same request selected", async () => {
  atApprovalList();
  const m = await mount();
  m.failDay();
  const address = "/approvals/person/worker/day/2026-10-14/request/request-1";
  history.pushState(null, "", address);
  window.dispatchEvent(new PopStateEvent("popstate"));
  const retry = () => m.root.querySelector<HTMLElement>("[data-first-read-retry]");
  await expect.poll(retry).not.toBeNull();
  expect(location.pathname).toBe("/approvals");
  m.failDay(false);
  await userEvent.click(retry()!);
  const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
  await expect.poll(() => editor.managerDay?.item?.id).toBe("request-1");
  expect(location.pathname).toBe(address);
});

it("opens the selected request at its own address after a day link failed", async () => {
  atApprovalList();
  const m = await mount();
  m.failDay();
  history.pushState(null, "", "/approvals/person/worker/day/2026-10-10");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await expect.poll(() => m.root.querySelector("[data-first-read-retry]")).not.toBeNull();
  m.failDay(false);
  await openEditor(m);
  expect(location.pathname).toBe("/approvals/person/worker/day/2026-10-14/request/request-1");
});

it("offers one retry when the queue also loses contact during Edit", async () => {
  atApprovalList();
  const m = await mount({ live: true });
  m.failReads();
  await press(m.view, "Edit");
  await expect.poll(() => m.root.querySelector("[data-first-read-retry]")).not.toBeNull();
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect.poll(() => m.view.querySelector("[data-first-read-retry]")).not.toBeNull();
  expect(m.root.querySelector("[data-first-read-retry]")).toBeNull();
  expect(m.root.querySelector(".screen")!.textContent).not.toContain("false");
  m.failReads(false);
  await press(m.view, "Try again");
  await expect
    .poll(() => m.root.querySelector("workforce-attendance-correction-dialog")!.open)
    .toBe(true);
  expect(m.queue.readError).toBe("");
});

it("shows a refused day read without offering a retry", async () => {
  const m = await mount();
  m.failDay("authorization.not_permitted");
  await press(m.view, "Edit");
  await expect.poll(() => rowMessage(m)).toBe(codeMessage("authorization.not_permitted"));
  expect(m.root.querySelector("[data-first-read-retry]")).toBeNull();
});

it("a day for the wrong person is refused without opening its editor", async () => {
  atApprovalList();
  const m = await mount();
  m.hold("/day?", Promise.resolve({ ...day, personId: "foreign" }));
  await change(m.root, "attendancePerson", "worker");
  await change(m.root, "attendanceDay", "2026-10-14");
  await userEvent.click(m.root.querySelector<HTMLElement>("[data-open-day]")!);
  await expect
    .poll(() => m.root.querySelector("h1 + .first-read-notice [role=alert]")?.textContent)
    .toBeTruthy();
  expect(m.root.querySelector("[data-first-read-retry]")).not.toBeNull();
  expect(m.queue.readError).toBe("");
  expect(m.root.querySelector("workforce-attendance-correction-dialog")!.open).toBe(false);
  expect(location.pathname).toBe("/approvals");
});

it("Edit on a request answers it from the day's current times and names Approvals on its back control", async () => {
  atApprovalList();
  const m = await mount();
  const out = m.data.day.record.entries[0]!;
  m.data.day.record.entries.unshift({
    ...out,
    author: { kind: "worker", personId: "worker" },
    entry: { ...out.entry, entryId: "in-1", entryKind: "in", eventAt: "2026-10-14T08:00:00.000Z" },
  });
  const editor = await openEditor(m);
  expect(location.pathname).toBe("/approvals/person/worker/day/2026-10-14/request/request-1");
  const form = editor.shadowRoot!;
  expect(form.querySelector("wt-top-bar")?.heading).toContain("Ana ·");
  expect(form.querySelector("wt-top-bar")?.backLabel).toBe("Approvals");
  expect(form.querySelector("[name=attendanceTime1]")).toHaveProperty("value", "18:30");
  expect(form.textContent).toContain("Waitron: 18:00 · Ana asked for 18:30.");
  await change(form, "attendanceTime1", "19:00");
  await change(form, "attendanceReason", "Confirmed with the shift lead");
  expect(form.querySelector("[data-save]")?.textContent).toBe("Save and send to Ana");
  await userEvent.click(form.querySelector<HTMLElement>("[data-save]")!);
  await expect.poll(() => m.commands.length).toBe(1);
  expect(m.commands[0]).toEqual({
    action: "propose",
    commandId: expect.any(String),
    expectedRevision: "revision-1",
    personId: "worker",
    date: "2026-10-14",
    replaces: "request-1",
    reason: "Confirmed with the shift lead",
    changes: [{ target: { entryId: "out-1" }, at: "2026-10-14T17:00:00.000Z", offsetMinutes: 120 }],
  });
  await expect
    .poll(() => m.root.querySelector("wt-toast")?.message)
    .toContain("Change sent to Ana Worker");
});

it("a finished day that gained a request since the list was read is refused and opens no editor", async () => {
  const previous = location.href;
  history.replaceState(null, "", "/approvals");
  onTestFinished(() => history.replaceState(null, "", previous));
  const finished: FinishedAttendanceDay = {
    personId: "worker",
    date: "2026-10-14",
    digest: "A".repeat(64),
    times: [
      { kind: "in", at: "2026-10-14T08:00:00.000Z", offsetMinutes: 120, automatic: false },
      { kind: "out", at: "2026-10-14T16:00:00.000Z", offsetMinutes: 120, automatic: false },
    ],
  };
  const m = await mount({ items: [], finishedDays: [finished] });
  m.data.items = [item];
  m.data.day = { ...m.data.day, items: [item] };
  m.data.finishedDays = [];
  await userEvent.click(m.view.querySelector<HTMLElement>("[data-edit-day]")!);
  await expect.poll(() => rowMessage(m)).toContain("The attendance record changed.");
  expect(m.root.querySelector("workforce-attendance-correction-dialog")!.open).toBe(false);
  expect(location.pathname).toBe("/approvals");
  await expect.poll(() => m.view.textContent).toContain(item.reason);
});

it("opens a chosen day with a request even when it is absent from Finished days", async () => {
  const m = await mount({ items: [item], finishedDays: [] });
  m.data.day.items = [item];
  const editor = await openChosenDay(m);
  expect(editor.managerDay?.view).toMatchObject({ personId: "worker", date: "2026-10-14" });
});

it("a finished day the queue reads with totals shows its worked total and break", async () => {
  const m = await mount({
    items: [],
    finishedDays: [
      {
        personId: "worker",
        date: "2026-10-14",
        digest: "A".repeat(64),
        workedMinutes: 450,
        breakMinutes: 30,
        times: [
          { kind: "in", at: "2026-10-14T08:00:00.000Z", offsetMinutes: 120, automatic: false },
          { kind: "out", at: "2026-10-14T16:00:00.000Z", offsetMinutes: 120, automatic: false },
        ],
      },
    ],
  });
  const row = () => m.view.querySelector("[data-finished-days] li");
  await expect
    .poll(() => row()?.querySelector("[data-worked]")?.textContent)
    .toContain("7 h 30 min");
  expect(row()!.textContent).toContain("Break 30 min");
});

it("a finished day the queue still lists as finished opens its editor despite a proposal waiting for the worker", async () => {
  const finished: FinishedAttendanceDay = {
    personId: "worker",
    date: "2026-10-14",
    digest: "A".repeat(64),
    times: [
      { kind: "in", at: "2026-10-14T08:00:00.000Z", offsetMinutes: 120, automatic: false },
      { kind: "out", at: "2026-10-14T16:00:00.000Z", offsetMinutes: 120, automatic: false },
    ],
  };
  const m = await mount({ items: [], finishedDays: [finished] });
  m.data.day = { ...m.data.day, items: [{ ...item, status: "waiting-worker" }] };
  await userEvent.click(m.view.querySelector<HTMLElement>("[data-edit-day]")!);
  const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
  await expect.poll(() => editor.open).toBe(true);
  expect(m.reads.filter((read) => read.path.endsWith("/queue")).length).toBeGreaterThan(1);
});

it("Edit on a request the day no longer holds is refused and opens no editor", async () => {
  const m = await mount();
  m.data.day = { ...m.data.day, items: [] };
  await press(m.view, "Edit");
  await expect.poll(() => rowMessage(m)).toContain("The attendance record changed.");
  expect(m.root.querySelector("workforce-attendance-correction-dialog")!.open).toBe(false);
});

it("names Approvals on the editor's back control in Spanish", async () => {
  setLocale("es-ES");
  const m = await mount();
  const editor = await openEditor(m, "Editar");
  expect(editor.shadowRoot!.querySelector("wt-top-bar")!.backLabel).toBe(es["nav.approvals"]);
  expect(editor.backLabel).toBe(m.root.querySelector("h1")!.textContent);
});

it.each(["keyboard and Escape", "pointer and Back"] as const)(
  "returns focus to the queue's Edit after the editor closes, opened by %s",
  async (how) => {
    const m = await mount();
    const edit = button(m.view, "Edit")!;
    const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
    if (how === "keyboard and Escape") {
      edit.focus();
      await userEvent.keyboard("{Enter}");
    } else await userEvent.click(edit);
    await expect.poll(() => editor.open).toBe(true);
    await editor.updateComplete;
    const bar = editor.shadowRoot!.querySelector("wt-top-bar")!;
    if (how === "keyboard and Escape") await userEvent.keyboard("{Escape}");
    else await userEvent.click(bar.shadowRoot!.querySelector<HTMLElement>("wt-button")!);
    await expect.poll(() => editor.open).toBe(false);
    await expect.poll(() => m.view.activeElement).toBe(edit);
  },
);

it("a changed live day preserves an edited proposal, blocks its stale submission, and says why", async () => {
  const m = await mount({ live: true });
  const dialog = await openEditor(m);
  await change(dialog.shadowRoot!, "attendanceReason", "Count the actual finish");
  m.data.day = {
    ...m.data.day,
    revision: "external-change",
    items: [{ ...item, status: "disputed" }],
  };
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect
    .poll(() => dialog.shadowRoot!.textContent)
    .toContain("The attendance record changed.");
  expect(
    (dialog.shadowRoot!.querySelector("[name=attendanceReason]") as HTMLElement & { value: string })
      .value,
  ).toBe("Count the actual finish");
  expect(
    (dialog.shadowRoot!.querySelector("[data-save]") as HTMLElement & { disabled: boolean })
      .disabled,
  ).toBe(true);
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

it.each([
  ["succeeds", "This request has changed: Ana Worker, Wed 14 Oct."],
  ["fails", "The attendance record changed."],
])(
  "an approval refused as out of date shows nothing until the day has been read again, when that read %s",
  async (outcome, message) => {
    const m = await mount();
    m.refuse("attendance.state_changed");
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    const dayReads = () => m.reads.filter((r) => r.path.includes("/day?")).length;
    m.hold("/day?", first.promise);
    await press(m.view, "Approve");
    await expect.poll(dayReads).toBe(1);
    m.hold("/day?", second.promise);
    first.resolve(day);
    await expect.poll(dayReads).toBe(2);
    expect(m.commands).toHaveLength(1);
    await m.el.updateComplete;
    await m.queue.updateComplete;
    expect(rowMessage(m)).toBe("");
    if (outcome === "succeeds") second.resolve(day);
    else second.reject(new Error("offline"));
    await expect.poll(() => rowMessage(m)).toBe(message);
  },
);

it("a refusal survives a later successful passive read", async () => {
  const m = await mount({ live: true });
  m.host.style.cssText = "height:100px;overflow:auto";
  m.refuse("attendance.state_changed");
  await press(m.view, "Approve");
  await expect.poll(() => rowMessage(m)).toBeTruthy();
  expect(m.queue.querySelector("wt-banner")!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    m.host.getBoundingClientRect().top,
  );
  const message = rowMessage(m);
  const count = m.reads.filter((r) => r.path.endsWith("/queue")).length;
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect
    .poll(() => m.reads.filter((r) => r.path.endsWith("/queue")).length)
    .toBeGreaterThan(count);
  expect(rowMessage(m)).toBe(message);
  m.failReads();
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect.poll(() => m.view.querySelector("[data-first-read-retry]")).not.toBeNull();
  m.failReads(false);
  await press(m.view, "Try again");
  await expect.poll(() => m.queue.readError).toBe("");
  expect(rowMessage(m)).toBe(message);
  m.queue.querySelector("wt-banner")!.dispatchEvent(new CustomEvent("wt-close"));
  await expect.poll(() => rowMessage(m)).toBe("");
});

it.each([
  ["attendance.state_changed", "This request has changed: Ana Worker, Wed 14 Oct."],
  ["correction.not_pending", "This request has changed: Ana Worker, Wed 14 Oct."],
  ["correction.not_permitted", "You cannot authorise this change."],
  ["correction.invalid", "These times cannot be applied to the current attendance record."],
])("explains the refused %s action", async (code, message) => {
  const m = await mount();
  m.refuse(code);
  await press(m.view, "Approve");
  await expect.poll(() => rowMessage(m)).toBe(message);
  expect(m.view.textContent).toContain(item.reason);
});

it("keeps the hours decline reason beside a refusal until the retry succeeds", async () => {
  const m = await mount();
  m.refuse("correction.not_permitted");
  await press(m.view, "Decline…");
  const field = m.root.querySelector("wt-textarea")!;
  await userEvent.fill(
    page.elementLocator(field.shadowRoot!.querySelector("textarea")!),
    "No cover",
  );
  m.failDay("correction.not_permitted");
  await press(m.root, "Decline request");
  await expect
    .poll(() => m.root.querySelector("wt-form-actions")?.error)
    .toBe("You cannot authorise this change.");
  expect(m.commands).toHaveLength(0);
  expect(field.value).toBe("No cover");
  m.failDay(false);
  await press(m.root, "Decline request");
  await expect
    .poll(() => m.root.querySelector("wt-modal[open]")?.querySelector("wt-form-actions")?.error)
    .toBe("You cannot authorise this change.");
  expect(m.root.querySelector("wt-textarea")?.value).toBe("No cover");
  m.refuse(null);
  await press(m.root, "Decline request");
  await expect.poll(() => m.root.querySelector("wt-modal")).toBeNull();
  expect(m.commands[1]).toMatchObject({ action: "decline", reason: "No cover" });
});

it.each(["lost", "invalid-json", "after-commit-error"])(
  "an uncertain POST (%s) checks its command receipt before any retry and never sends automatically",
  async (failure) => {
    const m = await mount();
    m.refuse(failure);
    m.receipt(null, true);
    await press(m.view, "Approve");
    await expect.poll(() => m.view.querySelector("[data-retry-read]")).not.toBeNull();
    expect(m.commands).toHaveLength(1);
    expect(button(m.view, "Decline…")!.disabled).toBe(true);
    m.receipt({ commandId: m.commands[0]!.commandId, entryIds: ["approval"], replayed: true });
    await userEvent.click(m.view.querySelector<HTMLElement>("[data-retry-read]")!);
    await expect.poll(() => m.view.querySelector("[data-retry-read]")).toBeNull();
    expect(m.commands).toHaveLength(1);
    await expect.poll(() => button(m.view, "Edit")?.disabled).toBe(false);
    expect(rowMessage(m)).toBe("");
    expect(m.reads.some((r) => r.path.endsWith(`/commands/${m.commands[0]!.commandId}`))).toBe(
      true,
    );
  },
);

it("the queue's own Retry read clears the list refusal and hands keyboard focus to the screen's heading", async () => {
  const m = await mount();
  m.refuse("lost");
  m.receipt(null, true);
  await press(m.view, "Approve");
  await expect.poll(() => m.view.querySelector("[data-retry-read]")).not.toBeNull();
  Object.assign(m.el, { addressRefusal: "The attendance record changed." });
  await expect.poll(() => rowMessage(m)).toBe("The attendance record changed.");
  m.receipt({ commandId: m.commands[0]!.commandId, entryIds: ["approval"], replayed: true });
  m.view.querySelector<HTMLElement>("[data-retry-read]")!.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => rowMessage(m)).toBe("");
  const heading = m.root.querySelector("h1")!;
  await expect.poll(() => m.root.activeElement).toBe(heading);
});

it("the correction window's own keyboard Retry read clears the list refusal too and hands focus to the window's heading", async () => {
  const m = await mount();
  const dialog = await openEditor(m);
  await change(dialog.shadowRoot!, "attendanceReason", "The real end");
  await change(dialog.shadowRoot!, "attendanceTime0", "19:00");
  m.refuse("lost");
  m.receipt(null);
  await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-save]")!);
  await expect.poll(() => dialog.shadowRoot!.querySelector("[data-retry-read]")).not.toBeNull();
  Object.assign(m.el, { addressRefusal: "The attendance record changed." });
  await expect.poll(() => rowMessage(m)).toBe("The attendance record changed.");
  const retryRead =
    dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-retry-read]")!;
  await expect.poll(() => retryRead.disabled).toBe(false);
  retryRead.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => rowMessage(m)).toBe("");
  const frame = dialog.shadowRoot!.querySelector("wt-dialog")!;
  const heading = frame.shadowRoot!.querySelector("h2")!;
  await expect.poll(() => frame.shadowRoot!.activeElement).toBe(heading);
});

it("names the first manager when a decline retry finds an approval", async () => {
  const m = await mount();
  m.refuse("lost");
  m.receipt(null);
  await press(m.view, "Decline…");
  await press(m.root, "Decline request");
  await expect.poll(() => button(m.view, "Retry response")?.disabled).toBe(false);
  m.data.items = [{ ...item, status: "approved", decidedBy: "Marta Ruiz" }];
  m.data.day.items = m.data.items;
  m.refuse("attendance.state_changed");
  await press(m.view, "Retry response");
  await expect.poll(() => rowMessage(m)).toContain("Marta Ruiz already approved");
  expect(m.commands[1]).toEqual(m.commands[0]);
  expect(m.view.querySelector("article")).toBeNull();
});

it("a known absent receipt offers an explicit retry of only the original command", async () => {
  const m = await mount({ items: [item, { ...item, id: "second" }] });
  m.refuse("lost");
  m.receipt(null);
  await press(m.view, "Approve");
  await expect.poll(() => button(m.view, "Retry response")?.disabled).toBe(false);
  expect(m.commands).toHaveLength(1);
  expect(m.view.textContent).toContain("No response was recorded.");
  const original = structuredClone(m.commands[0]);
  expect(button(m.view, "Decline…")!.disabled).toBe(true);
  expect(
    (m.root.querySelector("[name=attendancePerson]") as HTMLElement & { disabled: boolean })
      .disabled,
  ).toBe(true);
  button(m.view, "Decline…")!.click();
  expect(m.commands).toHaveLength(1);
  m.refuse(null);
  await press(m.view, "Retry response");
  await expect.poll(() => m.commands.length).toBe(2);
  expect(m.commands[1]).toEqual(original);
  await expect.poll(() => button(m.view, "Retry response")).toBeUndefined();
  await expect.poll(() => m.view.querySelectorAll("article").length).toBe(1);
  expect(m.view.activeElement).toBe(m.view.querySelector("article h3"));
});

it("a receipt naming another command remains uncertain and never unlocks another write", async () => {
  const m = await mount();
  m.refuse("lost");
  m.receipt({ commandId: "somebody-else", entryIds: ["wrong"], replayed: true });
  await press(m.view, "Approve");
  await expect.poll(() => m.view.querySelector("[data-retry-read]")).not.toBeNull();
  expect(button(m.view, "Retry response")).toBeUndefined();
  button(m.view, "Decline…")!.click();
  expect(m.commands).toHaveLength(1);
});

it("a refused proposal naming reason marks the field and retains the draft for a retry", async () => {
  const m = await mount();
  const dialog = await openEditor(m);
  await change(dialog.shadowRoot!, "attendanceReason", "The real end");
  await change(dialog.shadowRoot!, "attendanceTime0", "19:00");
  m.refuse("management.request_invalid", "reason");
  await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-save]")!);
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
  m.refuse(null);
  await userEvent.click(dialog.shadowRoot!.querySelector<HTMLElement>("[data-save]")!);
  await expect.poll(() => dialog.open).toBe(false);
  expect(m.commands).toHaveLength(2);
});

it("a POST that never answers reaches receipt recovery at the deadline and late success cannot create a new command", async () => {
  const m = await mount();
  const late = deferred<unknown>();
  m.hold("POST", late.promise);
  vi.useFakeTimers();
  try {
    button(m.view, "Approve")!.click();
    await vi.waitFor(() => expect(m.commands).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(25_000);
  } finally {
    vi.useRealTimers();
  }
  await expect.poll(() => m.view.querySelector("[data-retry-command]")).not.toBeNull();
  expect(m.commands).toHaveLength(1);
  expect(m.reads.some((read) => read.path.endsWith(`/commands/${m.commands[0]!.commandId}`))).toBe(
    true,
  );
  late.resolve({ commandId: m.commands[0]!.commandId, entryIds: ["late"], replayed: false });
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  await m.el.updateComplete;
  expect(m.commands).toHaveLength(1);
  expect(m.view.querySelector("[data-retry-command]")).not.toBeNull();
});

it.each(["write", "receipt"])(
  "a late %s cannot replace a new draft after reopening",
  async (stage) => {
    const m = await mount();
    const late = deferred<unknown>();
    if (stage === "receipt") m.refuse("lost");
    const approve = button(m.view, "Approve")!;
    const decline = button(m.view, "Decline…")!;
    m.hold(stage === "receipt" ? "/commands/" : "POST", late.promise);
    await press(m.view, "Approve");
    await expect.poll(() => m.commands.length).toBe(1);
    if (stage === "receipt")
      await expect.poll(() => m.reads.some((read) => read.path.includes("/commands/"))).toBe(true);
    approve.click();
    decline.click();
    m.el.remove();
    approve.click();
    decline.click();
    await m.el.updateComplete;
    expect(m.commands).toHaveLength(1);
    m.host.append(m.el);
    await m.el.updateComplete;
    await expect.poll(() => button(m.view, "Edit")?.disabled).toBe(false);
    const form = await openEditor(m);
    await change(form.shadowRoot!, "attendanceReason", "New proposal");
    const count = m.reads.length;
    late.resolve({
      commandId: m.commands[0]!.commandId,
      entryIds: ["saved"],
      replayed: stage === "receipt",
    });
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await m.el.updateComplete;
    expect(form.open).toBe(true);
    expect(form.shadowRoot!.querySelector("wt-textarea")!.value).toBe("New proposal");
    expect(m.reads).toHaveLength(count);
  },
);

it("a decision whose day read answers after the screen was reopened sends nothing", async () => {
  const m = await mount();
  const late = deferred<unknown>();
  m.hold("/day?", late.promise);
  await press(m.view, "Approve");
  m.el.remove();
  await m.el.updateComplete;
  m.host.append(m.el);
  await m.el.updateComplete;
  late.resolve(day);
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect(m.commands).toEqual([]);
});

it("starts one stream despite failed lookups, hiding self-actions and the chooser until recovery", async () => {
  const m = await mount({ live: true, own: true, lookupFailure: true });
  const { streams, liveUpdates } = streamsOver(m.liveData!);
  try {
    liveUpdates.start();
    await expect.poll(() => m.queue.readError).not.toBe("");
    expect(streams).toHaveLength(1);
    expect(decodeURIComponent(streams[0]!.url)).toContain('"type":"time_entries"');
    expect(m.view.textContent).not.toContain("Closed the shop late");
    expect(
      m.root.querySelector("[data-open-day]")!.shadowRoot!.querySelector("button")!.disabled,
    ).toBe(true);
    expect(
      m.root.querySelector('[name="attendanceDay"]')!.shadowRoot!.querySelector("input")!.disabled,
    ).toBe(true);
    m.allowLookups();
    m.liveData!.invalidate([{ type: "persons" }]);
    await expect.poll(() => m.view.textContent).toContain("Closed the shop late");
    expect(button(m.view, "Approve")).toBeUndefined();
    expect(button(m.view, "Decline…")).toBeUndefined();
    expect(m.reads.every((read) => read.passive === "1")).toBe(true);
    expect(streams).toHaveLength(1);
    expect(streams[0]!.close).not.toHaveBeenCalled();
  } finally {
    m.el.remove();
    liveUpdates.stop();
  }
});

it("a failed lookup can be retried from the queue's Try again", async () => {
  const m = await mount({ lookupFailure: true });
  await expect.poll(() => m.queue.readError).not.toBe("");
  expect(m.view.textContent).not.toContain("Reading the hours to approve");
  m.allowLookups();
  m.reads.length = 0;
  m.view.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => m.root.activeElement?.localName).toBe("h1");
  expect(m.reads.map(({ path }) => path)).toEqual([expect.stringMatching(/lookups$/)]);
  await expect.poll(() => m.view.textContent).toContain("Ana Worker");
  expect(m.queue.readError).toBe("");
});

const start = {
  kind: "in",
  at: "2026-10-14T08:00:00.000Z",
  offsetMinutes: 120,
  automatic: false,
} as const;
const end = { ...start, kind: "out", at: "2026-10-14T16:00:00.000Z" } as const;
const comparison = {
  clocked: { times: [start, end], minutes: [480] },
  requested: { times: [start, { ...end, at: "2026-10-14T16:15:00.000Z" }], minutes: [495] },
  worker: { times: [start, { ...end, at: item.changes[0]!.at }], minutes: [510] },
  rota: [],
};

it.each([
  { label: "Take Ana’s hours, 10:00–18:30", extra: {}, message: "Hours approved" },
  {
    label: "Keep as clocked, 10:00–18:00",
    extra: { keepAsClocked: true },
    message: "Hours kept as clocked",
  },
  { label: "Count no hours", extra: { keepAsClocked: true }, message: "No hours counted" },
])("$label sends approve on the current revision", async ({ label, extra, message }) => {
  const m = await mount({ live: true });
  const dispute: CorrectionItem = {
    ...item,
    direction: "manager_proposal",
    status: "disputed",
    requestedByPersonId: "manager",
    comparison:
      label === "Count no hours"
        ? { ...comparison, clocked: { times: [], minutes: [] } }
        : comparison,
    workerVersion: { changes: item.changes },
  };
  m.data.items = [dispute];
  m.data.day = { ...m.data.day, revision: "worker-response", items: [dispute] };
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect.poll(() => button(m.view, label)).toBeTruthy();
  const spoken = button(m.view, label)!.getAttribute("aria-label");
  await press(m.view, label);
  expect(m.root.querySelector("wt-modal[open]")).toBeNull();
  await expect
    .poll(() => m.commands[0])
    .toEqual({
      action: "approve",
      itemId: item.id,
      ...extra,
      expectedRevision: "worker-response",
      commandId: expect.any(String),
    });
  await expect
    .poll(() => m.root.querySelector("wt-toast")?.message)
    .toBe(message + ": Ana Worker, Wed 14 Oct.");
  expect(spoken).toBe(label + ": Ana Worker, Wed 14 Oct");
});

it("ends the confirmation with one stop when the month already has one", async () => {
  setLocale("gl-ES");
  const dispute: CorrectionItem = {
    ...item,
    direction: "manager_proposal",
    status: "disputed",
    requestedByPersonId: "manager",
    comparison,
  };
  const m = await mount({ items: [dispute] });
  m.data.day = { ...m.data.day, items: [dispute] };
  await userEvent.click(m.view.querySelector<HTMLElement>("[data-disputed] .actions wt-button")!);
  await expect
    .poll(() => m.root.querySelector("wt-toast")?.message)
    .toMatch(/Ana Worker, .+[^.]\.$/);
});

it("Take the worker's time sends nothing when the worker's time changed since the card was drawn", async () => {
  const m = await mount({ live: true });
  const dispute: CorrectionItem = {
    ...item,
    direction: "manager_proposal",
    status: "disputed",
    requestedByPersonId: "manager",
    comparison,
    workerVersion: { changes: item.changes },
  };
  m.data.items = [dispute];
  m.data.day = { ...m.data.day, revision: "worker-response", items: [dispute] };
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect.poll(() => button(m.view, "Take Ana’s hours, 10:00–18:30")).toBeTruthy();
  expect(m.view.textContent).toContain("18:30");
  const moved = { ...item.changes[0]!, at: "2026-10-14T15:00:00.000Z" };
  m.data.day = {
    ...m.data.day,
    revision: "worker-moved",
    items: [{ ...dispute, workerVersion: { changes: [moved] } }],
  };
  const empty = { times: [], minutes: [] };
  const worker = {
    times: [
      { kind: "in", at: "2026-10-14T08:00:00Z", offsetMinutes: 120, automatic: false },
      { kind: "out", at: moved.at, offsetMinutes: 120, automatic: false },
    ] satisfies NonNullable<CorrectionItem["decidedTimes"]>,
    minutes: [420],
  };
  m.data.items = [
    { ...m.data.day.items[0]!, comparison: { clocked: empty, requested: empty, worker, rota: [] } },
  ];
  const queueReads = () => m.reads.filter((read) => read.path.endsWith("/queue")).length;
  const before = queueReads();
  await press(m.view, "Take Ana’s hours, 10:00–18:30");
  await expect.poll(() => rowMessage(m)).toBe("This request has changed: Ana Worker, Wed 14 Oct.");
  await expect.poll(queueReads).toBeGreaterThan(before);
  await expect.poll(() => m.view.textContent).toContain("17:00");
  expect(button(m.view, "Take Ana’s hours, 10:00–17:00")).toBeTruthy();
  expect(m.commands).toEqual([]);
});

it("reads a day passively and leaves no day watched once its editor closes", async () => {
  const m = await mount({ live: true });
  const editor = await openEditor(m);
  editor.dispatchEvent(new CustomEvent("correction-cancel", { bubbles: true, composed: true }));
  await expect.poll(() => editor.open).toBe(false);
  const dayReads = () => m.reads.filter((read) => read.path.includes("/day?")).length;
  const count = dayReads();
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect
    .poll(() => m.reads.filter((r) => r.path.endsWith("/queue")).length)
    .toBeGreaterThan(1);
  expect(dayReads()).toBe(count);
  expect(m.reads.every((read) => read.passive === "1")).toBe(true);
});

const finishedDay: FinishedAttendanceDay = {
  personId: "worker",
  date: "2026-10-14",
  digest: "A".repeat(64),
  times: [
    { kind: "in", at: "2026-10-14T08:00:00.000Z", offsetMinutes: 120, automatic: false },
    { kind: "out", at: "2026-10-14T16:00:00.000Z", offsetMinutes: 120, automatic: false },
  ],
};
const approveAll = (m: Mounted) =>
  m.view.querySelector<HTMLElement & { disabled: boolean }>("[data-approve-all]")!;
const queueReads = (m: Mounted) => m.reads.filter((read) => read.path.endsWith("/queue")).length;
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 100));

it("ends the approval with one full stop after a short month", async () => {
  setLocale("gl-ES");
  const m = await mount({ items: [], finishedDays: [{ ...finishedDay, date: "2026-01-05" }] });
  await expect.poll(() => approveAll(m).disabled).toBe(false);
  await userEvent.click(approveAll(m));
  await expect.poll(() => m.root.querySelector("wt-toast")?.message).toMatch(/[^.]\.$/);
});

it("offers retry when the finished day loads but checking the queue fails", async () => {
  const m = await mount({ items: [], finishedDays: [finishedDay] });
  const check = deferred<unknown>();
  m.hold("/queue", check.promise);
  await userEvent.click(m.view.querySelector<HTMLElement>("[data-edit-day]")!);
  await expect.poll(() => m.reads.filter((r) => r.path.endsWith("/queue")).length).toBe(2);
  check.reject(new Error("offline"));
  await expect.poll(() => m.root.querySelector("[data-first-read-retry]")).not.toBeNull();
});

it("a finished day whose read fails says so as the opening's failure and leaves Approve all sending", async () => {
  const m = await mount({ live: true, items: [], finishedDays: [finishedDay] });
  m.failDay();
  await userEvent.click(m.view.querySelector<HTMLElement>("[data-edit-day]")!);
  await expect
    .poll(() => m.root.querySelector("h1 + .first-read-notice [role=alert]")?.textContent)
    .toBeTruthy();
  expect(m.queue.readError).toBe("");
  expect(m.root.querySelector("workforce-attendance-correction-dialog")!.open).toBe(false);
  await expect.poll(() => approveAll(m).disabled).toBe(false);
  await userEvent.click(approveAll(m));
  await expect
    .poll(() => m.approvals)
    .toEqual([{ days: [{ personId: "worker", date: "2026-10-14", digest: finishedDay.digest }] }]);
});

it("a failed queue read holds Approve all disabled until Try again reads it again", async () => {
  const m = await mount({ live: true, items: [], finishedDays: [finishedDay] });
  m.failReads();
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect.poll(() => m.queue.readError).not.toBe("");
  await expect.poll(() => approveAll(m).disabled).toBe(true);
  m.failReads(false);
  await press(m.view, "Try again");
  await expect.poll(() => m.queue.readError).toBe("");
  await expect.poll(() => approveAll(m).disabled).toBe(false);
  await userEvent.click(approveAll(m));
  await expect
    .poll(() => m.approvals)
    .toEqual([{ days: [{ personId: "worker", date: "2026-10-14", digest: finishedDay.digest }] }]);
});

it("Try again reads a lookups read that failed after the page loaded", async () => {
  const m = await mount({ live: true });
  m.failLookups();
  m.liveData!.invalidate([{ type: "persons" }]);
  await expect.poll(() => m.queue.readError).not.toBe("");
  const panel = m.view.querySelector("[data-first-read-failed]")!.getBoundingClientRect();
  expect([
    panel.top - m.root.querySelector("h1")!.getBoundingClientRect().bottom,
    m.view.querySelector("section")!.getBoundingClientRect().top - panel.bottom,
  ]).toEqual([16, 16]);
  m.allowLookups();
  m.reads.length = 0;
  m.view.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => m.root.activeElement?.localName).toBe("h1");
  expect(m.reads.map(({ path }) => path)).toEqual([expect.stringMatching(/lookups$/)]);
  await expect.poll(() => m.queue.readError).toBe("");
});

it("with live data, an approved request or approved days read the queue once more, not twice", async () => {
  const m = await mount({ live: true, finishedDays: [finishedDay] });
  const before = queueReads(m);
  await press(m.view, "Approve");
  await expect.poll(() => m.commands.length).toBe(1);
  await expect.poll(() => m.view.textContent).not.toContain(item.reason);
  await settled();
  expect(queueReads(m)).toBe(before + 1);
  await expect.poll(() => approveAll(m).disabled).toBe(false);
  expect(m.view.activeElement).toBe(m.view.querySelector(".day-facts strong"));
  await new Promise((resolve) => setTimeout(resolve, 850));
  await userEvent.click(approveAll(m));
  await expect.poll(() => m.approvals.length).toBe(1);
  await expect.poll(() => m.view.querySelector("[data-approve-all]")).toBeNull();
  await settled();
  expect(m.root.activeElement).toBe(m.root.querySelector("h1"));
  expect(queueReads(m)).toBe(before + 2);
});

it("with live data, an approval holds the queue's actions until the queue read again arrives", async () => {
  const m = await mount({ live: true, finishedDays: [finishedDay] });
  const before = queueReads(m);
  const queueRead = deferred<unknown>();
  m.hold("/queue", queueRead.promise);
  await press(m.view, "Approve");
  await expect.poll(() => m.commands.length).toBe(1);
  await expect.poll(() => queueReads(m)).toBe(before + 1);
  await settled();
  expect(m.view.activeElement).toBe(button(m.view, "Approve"));
  expect(approveAll(m).disabled).toBe(false);
  approveAll(m).click();
  expect(m.approvals).toEqual([]);
  button(m.view, "Decline…")!.click();
  expect(m.commands).toHaveLength(1);
  expect(m.root.querySelector("wt-dialog[open]")).toBeNull();
  queueRead.resolve({ finishedDays: [finishedDay], items: [] });
  await expect.poll(() => m.view.textContent).not.toContain(item.reason);
  await expect.poll(() => approveAll(m).disabled).toBe(false);
  await settled();
  expect(queueReads(m)).toBe(before + 1);
});

it("with live data, approved days hold Approve all until the queue read again arrives", async () => {
  const m = await mount({ live: true, items: [], finishedDays: [finishedDay] });
  const queueRead = deferred<unknown>();
  m.hold("/queue", queueRead.promise);
  await expect.poll(() => approveAll(m).disabled).toBe(false);
  await userEvent.click(approveAll(m));
  await expect.poll(() => m.approvals.length).toBe(1);
  await settled();
  expect(approveAll(m).hasAttribute("loading")).toBe(true);
  expect(m.view.activeElement).toBe(approveAll(m));
  expect(m.root.querySelector("wt-toast")?.message).toContain("Day approved: Ana Worker");
  queueRead.resolve({ finishedDays: [], items: [] });
  await expect.poll(() => m.view.querySelector("[data-approve-all]")).toBeNull();
});

it("with live data, a queue read again that fails ends the wait and says the read failed", async () => {
  const m = await mount({ live: true, items: [item, { ...item, id: "request-2" }] });
  const queueRead = deferred<unknown>();
  m.hold("/queue", queueRead.promise);
  await userEvent.click(button(m.view, "Approve")!);
  await expect.poll(() => m.commands.length).toBe(1);
  await settled();
  expect(m.view.activeElement).toBe(button(m.view, "Approve"));
  queueRead.reject(new Error("offline"));
  await expect.poll(() => m.queue.readError).not.toBe("");
  await expect.poll(() => button(m.view, "Approve")?.disabled).toBe(false);
});

it("shows why approving finished days was refused, and marks a clock-out after midnight", async () => {
  const finished: FinishedAttendanceDay = {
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
  const { el } = await mountWidget<HoursApprovalScreen>("dashboard-hours-approval-screen", {
    request,
  });
  const queue = el.shadowRoot!.querySelector("workforce-hours-approval-queue")!;
  const view = queue.shadowRoot!;
  await expect.poll(() => view.querySelector("[data-finished-days] li")).not.toBeNull();
  const row = view.querySelector("[data-finished-days] li")!;
  expect(row.querySelector(".day-facts > strong")?.textContent).toBe("former-worker");
  expect([...row.querySelectorAll(".time-range")].map((range) => range.textContent)).toEqual([
    "20:00–01:30 (+1)",
  ]);
  await userEvent.click(view.querySelector<HTMLElement>("[data-approve-all]")!);
  await expect
    .poll(
      () =>
        queue.querySelector<HTMLElementTagNameMap["wt-banner"]>('[slot="row-refusal"] > wt-banner')
          ?.message,
    )
    .toBe(codeMessage("authorization.not_permitted"));
  expect(view.querySelector("[role=alert]")).toBeNull();
  expect(submitted).toEqual([
    { days: [{ personId: "former-worker", date: "2026-10-15", digest: "E".repeat(64) }] },
  ]);
});

it("Propose opens a disagreement with the department from the new day read", async () => {
  const changes: CorrectionItem["changes"] = [
    { target: { missingKind: "in" }, at: "2026-10-14T08:00:00.000Z", offsetMinutes: 120 },
    { target: { missingKind: "out" }, at: "2026-10-14T16:00:00.000Z", offsetMinutes: 120 },
  ];
  const dispute: CorrectionItem = {
    ...item,
    changes,
    direction: "manager_proposal",
    status: "disputed",
    requestedByPersonId: "manager",
    workerVersion: { changes },
  };
  const m = await mount({ items: [dispute] });
  m.data.day = {
    ...day,
    record: { ...day.record, entries: [] },
    tipDepartments: [
      { id: "bar", name: "Bar" },
      { id: "deli", name: "Deli" },
    ],
    tipShifts: [],
    items: [{ ...dispute, proposedTips: [[{ at: 0, departments: ["bar"] }]] }],
  };
  expect(button(m.view, "Propose other hours to Ana…")?.getAttribute("aria-label")).toBe(
    "Propose other hours to Ana: Ana Worker, Wed 14 Oct",
  );
  const editor = await openEditor(m, "Propose other hours to Ana…");
  expect(editor.shadowRoot!.querySelector("wt-combobox")?.values).toEqual(["bar"]);
});

it("shows the first approval instead of sending a second one", async () => {
  const m = await mount();
  m.data.items = [{ ...item, status: "approved", decidedBy: "Marta Ruiz" }];
  m.data.day.items = m.data.items;
  await press(m.view, "Approve");
  await expect
    .poll(() => m.root.querySelector("wt-toast")?.message)
    .toBe("Marta Ruiz already approved Ana Worker’s hours for Wed 14 Oct.");
  expect(m.commands).toHaveLength(0);
  expect(m.view.querySelector("article")).toBeNull();
});

it("shows who declined during the write and focuses the remaining Hours heading", async () => {
  const second = { ...item, id: "second" };
  const m = await mount({ items: [item, second] });
  m.refuse("attendance.state_changed");
  const first = deferred<unknown>();
  m.hold("/day?", first.promise);
  await press(m.view, "Approve");
  await expect.poll(() => m.reads.some((r) => r.path.includes("/day?"))).toBe(true);
  m.hold("/unused", first.promise);
  m.data.items = [{ ...item, status: "declined", decidedBy: "Marta Ruiz" }, second];
  m.data.day.items = m.data.items;
  first.resolve(day);
  await expect.poll(() => rowMessage(m)).toContain("Marta Ruiz already declined Ana Worker");
  expect(m.queue.querySelector("wt-banner")?.tone).toBe("warning");
  await expect.poll(() => m.view.activeElement?.id).toBe("asked");
  expect(m.view.querySelectorAll("article")).toHaveLength(1);
});

const dispute: CorrectionItem = {
  ...item,
  direction: "manager_proposal",
  status: "disputed",
  requestedByPersonId: "manager",
  comparison,
  workerVersion: { changes: item.changes },
};
it.each(["Keep as clocked, 10:00–18:00", "Take Ana’s hours, 10:00–18:30"])(
  "reports an earlier Keep as clocked after %s",
  async (label) => {
    const m = await mount({ items: [dispute] });
    m.data.items = [{ ...dispute, status: "kept", decidedBy: "Marta Ruiz" }];
    m.data.day.items = m.data.items;
    await press(m.view, label);
    const text = () =>
      label.startsWith("Keep") ? m.root.querySelector("wt-toast")?.message : rowMessage(m);
    await expect.poll(text).toContain("Hours kept as clocked by Marta Ruiz.");
  },
);

it.each([true, false])("compares the disputed times including breaks (match %s)", async (match) => {
  const times = [
    { kind: "in", at: "2026-10-14T08:00:00Z", offsetMinutes: 120, automatic: false },
    { kind: "break_start", at: "2026-10-14T11:00:00Z", offsetMinutes: 120, automatic: false },
    { kind: "break_end", at: "2026-10-14T11:30:00Z", offsetMinutes: 120, automatic: false },
    { kind: "out", at: "2026-10-14T16:30:00Z", offsetMinutes: 120, automatic: false },
  ] satisfies NonNullable<CorrectionItem["decidedTimes"]>;
  const hours = { times, minutes: [480] };
  const withBreak = { ...dispute, comparison: { ...comparison, worker: hours } };
  const m = await mount({ items: [withBreak] });
  m.data.items = [
    {
      ...withBreak,
      status: "settled",
      decidedBy: "Marta Ruiz",
      decidedTimes: match
        ? times
        : times.map((time) =>
            time.kind === "break_end" ? { ...time, at: "2026-10-14T11:45:00Z" } : time,
          ),
    },
  ];
  m.data.day.items = m.data.items;
  await press(m.view, "Take Ana’s hours, 10:00–18:30");
  if (match)
    await expect.poll(() => m.root.querySelector("wt-toast")?.message).toContain("Marta Ruiz");
  else {
    await expect.poll(() => rowMessage(m)).toContain("Marta Ruiz");
    await expect.poll(() => m.root.activeElement?.localName).toBe("h1");
  }
});

it.each([true, false])("reviews a flagged day before approval, own day %s", async (own) => {
  atApprovalList();
  const { personId, date, digest } = finishedDay;
  const m = await mount({
    own,
    admin: true,
    items: [],
    finishedDays: [
      {
        ...finishedDay,
        reviewDifferenceMinutes: 60,
        reviewShifts: [
          {
            startedAt: finishedDay.times[0]!.at,
            endedAt: finishedDay.times[1]!.at,
            plannedMinutes: 420,
            clockedMinutes: 480,
            differences: [{ kind: "longer", minutes: 60 }],
          },
        ],
      },
    ],
  });
  m.data.day = { ...m.data.day, items: [], approval: { status: "pending", digest } };
  await userEvent.click(m.view.querySelector<HTMLElement>("[data-edit-day]")!);
  const review = () => m.root.querySelector("workforce-hours-day-dialog");
  await expect.poll(() => review()?.open).toBe(true);
  expect(location.pathname).toBe("/approvals/person/worker/day/2026-10-14");
  const actions = review()!.shadowRoot!;
  expect(actions.querySelector('.time-row wt-lozenge[tone="warning"]')?.textContent?.trim()).toBe(
    "1 h longer than the rota",
  );
  expect(!!button(actions, "Edit")).toBe(!own);
  await press(actions, "Approve");
  await expect
    .poll(() => m.approvals)
    .toEqual([{ days: [{ personId, date, digest, openedDay: true }] }]);
  await expect.poll(() => location.pathname).toBe("/approvals");
  expect(review()).toBeNull();
});

it("explains why a batch failed when the rota changed", async () => {
  const m = await mount({ items: [], finishedDays: [finishedDay] });
  m.refuse("attendance.state_changed", "individual_review");
  m.data.finishedDays = [{ ...finishedDay, reviewDifferenceMinutes: -60 }];
  await userEvent.click(approveAll(m));
  await expect.poll(() => rowMessage(m)).toBe("A day now needs individual approval.");
  await expect.poll(() => approveAll(m)).toBeNull();
  expect(m.view.querySelector("[data-edit-day]")).not.toBeNull();
});

it.each(["offline", "edit", "approve", "failure", "changed", "stale"])(
  "individual review window: %s",
  async (action) => {
    atApprovalList();
    const m = await mount({
      live: true,
      items: [],
      finishedDays: [{ ...finishedDay, reviewDifferenceMinutes: 60 }],
    });
    m.data.day = {
      ...m.data.day,
      items: [],
      approval: {
        status: "pending",
        digest: action === "stale" ? "C".repeat(64) : finishedDay.digest,
      },
    };
    const row = m.view.querySelector<HTMLElement>("[data-edit-day]")!;
    await userEvent.click(row);
    const review = () => m.root.querySelector("workforce-hours-day-dialog");
    if (action === "stale") {
      await expect.poll(() => rowMessage(m)).toBeTruthy();
      expect(review()).toBeNull();
      return;
    }
    await expect.poll(() => review()?.open).toBe(true);
    const actions = review()!.shadowRoot!;
    if (action === "offline") {
      m.failLookups();
      m.liveData!.invalidate([{ type: "persons" }]);
      await expect.poll(() => m.queue.readError).not.toBe("");
      await expect.poll(() => button(actions, "Approve")?.disabled).toBe(true);
    } else if (action === "edit") {
      await press(actions, "Edit");
      await expect
        .poll(() => m.root.querySelector("workforce-attendance-correction-dialog")?.open)
        .toBe(true);
      await userEvent.keyboard("{Escape}");
      await expect.poll(() => m.view.activeElement).toBe(row);
    } else if (action === "changed") {
      m.refuse("attendance.state_changed");
      await press(actions, "Approve");
      await expect.poll(review).toBeNull();
      await expect.poll(() => m.view.activeElement === row).toBe(true);
    } else if (action === "failure") {
      m.refuse("server.internal");
      await press(actions, "Approve");
      await expect
        .poll(() => review()?.manager?.refusal)
        .toBe("Request unsuccessful, please try again.");
      expect.soft(rowMessage(m)).toBe("");
      await press(actions, "Edit");
      const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
      await expect.poll(() => editor.open).toBe(true);
      expect(editor.error).toBe("");
    } else {
      const sent = deferred<unknown>();
      m.hold("approve", sent.promise);
      await press(actions, "Approve");
      await expect
        .poll(() => actions.querySelector("wt-button[data-approve-day]")?.hasAttribute("loading"))
        .toBe(true);
      sent.resolve(null);
      await expect.poll(() => m.view.querySelector("[data-edit-day]")).toBeNull();
      await expect.poll(() => m.root.activeElement?.localName).toBe("h1");
    }
  },
);

it.each([true, false])(
  "shows the shortfall and matched rota on a saved flagged day, zero %s",
  async (zero) => {
    atApprovalList();
    const rota = {
      startsAt: "2026-10-15T00:00:00Z",
      endsAt: "2026-10-15T08:00:00Z",
      startsOffsetMinutes: 0,
      endsOffsetMinutes: 0,
    };
    history.replaceState(null, "", "/approvals/person/worker/day/2026-10-14");
    const list = deferred<void>();
    const m = await mount({
      firstQueue: list.promise,
      own: zero,
      admin: true,
      items: [],
      finishedDays: [
        {
          ...finishedDay,
          workedMinutes: zero ? 0 : 120,
          reviewDifferenceMinutes: zero ? -480 : -90,
          reviewShifts: [
            {
              rota,
              startedAt: finishedDay.times[0]!.at,
              endedAt: "2026-10-15T06:30:00Z",
              plannedMinutes: 480,
              clockedMinutes: zero ? 480 : 390,
              differences: zero ? [] : [{ kind: "early", minutes: 90 }],
            },
          ],
        },
      ],
    });
    m.data.day = {
      ...m.data.day,
      items: [],
      rotaShifts: [],
      approval: { status: "pending", digest: finishedDay.digest },
    };
    await expect.poll(() => m.queue.lookups).toBeTruthy();
    expect(m.reads.some((r) => r.path.includes("/day?"))).toBe(false);
    list.resolve();
    const review = () => m.root.querySelector("workforce-hours-day-dialog");
    await expect.poll(() => review()?.open).toBe(true);
    const root = review()!.shadowRoot!;
    expect
      .soft(root.querySelector('[slot="breakdown"] wt-lozenge')?.textContent)
      .toContain(zero ? "8 h shorter" : "1 h 30 min shorter");
    expect.soft(review()!.view?.rotaShifts).toEqual([rota]);
    history.pushState(null, "", "/approvals");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await expect.poll(review).toBeNull();
  },
);
