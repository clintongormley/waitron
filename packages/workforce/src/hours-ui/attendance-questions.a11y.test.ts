import { afterEach, describe, expect, it } from "vitest";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import {
  attendanceInbox,
  attendanceMissingTimesPrompts,
  attendanceItem,
  attendancePrompt,
} from "../../test/attendance-questions.js";
import type { AttendanceQuestions } from "./attendance-questions.js";
import "./attendance-questions.js";
afterEach(cleanup);
describe.each(["light", "dark"] as const)("attendance questions in %s", (theme) => {
  it.each(["en-GB", "es-ES"])(
    "automatic, missing, proposal, blocked, loading and refused in %s",
    async (language) => {
      const item = attendanceItem();
      const proposal = attendancePrompt({
        kind: "proposal",
        itemId: item.id,
        history: item.history,
      });
      for (const props of [
        { inbox: attendanceInbox() },
        { inbox: attendanceInbox(attendanceMissingTimesPrompts()) },
        { inbox: attendanceInbox([proposal], [item]) },
        { inbox: attendanceInbox([proposal], [{ ...item, readyToApply: false }]) },
        { inbox: attendanceInbox([proposal], [{ ...item, status: "overtaken" as const }]) },
        { inbox: null, reading: true },
        { inbox: null, error: "Hours could not be read", canRetryRead: true },
        { inbox: attendanceInbox(), busy: true },
      ]) {
        const el = (await mountThemed(
          "<workforce-attendance-questions></workforce-attendance-questions>",
          theme,
        )) as AttendanceQuestions;
        Object.assign(el, { locale: language, ...props });
        await el.updateComplete;
        expect(el.shadowRoot!.querySelector("h1")).not.toBeNull();
        await expectNoA11yViolations(host);
        host.remove();
      }
    },
  );
});
