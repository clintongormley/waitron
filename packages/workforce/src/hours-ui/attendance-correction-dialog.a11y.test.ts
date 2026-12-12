import { afterEach, describe, expect, it } from "vitest";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { fixDay } from "../../test/fix-my-hours-fixtures.js";
import { hoursDay } from "../../test/hours-view-fixtures.js";
import type { AttendanceCorrectionDialog } from "./attendance-correction-dialog.js";
import "./attendance-correction-dialog.js";
afterEach(cleanup);
function openShift() {
  const day = hoursDay();
  const row = day.record.entries[0]!;
  const entry = { ...row.entry, entryKind: "in" as const, eventAt: "2026-10-14T07:00:00.000Z" };
  day.record.entries = [{ ...row, entry }];
  return day;
}
describe.each(["light", "dark"] as const)("attendance correction in %s", (theme) => {
  it.each(["en-GB", "es-ES"])(
    "original, missing pair, disagreement, open shift, busy and refused in %s",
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
          workerDay: fixDay([
            ["in", "2026-11-26T20:00"],
            ["break_start", "2026-11-26T22:00"],
            ["break_end", "2026-11-26T22:15"],
            ["out", "2026-11-27T00:30"],
          ]),
        },
        { workerDay: fixDay([["in", "2026-11-26T17:10"]]), missingKinds: ["out" as const] },
        { dashboard: true, managerDay: { name: "Ana", view: openShift() } },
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
        if ("managerDay" in props) {
          const times =
            el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-input"]>(
              'wt-input[type="time"]',
            );
          expect([...times].map(({ value }) => value)).toEqual(["09:00", ""]);
        }
        await expectNoA11yViolations(host);
        host.remove();
      }
    },
  );
});
