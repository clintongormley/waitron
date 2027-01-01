import { expect, it } from "vitest";
import { activityText } from "./activity-log-text.js";

const entry = {
  id: "event",
  at: new Date(),
  subjectKind: "node",
  subjectId: "node",
  personId: "staff",
  personName: "Sam",
  subjectPersonName: null,
  deviceId: null,
};

it("distinguishes signing yourself out from ending another session", () => {
  expect(
    activityText(
      {
        ...entry,
        kind: "dashboard.signed_out",
        subjectId: "staff",
        subjectKind: "person",
        subjectPersonName: "Sam",
        data: { reason: "signed_out" },
      },
      "en-GB",
      "Europe/Madrid",
    ),
  ).toEqual({ group: "logins", sentence: "Logged out of the Dashboard" });
});

it("shows only the local archive date, version or action for box events", () => {
  const operationId = "operation";
  const sourceNodeId = "old";
  const orderId = "reset";
  const version = "1.4.0";
  for (const [event, sentence] of [
    [
      {
        kind: "backup.master_key_checked",
        data: { archiveAt: "2026-12-29T23:30:00Z", keyName: "private" },
      },
      "Checked that the master key opens the backup of 30 Dec 2026",
    ],
    [{ kind: "upgrade.allow_requested", data: { version } }, "Allowed version 1.4.0 to install"],
    [{ kind: "upgrade.withdrawn", data: { version } }, "Withdrew version 1.4.0"],
    [{ kind: "venue.live_started", data: {} }, "Went live"],
    [
      { kind: "membership.node_removed", data: { term: 1, contactUrl: "https://private" } },
      "Removed a box",
    ],
    [{ kind: "membership.node_cleared", data: { term: 1 } }, "Freed the place of a removed box"],
    [
      { kind: "handover.return_abandoned", data: { operationId, sourceNodeId } },
      "Gave up waiting for the old box",
    ],
    [
      { kind: "handover.reset_ordered", data: { operationId, orderId, acceptLoss: true } },
      "Told the old box to reset",
    ],
    [
      { kind: "handover.reset_acknowledged", data: { orderId, setAside: true, lacking: {} } },
      "Reset confirmed by the old box",
    ],
  ] as const) {
    expect(activityText({ ...entry, ...event }, "en-GB", "Europe/Madrid"), event.kind).toEqual({
      group: "box",
      sentence,
    });
  }
});
