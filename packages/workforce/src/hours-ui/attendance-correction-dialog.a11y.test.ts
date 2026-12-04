import { afterEach, describe, expect, it } from "vitest";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { hoursDay } from "../../test/hours-view-fixtures.js";
import type { AttendanceCorrectionDialog } from "./attendance-correction-dialog.js";
import "./attendance-correction-dialog.js";
afterEach(cleanup);
describe.each(["light", "dark"] as const)("attendance correction in %s", (theme) => {
  it.each(["en-GB", "es-ES"])(
    "original, missing pair, disagreement, busy and refused in %s",
    async (locale) => {
      for (const props of [
        {
          initialChanges: [
            {
              target: { entryId: "original" },
              at: "2026-10-25T00:30:00.000Z",
              offsetMinutes: 120,
            },
          ],
        },
        {
          initialChanges: [
            { target: { missingKind: "in" as const }, at: "", offsetMinutes: 0 },
            { target: { missingKind: "out" as const }, at: "", offsetMinutes: 0 },
          ],
        },
        { reasonOnly: true, initialChanges: [] },
        {
          dashboard: true,
          initialChanges: [{ target: { missingKind: "out" as const }, at: "", offsetMinutes: 0 }],
        },
        { dashboard: true, workerDay: hoursDay() },
        {
          busy: true,
          initialChanges: [{ target: { missingKind: "in" as const }, at: "", offsetMinutes: 0 }],
        },
        {
          error: "The record changed. Read it again.",
          initialChanges: [
            {
              target: { entryId: "original" },
              at: "2026-10-13T15:00:00.000Z",
              offsetMinutes: 120,
            },
          ],
        },
      ]) {
        const el = (await mountThemed(
          "<workforce-attendance-correction-dialog></workforce-attendance-correction-dialog>",
          theme,
        )) as AttendanceCorrectionDialog;
        Object.assign(el, { open: true, locale, timeZone: "Europe/Madrid", ...props });
        await el.updateComplete;
        await el.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
        expect(el.shadowRoot!.querySelector("wt-textarea")).not.toBeNull();
        await expectNoA11yViolations(host);
        host.remove();
      }
    },
  );
});
