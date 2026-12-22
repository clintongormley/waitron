import { afterEach, describe, expect, it } from "vitest";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { hoursView, hoursWithPending } from "../../test/hours-view-fixtures.js";
import { HoursView } from "./hours-view.js";

afterEach(cleanup);

describe.each(["light", "dark"] as const)("My hours in %s", (theme) => {
  it.each(["en-GB", "es-ES"])(
    "empty/loading/refused/open/automatic/pending/frozen/disputed/self-approved in %s",
    async (language) => {
      for (const state of [
        "links",
        "disabled-links",
        "empty",
        "loading",
        "refused",
        "open",
        "automatic",
        "pending",
        "frozen",
        "disputed",
        "self-approved",
      ]) {
        const view = state === "pending" || state === "disputed" ? hoursWithPending() : hoursView();
        if (state === "empty") {
          view.days = [];
          view.record.entries = [];
          view.pending = { prompts: [], items: [], automaticEntryIds: [] };
          view.workedMinutes = 0;
        }
        if (state === "open")
          view.openShifts = [
            {
              start: { ...view.record.entries[0]!.entry, entryKind: "in" },
              breakStart: { ...view.record.entries[0]!.entry, entryKind: "break_start" },
            },
          ];
        if (state === "disputed") view.pending.items[0]!.status = "disputed";
        if (state === "self-approved") view.record.entries[0]!.selfApproved = true;
        if (state === "frozen") {
          view.payrollClosedBefore = "2026-02-01";
          view.closures = [
            {
              closureId: "closure",
              period: { start: "2026-01-01", end: "2026-02-01" },
              clock: view.clock,
              scheduledCloseAt: "2026-02-01T04:00:00Z",
              closedAt: "2026-02-01T04:00:00Z",
              closureHash: "stored",
              frozenWorkedMinutes: 480,
            },
          ];
          view.record.closedPeriodImpacts = [
            {
              closureId: "closure",
              personId: "p1",
              beforeWorkedMinutes: 480,
              afterWorkedMinutes: 540,
              deltaWorkedMinutes: 60,
            },
          ];
        }
        const el = (await mountThemed(
          "<workforce-hours-view dashboard></workforce-hours-view>",
          theme,
        )) as HoursView;
        Object.assign(el, {
          view: state === "loading" || state === "refused" ? null : view,
          reading: state === "loading",
          blocked: state === "disabled-links",
          dayHref: state.endsWith("links") ? (date: string) => `/my-hours/day/${date}` : undefined,
          error: state === "refused" ? "Check your connection and try again." : "",
          locale: language,
        });
        await el.updateComplete;
        if (state.endsWith("links")) expect(el.shadowRoot!.querySelector("a.row")).not.toBeNull();
        await expectNoA11yViolations(host);
        host.remove();
      }
    },
  );
});
