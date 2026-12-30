import { afterEach, describe, expect, it } from "vitest";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import {
  attendanceItem,
  attendancePrompt,
  attendanceRotaPrompt,
  attendanceTillUsePrompt,
} from "../../test/attendance-questions.js";
import { dayRequest, hoursDay } from "../../test/hours-view-fixtures.js";
import type { AttendancePrompt } from "../attendance-contract.js";
import { HoursDayDialog } from "./hours-day-dialog.js";

afterEach(cleanup);

const tillUse = attendanceTillUsePrompt();
const automaticOut = attendancePrompt({
  businessDay: tillUse.businessDay,
  day: tillUse.day,
  timeZone: tillUse.timeZone,
  history: tillUse.history,
});
const rota = attendanceRotaPrompt();
/** A manager's proposal that only adds a time: a row with no visible label. */
const addedTime = attendanceItem({
  date: tillUse.businessDay!,
  changes: [
    { target: { missingKind: "break_start" }, at: "2026-11-26T18:00:00.000Z", offsetMinutes: 60 },
  ],
});
const proposal = attendancePrompt({
  id: addedTime.id,
  questionId: null,
  itemId: addedTime.id,
  kind: "proposal",
  businessDay: null,
  day: null,
  automaticEntryId: null,
  timeZone: tillUse.timeZone,
  history: addedTime.history,
});
const promptsFor: Record<string, AttendancePrompt[]> = {
  questions: [tillUse, automaticOut],
  rota: [rota],
  proposal: [proposal],
};

describe.each(["light", "dark"] as const)("chosen attendance day in %s", (theme) => {
  it.each(["en-GB", "es-ES"])(
    "effective, empty, pending, disputed, questions, rota-only, proposal, loading and refused in %s",
    async (locale) => {
      for (const state of [
        "effective",
        "empty",
        "pending",
        "disputed",
        "questions",
        "rota",
        "proposal",
        "loading",
        "refused",
      ]) {
        const view = hoursDay();
        if (state === "effective") view.record.entries[0]!.confirmedByWorker = true;
        else view.record.entries = [];
        if (state === "pending") view.items = [dayRequest({ status: "waiting-manager" })];
        if (state === "disputed") view.items = [dayRequest({ status: "disputed" })];
        if (state === "rota") view.date = rota.businessDay!;
        if (state === "proposal") view.items = [addedTime];
        if (state === "questions" || state === "proposal") {
          const row = hoursDay().record.entries[0]!;
          view.date = tillUse.businessDay!;
          view.record.entries = tillUse.history.map((entry) => ({
            ...row,
            entry,
            author:
              entry.extension?.authorKind === "automatic"
                ? row.author
                : { kind: "worker" as const, personId: "worker" },
          }));
        }
        const el = (await mountThemed(
          "<workforce-hours-day-dialog></workforce-hours-day-dialog>",
          theme,
        )) as HoursDayDialog;
        Object.assign(el, {
          open: true,
          view: state === "loading" || state === "refused" ? null : view,
          date: view.date,
          reading: state === "loading",
          error: state === "refused" ? "Hours could not be read" : "",
          prompts: promptsFor[state] ?? [],
          locale,
        });
        await el.updateComplete;
        await el.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
        expect(el.shadowRoot!.querySelector("[data-close]")).not.toBeNull();
        if (state in promptsFor)
          expect(el.shadowRoot!.querySelectorAll("[data-prompt]")).toHaveLength(
            promptsFor[state]!.length,
          );
        await expectNoA11yViolations(host);
        host.remove();
      }
    },
  );
});

it.each(["light", "dark"] as const)(
  "names the manager dialog for the selected worker in %s",
  async (theme) => {
    const el = (await mountThemed(
      "<workforce-hours-day-dialog></workforce-hours-day-dialog>",
      theme,
    )) as HoursDayDialog;
    const view = hoursDay();
    Object.assign(el, {
      open: true,
      dashboard: true,
      date: view.date,
      view,
      manager: { name: "Marta Ruiz", shifts: [] },
    });
    await el.updateComplete;
    const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
    await dialog.updateComplete;
    expect(dialog.ariaLabel).toBe("Marta Ruiz · Wed 14 Oct");
    await expectNoA11yViolations(host);
  },
);
