import { afterEach, describe, expect, it } from "vitest";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { attendancePrompt, attendanceTillUsePrompt } from "../../test/attendance-questions.js";
import { dayRequest, hoursDay } from "../../test/hours-view-fixtures.js";
import { HoursDayDialog } from "./hours-day-dialog.js";

afterEach(cleanup);

const tillUse = attendanceTillUsePrompt();
const automaticOut = attendancePrompt({
  businessDay: tillUse.businessDay,
  day: tillUse.day,
  timeZone: tillUse.timeZone,
  history: tillUse.history,
});

describe.each(["light", "dark"] as const)("chosen attendance day in %s", (theme) => {
  it.each(["en-GB", "es-ES"])(
    "effective, empty, pending, disputed, questions, loading and refused in %s",
    async (locale) => {
      for (const state of [
        "effective",
        "empty",
        "pending",
        "disputed",
        "questions",
        "loading",
        "refused",
      ]) {
        const view = hoursDay();
        if (state === "effective") view.record.entries[0]!.confirmedByWorker = true;
        else view.record.entries = [];
        if (state === "pending") view.items = [dayRequest({ status: "waiting-manager" })];
        if (state === "disputed") view.items = [dayRequest({ status: "disputed" })];
        if (state === "questions") {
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
          prompts: state === "questions" ? [tillUse, automaticOut] : [],
          locale,
        });
        await el.updateComplete;
        await el.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
        expect(el.shadowRoot!.querySelector("[data-close]")).not.toBeNull();
        if (state === "questions")
          expect(el.shadowRoot!.querySelectorAll("[data-prompt]")).toHaveLength(2);
        await expectNoA11yViolations(host);
        host.remove();
      }
    },
  );
});
