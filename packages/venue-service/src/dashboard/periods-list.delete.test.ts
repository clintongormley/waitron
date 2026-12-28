import { afterEach, beforeEach, expect, it, onTestFinished } from "vitest";
import { LitElement, html } from "lit";
import { page } from "vitest/browser";
import { LiveData, setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { applyTokens, LeaveController, type WtDataTable } from "@waitron/ui";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import { OpeningHoursApi, type PeriodDeleteImpact } from "./opening-hours-client.js";
import type { PeriodDeleteDialog } from "./period-delete-dialog.js";
import type { PeriodDialog } from "./period-dialog.js";
import type { PeriodRow, PeriodsList } from "./periods-list.js";
import {
  clockChangeConflict,
  clockChangeConflictSentence,
} from "../testing/clock-change-conflict.js";
const restaurantTab = "/venue-operations/department/restaurant/view/periods";

import "./periods-list.js";

const hosts: HTMLElement[] = [];
beforeEach(() => setLocale("en"));
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
  setLocale("en");
});

type Period = OpeningHoursModel["departments"][number]["periods"][number];
const lunch = (): Period => ({
  id: "p1",
  name: "Lunch",
  colour: "green",
  menuId: "lunch",
  staffMenuIds: [],
  floorPlanSetId: null,
});
const dinner = (): Period => ({ ...lunch(), id: "p2", name: "Dinner", colour: "red" });

function model(periods: Period[] = [lunch()]): OpeningHoursModel {
  return {
    businessDayClock: { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] },
    clockRevision: 0,
    currentBusinessDay: "2026-10-12",
    pending: null,
    timeZone: "Europe/Madrid",
    clockReadable: true,
    dayCutover: "06:00",
    menus: [{ id: "lunch", name: "Lunch menu", active: true, includes: [] }],
    seasons: [{ id: "winter", name: "Winter", startsOn: "12-01", colour: "blue" }],
    currentSeasonId: "winter",
    departments: [
      {
        id: "restaurant",
        name: "Restaurant",
        active: true,
        runningPeriodId: null,
        zones: [],
        periods,
        seasonWeeks: [],
      },
    ],
  };
}
function impactOf(overrides: Partial<PeriodDeleteImpact> = {}): PeriodDeleteImpact {
  return {
    seasons: [],
    specialDays: 0,
    routing: { stations: [], noPreparation: false },
    replacements: [],
    clockRevision: 0,
    ...overrides,
  };
}

const PAINTED_IN = "/management-api/venue-service/menu-periods/painted-in";
const isImpactRead = (path: string, method: string) =>
  method === "GET" && path.endsWith("/delete-impact");

/** Answers the list's reads from `data`, each impact read from `impact`, and every write with `write`. */
function fake(options: {
  data?: () => OpeningHoursModel;
  impact?: (path: string) => unknown;
  write?: (path: string, method: string, body: unknown) => unknown;
  /** Answers Painted in this many milliseconds late, in a later turn than the list's own read. */
  paintedInDelay?: number;
  /** Answers the list's own read this many milliseconds late, after Painted in. */
  dataDelay?: () => number;
}): DashboardRequest {
  return (async (path, method, body) => {
    if (method === "GET" && path === PAINTED_IN) {
      if (options.paintedInDelay)
        await new Promise((done) => setTimeout(done, options.paintedInDelay));
      return [];
    }
    if (isImpactRead(path, method))
      return structuredClone(await (options.impact ?? impactOf)(path));
    if (method === "GET") {
      const delay = options.dataDelay?.();
      if (delay) await new Promise((done) => setTimeout(done, delay));
      return structuredClone((options.data ?? model)());
    }
    return options.write?.(path, method, body);
  }) as DashboardRequest;
}

async function mount(
  request: DashboardRequest = fake({}),
  into: HTMLElement = document.body,
  liveData?: LiveData,
) {
  const el = document.createElement("periods-list") as PeriodsList;
  el.departmentId = "restaurant";
  el.api = new OpeningHoursApi(request, liveData);
  applyTokens(el);
  if (into === document.body) hosts.push(el);
  into.append(el);
  await expect.poll(() => table(el)).not.toBeNull();
  await expect.poll(() => table(el)!.loading).toBe(false);
  await table(el)!.updateComplete;
  return el;
}
function table(el: PeriodsList) {
  return el.shadowRoot!.querySelector<WtDataTable<PeriodRow>>("wt-data-table");
}

/** Every failed-load panel a person can see, on the page or in its table. */
function failedPanels(el: PeriodsList) {
  return [el.shadowRoot!, table(el)?.shadowRoot]
    .flatMap((root) => [...(root?.querySelectorAll("[data-first-read-failed]") ?? [])])
    .filter((panel) => panel.checkVisibility());
}
const failedWords = (el: PeriodsList) =>
  failedPanels(el).map((panel) => panel.querySelector("[role=alert]")!.textContent!.trim());
function rowButton(el: PeriodsList, test: "edit-period" | "delete-period", id = "p1") {
  const row = table(el)!.shadowRoot!.querySelector(`tr[data-row-key="period:${id}"]`);
  const button = row?.querySelector<HTMLElement>(
    test === "edit-period" ? "a.row-activate" : `[data-test=${test}]`,
  );
  expect(button, `${test} on ${id}`).not.toBeNull();
  return button!;
}
const deleteDialog = (el: PeriodsList) =>
  el.shadowRoot!.querySelector<PeriodDeleteDialog>("period-delete-dialog");
const periodDialog = (el: PeriodsList) =>
  el.shadowRoot!.querySelector<PeriodDialog>("period-dialog");
async function removePeriod(el: PeriodsList, id = "p1") {
  await table(el)!.updateComplete;
  rowButton(el, "delete-period", id).click();
  await el.updateComplete;
  const dialog = deleteDialog(el);
  expect(dialog, "delete asks for confirmation").not.toBeNull();
  await dialog!.updateComplete;
  return dialog!;
}
const sharedRoot = (dialog: PeriodDeleteDialog) =>
  dialog.shadowRoot!.querySelector("wt-delete-dialog")!.shadowRoot!;
const confirm = (dialog: PeriodDeleteDialog) =>
  sharedRoot(dialog).querySelector<HTMLElementTagNameMap["wt-button"]>(
    "[data-test=delete-confirm]",
  )!;
const cancel = (dialog: PeriodDeleteDialog) =>
  sharedRoot(dialog).querySelector<HTMLElementTagNameMap["wt-button"]>(
    "[data-test=delete-cancel]",
  )!;
const retry = (dialog: PeriodDeleteDialog) =>
  sharedRoot(dialog).querySelector<HTMLElement>("[data-first-read-retry]");
const heading = (dialog: PeriodDeleteDialog) =>
  sharedRoot(dialog).querySelector("wt-modal")?.heading;
const body = (dialog: PeriodDeleteDialog) =>
  (dialog.shadowRoot!.querySelector("[data-test=body]")?.textContent ?? "")
    .replace(/\s+/g, " ")
    .trim();
const bottom = (dialog: PeriodDeleteDialog) =>
  sharedRoot(dialog).querySelector("wt-form-actions")?.error ?? "";
async function impactShown(dialog: PeriodDeleteDialog) {
  await expect.poll(() => body(dialog)).not.toBe("");
}
async function chooseClose(dialog: PeriodDeleteDialog) {
  dialog.shadowRoot!.querySelector<HTMLInputElement>("#close-hours")!.click();
  await dialog.updateComplete;
}
async function choose(dialog: PeriodDeleteDialog, value: string) {
  dialog
    .shadowRoot!.querySelector("wt-combobox[name=replacementPeriodId]")!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
    );
  await dialog.updateComplete;
}
const DELETE_P1 = "/management-api/venue-service/menu-periods/p1/delete";

it("asks before deleting, reads the impact, sends the delete with no replacement and the revision the impact was read under, and refreshes after it", async () => {
  const writes: unknown[] = [];
  const impactReads: string[] = [];
  const data = model();
  data.clockRevision = 3;
  const el = await mount(
    fake({
      data: () => data,
      impact: (path) => {
        impactReads.push(path);
        return impactOf({ clockRevision: 5 });
      },
      write: (path, method, sent) => {
        writes.push({ path, method, body: sent });
        data.departments[0]!.periods = [];
      },
    }),
  );
  const dialog = await removePeriod(el);
  expect(heading(dialog)).toBe("Delete Lunch?");
  await impactShown(dialog);
  expect(impactReads).toEqual(["/management-api/venue-service/menu-periods/p1/delete-impact"]);
  expect(writes).toEqual([]);
  expect(body(dialog)).not.toContain("routing");
  confirm(dialog).click();
  await expect
    .poll(() => writes)
    .toEqual([
      {
        path: DELETE_P1,
        method: "POST",
        body: { replacementPeriodId: null, expectedClockRevision: 5 },
      },
    ]);
  await expect.poll(() => deleteDialog(el)).toBeNull();
  await expect.poll(() => table(el)!.rows.length).toBe(0);
});

it("a replacement chosen is sent, and the dialog says the routing lines go", async () => {
  const writes: unknown[] = [];
  const el = await mount(
    fake({
      data: () => model([lunch(), dinner()]),
      impact: () =>
        impactOf({
          seasons: ["Winter"],
          routing: { stations: ["Kitchen"], noPreparation: false },
          replacements: [{ id: "p2", name: "Dinner" }],
        }),
      write: (path, method, sent) => {
        writes.push({ path, method, body: sent });
      },
    }),
  );
  const dialog = await removePeriod(el);
  await impactShown(dialog);
  expect(confirm(dialog).disabled).toBe(true);
  expect(body(dialog)).toContain("Its prep-station routing (Kitchen) is removed either way.");
  await choose(dialog, "p2");
  expect(body(dialog)).toContain("Dinner’s menus and last orders apply then instead.");
  expect(body(dialog)).toContain("Its prep-station routing (Kitchen) is removed either way.");
  confirm(dialog).click();
  await expect
    .poll(() => writes)
    .toEqual([
      {
        path: DELETE_P1,
        method: "POST",
        body: { replacementPeriodId: "p2", expectedClockRevision: 0 },
      },
    ]);
  await expect.poll(() => deleteDialog(el)).toBeNull();
});

it("shows the routing targets from the impact, keeps them current, and deletes on confirming", async () => {
  const writes: unknown[] = [];
  let routing = { stations: ["Kitchen", "Bar"], noPreparation: true };
  const el = await mount(
    fake({
      impact: () => impactOf({ routing }),
      write: (path, method, sent) => {
        writes.push({ path, method, body: sent });
      },
    }),
  );
  const dialog = await removePeriod(el);
  expect(heading(dialog)).toBe("Delete Lunch?");
  await impactShown(dialog);
  expect(body(dialog)).toContain(
    "Its prep-station routing (Bar, Kitchen and No preparation) is removed.",
  );

  routing = { stations: ["Pass"], noPreparation: false };
  el.api.rereadWatches();
  await expect.poll(() => body(dialog)).toContain("Its prep-station routing (Pass) is removed.");

  confirm(dialog).click();
  await expect
    .poll(() => writes)
    .toEqual([
      {
        path: DELETE_P1,
        method: "POST",
        body: { replacementPeriodId: null, expectedClockRevision: 0 },
      },
    ]);
  await expect.poll(() => deleteDialog(el)).toBeNull();
});

it("ignores an impact read that answers after a newer one, and keeps the shown impact until the new one answers", async () => {
  const answers: ((impact: PeriodDeleteImpact) => void)[] = [];
  let paintedReads = 0;
  const request = fake({
    impact: () =>
      new Promise<PeriodDeleteImpact>((done) => {
        answers.push(done);
      }),
    paintedInDelay: 20,
  });
  const el = await mount((async (path, method, body, options) => {
    const answer = await request(path, method, body, options);
    if (path === PAINTED_IN) paintedReads++;
    return answer;
  }) as DashboardRequest);
  // Where periods are painted, once read, reads the impact again.
  await expect.poll(() => paintedReads).toBe(1);
  const dialog = await removePeriod(el);
  await expect.poll(() => answers.length).toBe(1);
  answers[0]!(impactOf({ seasons: ["Winter"] }));
  await impactShown(dialog);
  expect(body(dialog)).toContain("in Winter.");
  el.api.rereadWatches();
  await expect.poll(() => answers.length).toBe(3);
  el.api.rereadWatches();
  await expect.poll(() => answers.length).toBe(5);
  await dialog.updateComplete;
  expect(body(dialog)).toContain("in Winter.");
  answers[4]!(impactOf({ seasons: ["Winter", "Spring", "Summer"] }));
  await expect.poll(() => body(dialog)).toContain("in Winter, Spring and Summer.");
  for (const answer of answers.slice(1, 4)) answer(impactOf({ seasons: ["Winter", "Spring"] }));
  await new Promise((done) => setTimeout(done, 0));
  await dialog.updateComplete;
  expect(body(dialog)).toContain("in Winter, Spring and Summer.");
});

it("a failed impact read shows Retry, and Retry reads it again; a failed re-read keeps the shown impact and offers Retry", async () => {
  let fail = true;
  let reads = 0;
  const el = await mount(
    fake({
      impact: () => {
        reads++;
        if (fail) throw new Error("offline");
        return impactOf({ specialDays: reads });
      },
    }),
  );
  const dialog = await removePeriod(el);
  await expect
    .poll(() =>
      sharedRoot(dialog).querySelector('.first-read-notice [role="alert"]')?.textContent?.trim(),
    )
    .toBe("What deleting it changes could not be read.");
  expect(confirm(dialog).disabled).toBe(true);
  fail = false;
  retry(dialog)!.click();
  await impactShown(dialog);
  expect(reads).toBe(2);
  expect(body(dialog)).toContain("on 2 special days.");
  expect(bottom(dialog)).toBe("");
  expect(retry(dialog)).toBeNull();

  fail = true;
  el.api.rereadWatches();
  await expect
    .poll(() =>
      sharedRoot(dialog).querySelector('.first-read-notice [role="alert"]')?.textContent?.trim(),
    )
    .toBe("What deleting it changes could not be read.");
  expect(body(dialog)).toContain("on 2 special days.");
  expect(confirm(dialog).disabled).toBe(false);
  fail = false;
  const before = reads;
  retry(dialog)!.click();
  await expect.poll(() => bottom(dialog)).toBe("");
  expect(reads).toBe(before + 1);
  expect(body(dialog)).toContain(`on ${before + 1} special days.`);
});

it("a failed then recovered list read leaves the delete dialog's refusal in place", async () => {
  let data = model();
  let failRead = false;
  const el = await mount(
    fake({
      data: () => {
        if (failRead) throw new Error("offline");
        return data;
      },
      write: () => {
        throw { code: "hours.clock_changed" };
      },
    }),
  );
  const dialog = await removePeriod(el);
  await impactShown(dialog);
  confirm(dialog).click();
  await expect
    .poll(() => bottom(dialog))
    .toBe("The business-day start changed. Check what deleting it changes, then delete it again.");
  failRead = true;
  el.api.rereadWatches();
  await expect.poll(() => failedWords(el)).toEqual(["Periods could not be loaded."]);
  expect(bottom(dialog)).toBe(
    "The business-day start changed. Check what deleting it changes, then delete it again.",
  );
  failRead = false;
  data = model([{ ...lunch(), name: "Renamed lunch" }]);
  el.api.rereadWatches();
  await expect.poll(() => table(el)!.rows[0]?.name).toBe("Renamed lunch");
  expect(failedWords(el)).toEqual([]);
  await dialog.updateComplete;
  expect(deleteDialog(el)).toBe(dialog);
  expect(heading(dialog)).toBe("Delete Renamed lunch?");
  expect(bottom(dialog)).toBe(
    "The business-day start changed. Check what deleting it changes, then delete it again.",
  );
});

/** Every failed-load panel drawn: on the page, in its table and in the delete window. */
function drawnPanels(el: PeriodsList) {
  const dialog = deleteDialog(el);
  const inWindow = dialog
    ? [...sharedRoot(dialog).querySelectorAll("[data-first-read-failed]")].filter((panel) =>
        panel.checkVisibility(),
      )
    : [];
  const words = (panel: Element) => panel.querySelector("[role=alert]")!.textContent!.trim();
  return [
    ...failedPanels(el).map((panel) => `page: ${words(panel)}`),
    ...inWindow.map((panel) => `window: ${words(panel)}`),
  ];
}
/** A screen whose list read cannot reach the box; each case sets whether the delete window's can. */
async function unreachableBox() {
  const reach = { list: true, impact: true };
  const gone = { code: "connection.failed" };
  const el = await mount(
    fake({
      data: () => {
        if (!reach.list) throw gone;
        return model();
      },
      impact: () => {
        if (!reach.impact) throw gone;
        return impactOf();
      },
    }),
  );
  reach.list = false;
  el.api.rereadWatches();
  await expect.poll(() => drawnPanels(el)).toEqual(["page: Can't reach the box."]);
  return { el, reach };
}

it("shows the delete window's failed read alone, and the page's panel again once the window closes", async () => {
  const { el, reach } = await unreachableBox();
  reach.impact = false;
  const dialog = await removePeriod(el);
  await expect.poll(() => drawnPanels(el)).toEqual(["window: Can't reach the box."]);
  cancel(dialog).click();
  await expect.poll(() => deleteDialog(el)).toBeNull();
  expect(drawnPanels(el)).toEqual(["page: Can't reach the box."]);
});

it("shows the page's panel behind the delete window while the window's own read has not failed", async () => {
  const { el, reach } = await unreachableBox();
  reach.impact = false;
  const dialog = await removePeriod(el);
  await expect.poll(() => drawnPanels(el)).toEqual(["window: Can't reach the box."]);
  reach.impact = true;
  retry(dialog)!.click();
  await impactShown(dialog);
  await expect.poll(() => drawnPanels(el)).toEqual(["page: Can't reach the box."]);
  expect(deleteDialog(el)).toBe(dialog);
});

it("shows the page's panel when the screen turns read-only and the delete window, whose read failed, goes", async () => {
  const { el, reach } = await unreachableBox();
  reach.impact = false;
  await removePeriod(el);
  await expect.poll(() => drawnPanels(el)).toEqual(["window: Can't reach the box."]);
  el.readOnly = true;
  await el.updateComplete;
  expect(deleteDialog(el)).toBeNull();
  expect(drawnPanels(el)).toEqual(["page: Can't reach the box."]);
});

it("a failed re-read after a refused delete keeps the refusal at the bottom, the impact and Delete, and offers Try again", async () => {
  let failImpact = false;
  const el = await mount(
    fake({
      impact: () => {
        if (failImpact) throw new Error("offline");
        return impactOf({ seasons: ["Winter", "Spring"] });
      },
      write: () => {
        throw clockChangeConflict;
      },
    }),
  );
  const dialog = await removePeriod(el);
  await impactShown(dialog);
  confirm(dialog).click();
  const conflict = clockChangeConflictSentence;
  await expect.poll(() => bottom(dialog)).toBe(conflict);
  failImpact = true;
  el.api.rereadWatches();
  await expect.poll(() => retry(dialog)).not.toBeNull();
  expect(bottom(dialog)).toBe(conflict);
  expect(body(dialog)).toContain("in Winter and Spring.");
  expect(confirm(dialog).disabled).toBe(false);
});

/** A screen whose delete is refused unless it sends `server.revision`, and whose impact reads
 *  answer with that revision, or are held in `answers` while `server.hold` is set. */
async function clockScreen(server: { revision: number; hold: boolean; failImpact?: boolean }) {
  const sent: unknown[] = [];
  const answers: ((impact: PeriodDeleteImpact) => void)[] = [];
  const shown = () =>
    impactOf({
      seasons: ["Winter"],
      replacements: [{ id: "p2", name: "Dinner" }],
      clockRevision: server.revision,
    });
  const el = await mount(
    fake({
      data: () => model([lunch(), dinner()]),
      impact: () => {
        if (server.failImpact) throw new Error("offline");
        return server.hold
          ? new Promise<PeriodDeleteImpact>((done) => {
              answers.push(done);
            })
          : shown();
      },
      write: (_path, _method, body) => {
        const { expectedClockRevision, replacementPeriodId } = body as {
          expectedClockRevision: number;
          replacementPeriodId: string | null;
        };
        sent.push([expectedClockRevision, replacementPeriodId]);
        if (expectedClockRevision !== server.revision) throw { code: "hours.clock_changed" };
      },
    }),
  );
  const dialog = await removePeriod(el);
  await impactShown(dialog);
  return { el, dialog, sent, answers, shown };
}
const CLOCK_CHANGED =
  "The business-day start changed. Check what deleting it changes, then delete it again.";
async function waitingForImpact(dialog: PeriodDeleteDialog) {
  await expect.poll(() => bottom(dialog)).toBe(CLOCK_CHANGED);
  await expect.poll(() => confirm(dialog).loading).toBe(false);
  expect(confirm(dialog).disabled, "Delete waits for the impact").toBe(true);
  expect(confirm(dialog).variant, "and is drawn quiet").toBe("secondary");
}

it("a delete refused for a changed clock keeps Delete quiet and disabled until the impact is read again, then sends that read's revision with the replacement still chosen", async () => {
  const server = { revision: 3, hold: false };
  const { el, dialog, sent, answers, shown } = await clockScreen(server);
  await choose(dialog, "p2");
  server.revision = 4;
  server.hold = true;
  confirm(dialog).click();
  await waitingForImpact(dialog);
  expect(sent).toEqual([[3, "p2"]]);
  await expect.poll(() => answers.length).toBe(1);
  for (const press of [1, 2]) {
    confirm(dialog).click();
    confirm(dialog).shadowRoot!.querySelector("button")!.click();
    await new Promise((done) => setTimeout(done, 20));
    expect(sent, `press ${press} while the impact is read sends nothing`).toEqual([[3, "p2"]]);
  }

  answers[0]!(shown());
  await expect.poll(() => confirm(dialog).disabled).toBe(false);
  expect(confirm(dialog).variant).toBe("danger");
  expect(bottom(dialog), "the refusal stays until Delete is pressed again").toBe(CLOCK_CHANGED);
  expect(body(dialog)).toContain("Dinner’s menus and last orders apply then instead.");
  confirm(dialog).click();
  await expect
    .poll(() => sent)
    .toEqual([
      [3, "p2"],
      [4, "p2"],
    ]);
  await expect.poll(() => deleteDialog(el)).toBeNull();
});

it("a second clock change after a recovered refusal recovers the same way", async () => {
  const server = { revision: 3, hold: false };
  const { el, dialog, sent } = await clockScreen(server);
  await chooseClose(dialog);
  for (const revision of [4, 5]) {
    server.revision = revision;
    confirm(dialog).click();
    await expect.poll(() => bottom(dialog)).toBe(CLOCK_CHANGED);
    await expect.poll(() => confirm(dialog).disabled).toBe(false);
  }
  expect(sent).toEqual([
    [3, null],
    [4, null],
  ]);
  confirm(dialog).click();
  await expect
    .poll(() => sent)
    .toEqual([
      [3, null],
      [4, null],
      [5, null],
    ]);
  await expect.poll(() => deleteDialog(el)).toBeNull();
});

it("when the impact read after a changed-clock refusal fails, the dialog says so and offers Try again, which makes Delete usable with the new revision", async () => {
  const server = { revision: 3, hold: false, failImpact: false };
  const { el, dialog, sent } = await clockScreen(server);
  await chooseClose(dialog);
  server.revision = 4;
  server.failImpact = true;
  confirm(dialog).click();
  await expect
    .poll(() =>
      sharedRoot(dialog).querySelector('.first-read-notice [role="alert"]')?.textContent?.trim(),
    )
    .toBe("What deleting it changes could not be read.");
  expect(retry(dialog)).not.toBeNull();
  expect(confirm(dialog).disabled).toBe(true);
  expect(body(dialog), "the refused impact is not shown").toBe("");

  server.failImpact = false;
  retry(dialog)!.click();
  await expect.poll(() => confirm(dialog).disabled).toBe(false);
  expect(bottom(dialog)).toBe(CLOCK_CHANGED);
  expect(retry(dialog)).toBeNull();
  confirm(dialog).click();
  await expect
    .poll(() => sent)
    .toEqual([
      [3, null],
      [4, null],
    ]);
  await expect.poll(() => deleteDialog(el)).toBeNull();
});

it("an impact read already on its way when a changed-clock refusal arrives does not make Delete usable", async () => {
  const server = { revision: 3, hold: false };
  const { el, dialog, sent, answers, shown } = await clockScreen(server);
  await chooseClose(dialog);
  server.hold = true;
  el.api.rereadWatches();
  await expect.poll(() => answers.length).toBe(2);
  const before = shown();
  server.revision = 4;
  confirm(dialog).click();
  await waitingForImpact(dialog);
  await expect.poll(() => answers.length).toBe(3);
  answers[0]!(before);
  answers[1]!(before);
  await new Promise((done) => setTimeout(done, 20));
  await dialog.updateComplete;
  expect(confirm(dialog).disabled, "the older answer is ignored").toBe(true);
  answers[2]!(shown());
  await expect.poll(() => confirm(dialog).disabled).toBe(false);
  confirm(dialog).click();
  await expect
    .poll(() => sent)
    .toEqual([
      [3, null],
      [4, null],
    ]);
  await expect.poll(() => deleteDialog(el)).toBeNull();
});

it("reads the impact actively for Delete… and Retry, and passively when a live change or a changed clock reads it again", async () => {
  const reads: (string | undefined)[] = [];
  let fail = false;
  const base = fake({
    impact: () => {
      if (fail) throw new Error("offline");
      return impactOf();
    },
    write: () => {
      throw { code: "hours.clock_changed" };
    },
  });
  const el = await mount((async (path, method, body, options) => {
    if (isImpactRead(path, method)) reads.push(options?.passive ? "passive" : "active");
    return base(path, method, body, options);
  }) as DashboardRequest);
  const dialog = await removePeriod(el);
  await impactShown(dialog);
  expect(reads).toEqual(["active"]);

  el.api.rereadWatches();
  await expect.poll(() => reads).toEqual(["active", "passive", "passive"]);

  confirm(dialog).click();
  await expect.poll(() => reads).toEqual(["active", "passive", "passive", "passive"]);

  fail = true;
  el.api.rereadWatches();
  await expect.poll(() => retry(dialog)).not.toBeNull();
  fail = false;
  retry(dialog)!.click();
  await expect
    .poll(() => reads)
    .toEqual(["active", "passive", "passive", "passive", "passive", "passive", "active"]);
});

it("refreshes deletion counts when a later Painted in answer follows an earlier impact", async () => {
  let holdPainted = false;
  let releasePainted!: () => void;
  let specialDays = 0;
  const base = fake({ impact: () => impactOf({ specialDays }) });
  const request = (async (path, method, data, options) => {
    if (path === PAINTED_IN && holdPainted) {
      await new Promise<void>((done) => {
        releasePainted = done;
      });
      return [{ periodId: "p1", seasons: [{ id: "winter", name: "Winter" }], specialDays: [] }];
    }
    return base(path, method, data, options);
  }) as DashboardRequest;
  const el = await mount(request);
  const dialog = await removePeriod(el);
  await impactShown(dialog);
  holdPainted = true;
  specialDays = 1;
  el.api.rereadWatches();
  await expect.poll(() => body(dialog)).toContain("on 1 special day.");
  specialDays = 2;
  releasePainted();
  await expect
    .poll(() => table(el)!.shadowRoot!.querySelector("[data-painted-in]")?.textContent?.trim())
    .toBe("Winter");
  await expect.poll(() => body(dialog)).toContain("on 2 special days.");
});

it("with live data, reads the impact again when a day range it counts changes, and not on a change the impact does not read", async () => {
  const liveData = new LiveData();
  let reads = 0;
  const el = await mount(
    fake({
      impact: () => {
        reads++;
        return impactOf({ specialDays: reads });
      },
    }),
    document.body,
    liveData,
  );
  const dialog = await removePeriod(el);
  await impactShown(dialog);
  expect(body(dialog)).toContain("on 1 special day.");
  liveData.invalidate([{ type: "printers" }]);
  await new Promise((done) => setTimeout(done, 50));
  expect(reads).toBe(1);

  liveData.invalidate([{ type: "opening_hours" }]);
  await expect.poll(() => body(dialog)).toContain("on 3 special days.");
  expect(reads).toBe(3);
  liveData.invalidate([{ type: "routing_cell_periods" }]);
  await expect.poll(() => body(dialog)).toContain("on 4 special days.");
  expect(reads).toBe(4);
  liveData.invalidate([{ type: "kitchen_stations" }]);
  await expect.poll(() => body(dialog)).toContain("on 5 special days.");
  expect(reads).toBe(5);
});

it("with live data, an impact answer that arrives while the list is detached is shown once it is back, and Delete sends its revision", async () => {
  const liveData = new LiveData();
  const sent: unknown[] = [];
  let reads = 0;
  let currentImpact = impactOf({ clockRevision: 3 });
  let held!: (impact: PeriodDeleteImpact) => void;
  const request = fake({
    impact: () => {
      reads++;
      return reads === 3
        ? new Promise<PeriodDeleteImpact>((done) => {
            held = done;
          })
        : currentImpact;
    },
    write: (_path, _method, body) => {
      sent.push((body as { expectedClockRevision: number }).expectedClockRevision);
    },
  });
  // Another screen on the same live data keeps both queries' models while this page is detached.
  const other = new OpeningHoursApi(request, liveData);
  const stops = [
    other.watchOpeningHours(
      () => {},
      () => {},
      () => {},
    ),
    other.watchPaintedIn(
      () => {},
      () => {},
      () => {},
    ),
  ];
  onTestFinished(() => stops.forEach((stop) => stop()));
  const el = await mount(request, document.body, liveData);
  const dialog = await removePeriod(el);
  await impactShown(dialog);
  liveData.invalidate([{ type: "opening_hours" }]);
  await expect.poll(() => reads).toBe(3);
  el.remove();
  currentImpact = impactOf({ seasons: ["Winter", "Spring"], clockRevision: 4 });
  held(currentImpact);
  await new Promise((done) => setTimeout(done, 0));
  document.body.append(el);
  await expect.poll(() => body(dialog)).toContain("in Winter and Spring.");
  await new Promise((done) => setTimeout(done, 50));
  expect(reads, "both reattached watches refresh the impact").toBe(5);
  confirm(dialog).click();
  await expect.poll(() => sent).toEqual([4]);
  await expect.poll(() => deleteDialog(el)).toBeNull();
});

it("ignores a departed delete confirmation after another period's dialog opened", async () => {
  const writes: string[] = [];
  const el = await mount(
    fake({
      data: () => model([lunch(), dinner()]),
      write: (path) => {
        writes.push(path);
      },
    }),
  );
  const first = await removePeriod(el, "p1");
  await impactShown(first);
  const oldConfirm = confirm(first);
  const closed = new Promise((done) => first.addEventListener("period-delete-close", done));
  await cancel(first).updateComplete;
  cancel(first).click();
  await closed;
  await el.updateComplete;
  expect(deleteDialog(el)).toBeNull();
  const second = await removePeriod(el, "p2");
  expect(heading(second)).toBe("Delete Dinner?");
  await impactShown(second);
  oldConfirm.click();
  await el.updateComplete;
  expect(writes).toEqual([]);
  expect(deleteDialog(el)).toBe(second);
  expect(heading(second)).toBe("Delete Dinner?");
  expect(second.busy).toBe(false);
});

it("ignores a departed delete confirmation after the same period's dialog reopened", async () => {
  const writes: string[] = [];
  const el = await mount(
    fake({
      write: (path) => {
        writes.push(path);
      },
    }),
  );
  const first = await removePeriod(el);
  await impactShown(first);
  const oldConfirm = confirm(first);
  const closed = new Promise((done) => first.addEventListener("period-delete-close", done));
  await cancel(first).updateComplete;
  cancel(first).click();
  await closed;
  await el.updateComplete;
  const second = await removePeriod(el);
  expect(second).not.toBe(first);
  await impactShown(second);
  oldConfirm.click();
  await el.updateComplete;
  expect(writes).toEqual([]);
  expect(second.busy).toBe(false);
});

it.each([
  [{ code: "menu_period.not_found" }, "This period no longer exists."],
  [new Error("offline"), "Request unsuccessful, please try again."],
])("keeps a refused deletion's dialog open for retry (%j)", async (error, message) => {
  let writes = 0;
  const el = await mount(
    fake({
      write: () => {
        writes++;
        throw error;
      },
    }),
  );
  const dialog = await removePeriod(el);
  await impactShown(dialog);
  confirm(dialog).click();
  await expect.poll(() => bottom(dialog)).toBe(message);
  expect(deleteDialog(el)).toBe(dialog);
  expect(confirm(dialog).disabled).toBe(false);
  confirm(dialog).click();
  await expect.poll(() => writes).toBe(2);
});

it("cancels deletion without writing and ignores the departed cancel control", async () => {
  let writes = 0;
  const el = await mount(
    fake({
      write: () => {
        writes++;
      },
    }),
  );
  const dialog = await removePeriod(el);
  const oldCancel = cancel(dialog);
  await oldCancel.updateComplete;
  oldCancel.click();
  await expect.poll(() => deleteDialog(el)).toBeNull();
  const again = await removePeriod(el);
  oldCancel.click();
  await el.updateComplete;
  expect(deleteDialog(el)).toBe(again);
  expect(again.open).toBe(true);
  expect(writes).toBe(0);
});

it("does not show a late deletion refusal on a disconnected screen", async () => {
  let reject!: (error: unknown) => void;
  const el = await mount(
    fake({
      write: () =>
        new Promise<void>((_done, fail) => {
          reject = fail;
        }),
    }),
  );
  const dialog = await removePeriod(el);
  await impactShown(dialog);
  confirm(dialog).click();
  await expect.poll(() => reject).toBeDefined();
  el.remove();
  reject({ code: "menu_period.not_found" });
  await new Promise((done) => setTimeout(done, 0));
  await el.updateComplete;
  await dialog.updateComplete;
  expect(dialog.refusal).toBeUndefined();
  expect(bottom(dialog)).toBe("");
});

it("a model in which the period is gone closes its delete dialog", async () => {
  let data = model([lunch(), dinner()]);
  const el = await mount(fake({ data: () => data }));
  const dialog = await removePeriod(el);
  await impactShown(dialog);
  data = model([dinner()]);
  el.api.rereadWatches();
  await expect.poll(() => deleteDialog(el)).toBeNull();
  await expect.poll(() => table(el)!.rows.length).toBe(1);
});

it("blocks opening a period page while a delete dialog is open, and the other way round", async () => {
  const el = await mount(fake({ data: () => model([lunch(), dinner()]) }));
  const add = el.shadowRoot!.querySelector<HTMLElement>("[data-test=add-period]")!;
  rowButton(el, "edit-period", "p1").click();
  await el.updateComplete;
  await expect.poll(() => periodDialog(el)).not.toBeNull();
  const editor = periodDialog(el)!;
  expect(editor).not.toBeNull();
  rowButton(el, "delete-period", "p2").click();
  await el.updateComplete;
  expect(periodDialog(el)).toBe(editor);
  expect(deleteDialog(el)).toBeNull();
  editor.dispatchEvent(new CustomEvent("period-close", { bubbles: true, composed: true }));
  await expect.poll(() => periodDialog(el)).toBeNull();

  const deletion = await removePeriod(el, "p1");
  add.click();
  rowButton(el, "edit-period", "p2").click();
  rowButton(el, "delete-period", "p2").click();
  await el.updateComplete;
  expect(periodDialog(el)).toBeNull();
  expect(el.shadowRoot!.querySelectorAll("period-delete-dialog")).toHaveLength(1);
  expect(deleteDialog(el)).toBe(deletion);
  expect(deletion.period?.id).toBe("p1");
  const closed = new Promise((done) => deletion.addEventListener("period-delete-close", done));
  await cancel(deletion).updateComplete;
  cancel(deletion).click();
  await closed;
  await el.updateComplete;
  expect(deleteDialog(el)).toBeNull();

  el.remove();
  add.click();
  await el.updateComplete;
  expect(periodDialog(el)).toBeNull();
  // The back step lands late, and must not land in the next case.
  await expect.poll(() => location.pathname).toBe(restaurantTab);
});

class LeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<slot></slot
      >${this.leave.render({ heading: "Unsaved changes", message: "Discard?", keepLabel: "Keep editing", discardLabel: "Discard changes" })}`;
  }
}
customElements.define("periods-delete-leave-app", LeaveApp);
async function inLeaveApp(request: DashboardRequest = fake({})) {
  const app = document.createElement("periods-delete-leave-app") as LeaveApp;
  applyTokens(app);
  hosts.push(app);
  document.body.append(app);
  await app.updateComplete;
  const screen = await mount(request, app);
  const question = () =>
    app.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-unsaved-changes"]>(
      "wt-unsaved-changes",
    )!;
  return { app, screen, question };
}

it("an open deletion stays out of the unsaved-changes scope", async () => {
  let writes = 0;
  const { app, screen, question } = await inLeaveApp(
    fake({
      write: () => {
        writes++;
      },
    }),
  );
  const dialog = await removePeriod(screen);
  await impactShown(dialog);
  expect(app.leave.coordinator.isDirty()).toBe(false);
  const closed = new Promise((done) =>
    dialog.addEventListener("period-delete-close", done, { once: true }),
  );
  cancel(dialog).click();
  await closed;
  await screen.updateComplete;
  expect(question().open).toBe(false);
  expect(app.leave.coordinator.isDirty()).toBe(false);
  expect(writes).toBe(0);
});

it("the period page leaves deletion in its list menu", async () => {
  const { screen } = await inLeaveApp();
  rowButton(screen, "edit-period", "p1").click();
  await expect.poll(() => periodDialog(screen)).not.toBeNull();
  const editor = periodDialog(screen)!;
  await editor.updateComplete;
  expect(editor.shadowRoot!.querySelector("[data-test=delete-period]")).toBeNull();
  await editor.requestClose();
  await expect.poll(() => periodDialog(screen)).toBeNull();
  const deletion = await removePeriod(screen);
  await impactShown(deletion);
  expect(deletion.period?.id).toBe("p1");
});

it("keeps the delete dialog on a phone, with its native Confirm visible", async () => {
  const initial = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(390, 844);
    const el = await mount();
    const dialog = await removePeriod(el);
    await impactShown(dialog);
    const native = confirm(dialog).shadowRoot!.querySelector("button")!;
    const at = native.getBoundingClientRect();
    expect(at.width).toBeGreaterThan(0);
    expect(at.right).toBeLessThanOrEqual(window.innerWidth);
  } finally {
    await page.viewport(initial.width, initial.height);
  }
});

beforeEach(() => history.replaceState({}, "", restaurantTab));
