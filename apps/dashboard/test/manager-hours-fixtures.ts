import { expect } from "vitest";
import { userEvent } from "vitest/browser";
import { createRequest, LiveData } from "@waitron/dashboard-kit";
import type {
  AttendanceCommand,
  AttendanceDayView,
  AttendanceLookups,
  ManagerHours,
} from "@waitron/dashboard-modules";
import { mountWidget } from "../src/widgets/test-helpers.js";
import "../src/screens/attendance-corrections-screen.js";
import type { AttendanceCorrectionsScreen } from "../src/screens/attendance-corrections-screen.js";
import { hoursView } from "./hours-fixtures.js";
import { attendanceItem } from "./attendance-fixtures.js";

export function managerHours(): ManagerHours {
  const hours = hoursView({
    personId: "worker",
    selection: { kind: "pay-period" },
    period: { start: "2026-01-01", end: "2026-02-01" },
  });
  hours.pending.items = [
    attendanceItem({
      id: "request",
      personId: "worker",
      direction: "worker_request",
      status: "waiting-manager",
      reason: "Old pending hours",
      changes: [
        { target: { entryId: "automatic-out" }, at: "2026-01-05T18:00:00.000Z", offsetMinutes: 60 },
      ],
    }),
  ];
  return {
    selection: { kind: "pay-period" },
    period: hours.period,
    businessDay: hours.businessDay,
    asOf: hours.asOf,
    people: [
      { personId: "worker", displayName: "Ana Worker", hours },
      {
        personId: "retained",
        displayName: "Retained worker",
        hours: hoursView({
          personId: "retained",
          selection: { kind: "pay-period" },
          period: hours.period,
          workedMinutes: 0,
          days: [{ date: "2026-01-05", workedMinutes: 0, sessions: [] }],
          record: { entries: [], sessions: [], closures: [], closedPeriodImpacts: [] },
          pending: { prompts: [], items: [], automaticEntryIds: [] },
        }),
      },
    ],
  };
}
export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
export async function mountManagerHours(
  options: {
    businessDay?: string;
    live?: boolean;
    theme?: "light" | "dark";
    fail?: boolean;
    failExport?: boolean;
    held?: Promise<ManagerHours>;
    hold?: { match: string; promise: Promise<unknown> };
    exportOptions?: { available: boolean; canExportAll: boolean };
    monthClose?: ManagerHours["monthClose"];
  } = {},
) {
  const data = {
    hours: managerHours(),
    exportOptions: options.exportOptions ?? { available: false, canExportAll: false },
    lookups: {
      viewer: { personId: "manager", canSelfApprove: false },
      people: [{ personId: "worker", displayName: "Ana Worker" }],
    } satisfies AttendanceLookups,
  };
  if (options.businessDay) data.hours.businessDay = options.businessDay;
  data.hours.monthClose = options.monthClose;
  const reads: { path: string; passive: string | null }[] = [],
    commands: AttendanceCommand[] = [];
  let fail = options.fail ?? false,
    refusal = "",
    receipt: unknown = null,
    receiptFailure = false;
  let held = options.held
    ? { match: "/hours?", promise: options.held as Promise<unknown> }
    : (options.hold ?? null);
  let revision = "authoritative-day";
  const request = createRequest({
    fetchImpl: async (path, init) => {
      if (init.method === "POST") {
        const command = JSON.parse(init.body as string) as AttendanceCommand;
        commands.push(command);
        if (held?.match === "POST") await held.promise;
        if (refusal === "lost") throw new Error("lost answer");
        if (refusal) return Response.json({ error: { code: refusal } }, { status: 409 });
        return Response.json({
          commandId: command.commandId,
          entryIds: ["saved"],
          replayed: false,
        });
      }
      reads.push({ path, passive: new Headers(init.headers).get("x-waitron-live") });
      if (held && path.includes(held.match)) return Response.json(await held.promise);
      if (path.includes("/commands/")) {
        if (receiptFailure) throw new Error("receipt offline");
        return Response.json(receipt);
      }
      if (path.includes("export-options") && options.failExport) throw new Error("offline");
      if (path.includes("export-options")) return Response.json(data.exportOptions);
      if (path.includes("/export?")) return new Response("record");
      if (path.endsWith("/lookups")) return Response.json(data.lookups);
      if (fail) throw new Error("offline");
      if (path.includes("/hours?")) {
        const args = new URL(path, location.origin).searchParams;
        const selection = {
          kind: "pay-period",
          ...(args.has("date") ? { date: args.get("date")! } : {}),
        } as const;
        return Response.json({
          ...data.hours,
          people: data.hours.people.map((person) => ({
            ...person,
            hours: {
              ...person.hours,
              selection,
              period: data.hours.period,
            },
          })),
          selection,
        });
      }
      if (path.endsWith("/queue")) return Response.json({ items: [], finishedDays: [] });
      if (path.includes("/day?")) {
        const args = new URL(path, location.origin).searchParams;
        const hours = data.hours.people.find(
          (person) => person.personId === args.get("personId"),
        )!.hours;
        return Response.json({
          personId: args.get("personId")!,
          date: args.get("date")!,
          revision,
          timeZone: "Europe/Madrid",
          record: hours.record,
          items: hours.pending.items,
        } satisfies AttendanceDayView);
      }
      throw new Error(path);
    },
  });
  const liveData = options.live ? new LiveData() : undefined;
  const mounted = await mountWidget<AttendanceCorrectionsScreen>(
    "dashboard-attendance-corrections-screen",
    { request, liveData },
    options.theme,
  );
  const root = mounted.el.shadowRoot!;
  await expect.poll(() => root.querySelector('[name="attendancePerson"]')).toBeTruthy();
  return {
    ...mounted,
    root,
    data,
    commands,
    reads,
    liveData,
    fail: (value = true) => {
      fail = value;
    },
    refuse: (value: string) => {
      refusal = value;
    },
    hold: (match: string, promise: Promise<unknown>) => {
      held = { match, promise };
    },
    release: () => {
      held = null;
    },
    receipt: (value: unknown, fails = false) => {
      receipt = value;
      receiptFailure = fails;
    },
    revision: (value: string) => {
      revision = value;
    },
  };
}
export async function click(root: ParentNode, selector: string) {
  const el = root.querySelector<HTMLElement>(selector);
  expect(el, selector).toBeTruthy();
  await userEvent.click(el!);
}
export async function change(root: ParentNode, name: string, value: string) {
  const el = root.querySelector(`[name="${name}"]`);
  expect(el, name).toBeTruthy();
  el!.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
}
export async function record(root: ParentNode) {
  await expect
    .poll(() =>
      root.querySelector("workforce-hours-view")?.shadowRoot?.querySelector("[data-total]"),
    )
    .toBeTruthy();
  return root.querySelector("workforce-hours-view")!;
}
export function expectDecisionFooter(day: ParentNode, href: string) {
  const footer = day.querySelector("wt-form-actions")!;
  const labels = [...footer.querySelectorAll("wt-button")].map((button) =>
    button.textContent?.trim(),
  );
  expect(labels.sort()).toEqual(["Close", "Go to Approvals"]);
  const decision = footer.querySelector<HTMLElement>(`[href="${href}"]`)!;
  expect(decision.textContent?.trim()).toBe("Go to Approvals");
  expect(
    day.querySelector("[data-edit-day], [data-approve], [data-decline], [data-approve-day]"),
  ).toBeNull();
  return decision;
}

export async function openDay(root: ParentNode, date = "2026-01-05") {
  const view = await record(root);
  await click(view.shadowRoot!, `[data-day="${date}"]`);
  const dialog = () => root.querySelector("workforce-hours-day-dialog");
  await expect.poll(() => dialog()?.open).toBe(true);
  await dialog()!.updateComplete;
  return dialog()!.shadowRoot!;
}
