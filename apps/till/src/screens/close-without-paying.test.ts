import { expect, it } from "vitest";
import { closeRequest } from "./close-without-paying.js";

const edits = [{ billId: "wo-4", editorVersion: 0, draftId: null, draftRevision: null }];

it("names the party's revision for a table's bill", () => {
  expect(
    closeRequest({
      submissionId: "s-1",
      ending: "unpaid",
      shown: "shown-1",
      expectedEdits: edits,
      partyRevision: 3,
      billRevision: 7,
    }),
  ).toEqual({
    submissionId: "s-1",
    ending: "unpaid",
    shown: "shown-1",
    expectedEdits: edits,
    expectedPartyRevision: 3,
  });
});

it("names the bill's own revision for a bill with no table, and carries an approver's PIN", () => {
  expect(
    closeRequest({
      submissionId: "s-2",
      ending: "cancel",
      shown: "shown-2",
      expectedEdits: [],
      partyRevision: undefined,
      billRevision: 7,
      override: { personId: "sup-1", pin: "4321" },
    }),
  ).toEqual({
    submissionId: "s-2",
    ending: "cancel",
    shown: "shown-2",
    expectedEdits: [],
    expectedRevision: 7,
    override: { personId: "sup-1", pin: "4321" },
  });
});
