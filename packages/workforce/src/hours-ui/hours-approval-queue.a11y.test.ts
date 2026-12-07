import { afterEach, describe, it } from "vitest";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { attendanceEntry, attendanceItem } from "../../test/attendance-questions.js";
import type { HoursApprovalQueue } from "./hours-approval-queue.js";

afterEach(cleanup);

const requested = attendanceItem({
  id: "request",
  date: "2026-10-13",
  direction: "worker_request",
  status: "waiting-manager",
});
const disputed = attendanceItem({
  id: "disputed",
  date: "2026-10-13",
  status: "disputed",
  workerVersion: { changes: requested.changes },
  responseEntryIds: ["disagreed"],
  history: [
    requested.history[0]!,
    attendanceEntry({
      entryId: "disagreed",
      entryKind: "correction",
      correctionStatus: "disputed",
      correctionReason: "I closed the bar.",
    }),
  ],
});
const times = [
  { kind: "in", at: "2026-10-13T08:00:00.000Z", offsetMinutes: 120, automatic: false },
  { kind: "out", at: "2026-10-13T15:00:00.000Z", offsetMinutes: 120, automatic: true },
] as const;
const queue = {
  items: [requested, disputed],
  finishedDays: [
    {
      personId: "worker",
      date: "2026-10-13",
      digest: "A".repeat(64),
      times: [...times],
      workedMinutes: 420,
      breakMinutes: 15,
    },
    { personId: "p1", date: "2026-10-12", digest: "B".repeat(64), times: [...times] },
  ],
};
const lookups = {
  viewer: { personId: "p1", canSelfApprove: false },
  people: [
    { personId: "worker", displayName: "Javier Torres" },
    { personId: "p1", displayName: "Marta Ruiz" },
  ],
};

describe.each(["light", "dark"] as const)("To approve in %s", (theme) => {
  it.each(["en-GB", "es-ES"])(
    "reading/refused/empty/queue/awaiting an answer/uncertain in %s",
    async (language) => {
      for (const state of ["reading", "refused", "empty", "queue", "awaiting", "uncertain"]) {
        for (const dashboard of [false, true]) {
          const el = (await mountThemed(
            `<workforce-hours-approval-queue ${dashboard ? "dashboard" : ""}></workforce-hours-approval-queue>`,
            theme,
          )) as HoursApprovalQueue;
          Object.assign(el, {
            personId: "p1",
            locale: language,
            lookups,
            queue:
              state === "reading" || state === "refused"
                ? null
                : state === "empty"
                  ? { items: [], finishedDays: [] }
                  : queue,
            reading: state === "reading",
            readError: state === "refused" ? "Could not read the hours to approve." : "",
            actionError: state === "awaiting" ? "Could not confirm the change." : "",
            recovery: state === "awaiting" ? "retry" : state === "uncertain" ? "uncertain" : null,
          });
          await el.updateComplete;
          await expectNoA11yViolations(host);
          host.remove();
        }
      }
    },
  );
});
