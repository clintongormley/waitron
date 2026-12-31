import { expect, it } from "vitest";
import * as request from "./attendance-request.js";
import type { AttendanceCommand } from "@waitron/workforce/attendance-contract";

const commandId = "1aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const questionId = "2bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const extraId = "3ccccccc-cccc-4ccc-8ccc-cccccccccccc";
const personId = "4ddddddd-dddd-4ddd-8ddd-dddddddddddd";
const itemId = "5eeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const revision = "r-opaque-revision";
const base = { commandId, expectedRevision: revision };
const change = { target: { missingKind: "in" }, at: "2026-01-05T09:00:00Z", offsetMinutes: 0 };
const workerRequest = {
  ...base,
  action: "request",
  questionId: null,
  changes: [change],
  reason: "Forgot",
};
function single<T>(values: readonly T[]): [T][] {
  return values.map((value) => [value]);
}
function parse(value: unknown, mode: "worker" | "manager" = "worker"): AttendanceCommand {
  expect(request).toHaveProperty("parseAttendanceCommand", expect.any(Function));
  return request.parseAttendanceCommand(value, mode);
}
function invalid(value: unknown, mode: "worker" | "manager" = "worker") {
  expect(() => parse(value, mode)).toThrow(
    expect.objectContaining({ code: "management.request_invalid" }),
  );
}

it.each(
  single([
    { ...base, action: "confirm", questionId },
    workerRequest,
    { ...base, action: "accept", itemId },
    { ...base, action: "disagree", itemId, reason: "Not my time" },
    { ...base, action: "approve", itemId },
    { ...base, action: "decline", itemId },
  ]),
)("parses worker action $action without accepting attribution", (value) => {
  expect(parse(value)).toEqual(value);
});
it.each(
  single([
    {
      ...base,
      action: "propose",
      personId,
      date: "2026-01-05",
      changes: [change],
      reason: "Please check",
    },
    { ...base, action: "approve", itemId },
    { ...base, action: "decline", itemId },
  ]),
)("parses manager action $action", (value) => {
  expect(parse(value, "manager")).toEqual(value);
});
it("trims an optional manager decline reason and omits blank text", () => {
  const decline = { ...base, action: "decline", itemId };
  expect(parse({ ...decline, reason: "   " }, "manager")).toEqual(decline);
  expect(parse({ ...decline, reason: "  Closed  " }, "manager")).toEqual({
    ...decline,
    reason: "Closed",
  });
});

it("accepts a day edit with two retimes and a replaced item only on the manager path", () => {
  const proposal = {
    ...base,
    action: "propose",
    personId,
    date: "2026-01-05",
    replaces: itemId,
    reason: "Fix both times",
    changes: [
      { ...change, target: { entryId: questionId } },
      { ...change, target: { entryId: extraId }, at: "2026-01-05T17:00:00Z" },
    ],
  };
  expect(parse(proposal, "manager")).toEqual(proposal);
  invalid(proposal);
  invalid({ ...proposal, date: null }, "manager");
});
it("accepts a worker's whole-day request with a date and several changes", () => {
  const wholeDay = {
    ...workerRequest,
    questionId,
    date: "2026-01-05",
    changes: [
      { ...change, target: { entryId: extraId }, at: "2026-01-05T08:30:00Z" },
      { ...change, target: { missingKind: "break_start" }, at: "2026-01-05T12:00:00Z" },
      { ...change, target: { entryId: itemId }, at: "2026-01-05T17:30:00Z" },
    ],
  };
  expect(parse(wholeDay)).toEqual(wholeDay);
  expect(parse({ ...workerRequest, date: "2026-01-05" })).toEqual({
    ...workerRequest,
    date: "2026-01-05",
  });
});
it("keeps a request without a date to one change or a missing pair", () => {
  invalid({
    ...workerRequest,
    changes: [
      { ...change, target: { entryId: extraId } },
      { ...change, target: { entryId: itemId }, at: "2026-01-05T17:00:00Z" },
    ],
  });
});
it.each(single(["2026-02-30", "2026-1-5", "", null, 20260105]))(
  "refuses a whole-day request dated %s",
  (date) => {
    invalid({ ...workerRequest, date });
  },
);
it("requires a day for every manager proposal", () => {
  const proposal = {
    ...base,
    action: "propose",
    personId,
    reason: "Correct the time",
    changes: [change],
  };
  invalid(proposal, "manager");
});
it("normalizes UUID spellings and trims the reason without changing the chosen instant or offset", () => {
  expect(
    parse({
      ...workerRequest,
      commandId: commandId.toUpperCase(),
      questionId: questionId.toUpperCase(),
      changes: [
        {
          target: { entryId: itemId.toUpperCase() },
          at: "2026-10-25T02:30:00+02:00",
          offsetMinutes: 120,
        },
      ],
      reason: "  Earlier repeated hour  ",
    }),
  ).toEqual({
    ...workerRequest,
    questionId,
    changes: [{ target: { entryId: itemId }, at: "2026-10-25T02:30:00+02:00", offsetMinutes: 120 }],
    reason: "Earlier repeated hour",
  });
});
it.each(
  single([
    "actorPersonId",
    "requestedByPersonId",
    "authorizedByPersonId",
    "nodeId",
    "origin",
    "recordedAt",
    "personId",
    "extra",
    "override",
    "unexpected",
  ]),
)("refuses forged or extra %s", (key) => invalid({ ...workerRequest, [key]: personId }));
it.each(
  single([
    null,
    [],
    "request",
    7,
    true,
    {},
    { ...workerRequest, action: ["request"] },
    { ...workerRequest, action: null },
    { ...workerRequest, action: "propose", personId },
    { ...workerRequest, action: "approve" },
  ]),
)("refuses a malformed worker envelope %#", (value) => invalid(value));
it.each(single(["confirm", "request", "accept", "disagree"]))(
  "manager mode refuses worker action %s",
  (action) =>
    invalid(
      action === "request"
        ? workerRequest
        : action === "confirm"
          ? { ...base, action, questionId }
          : { ...base, action, itemId, ...(action === "disagree" ? { reason: "No" } : {}) },
      "manager",
    ),
);
it.each(single([undefined, null, [], 12, "", "not-a-uuid"]))(
  "requires a command UUID %#",
  (command) => invalid({ ...workerRequest, commandId: command }),
);
it.each(single([undefined, null, [], 12, ""]))(
  "requires an opaque revision %#",
  (expectedRevision) => invalid({ ...workerRequest, expectedRevision }),
);
it.each(single([undefined, [], "", "not-a-uuid"]))(
  "requires explicit null or UUID question %#",
  (question) => invalid({ ...workerRequest, questionId: question }),
);
it.each(single([null, [], "", "not-a-uuid"]))("requires an item UUID %#", (item) =>
  invalid({ ...base, action: "accept", itemId: item }),
);
it.each(single([null, [], 12, "", "  ", "a".repeat(501)]))(
  "refuses an invalid reason %#",
  (reason) => invalid({ ...workerRequest, reason }),
);
it.each(single([null, [], 12, "", "  ", "a".repeat(501)]))(
  "disagreement requires a reason %#",
  (reason) => invalid({ ...base, action: "disagree", itemId, reason }),
);
it("allows the full 500-character reason", () =>
  expect(parse({ ...workerRequest, reason: "a".repeat(500) }).action).toBe("request"));
it.each(single([null, {}, "in", [], [change, change, change]]))(
  "refuses an invalid change array %#",
  (changes) => invalid({ ...workerRequest, changes }),
);
it.each(
  single([
    null,
    [],
    {},
    { ...change, target: null },
    { ...change, target: [] },
    { ...change, target: {} },
    { ...change, target: { missingKind: ["in"] } },
    { ...change, target: { missingKind: "clock-in" } },
    { ...change, target: { missingKind: "in", entryId: itemId } },
    { ...change, target: { entryId: itemId, other: true } },
    { ...change, target: { entryId: null } },
    { ...change, recordedByPersonId: personId },
  ]),
)("refuses a malformed or forged change %#", (value) =>
  invalid({ ...workerRequest, changes: [value] }),
);
it.each(
  single([
    null,
    [],
    "2026-02-30T09:00:00Z",
    "2026-01-05",
    "2026-01-05T09:00:00",
    "2026-01-05T25:00:00Z",
    "2026-01-05T09:00:00+24:00",
  ]),
)("refuses an impossible or ambiguous instant %#", (at) =>
  invalid({ ...workerRequest, changes: [{ ...change, at }] }),
);
it.each(single([null, [], "60", 0.5, 841, -841, Number.NaN, Number.POSITIVE_INFINITY]))(
  "refuses an invalid offset %#",
  (offsetMinutes) => invalid({ ...workerRequest, changes: [{ ...change, offsetMinutes }] }),
);
it.each(single([-840, 0, 840]))("retains the valid offset %s", (offsetMinutes) =>
  expect(parse({ ...workerRequest, changes: [{ ...change, offsetMinutes }] })).toMatchObject({
    changes: [{ offsetMinutes }],
  }),
);
it.each(
  single([
    ["in", "out"],
    ["break_start", "break_end"],
  ]),
)("allows chronological complementary missing pair %#", ([start, end]) => {
  const value = {
    ...workerRequest,
    changes: [
      { ...change, target: { missingKind: start } },
      { ...change, at: "2026-01-05T17:00:00Z", target: { missingKind: end } },
    ],
  };
  expect(parse(value)).toEqual(value);
});
it.each(
  single([
    [
      { ...change, target: { missingKind: "in" } },
      { ...change, at: "2026-01-05T17:00:00Z", target: { missingKind: "in" } },
    ],
    [
      { ...change, target: { missingKind: "out" } },
      { ...change, at: "2026-01-05T17:00:00Z", target: { missingKind: "in" } },
    ],
    [
      { ...change, target: { missingKind: "in" } },
      { ...change, at: "2026-01-05T17:00:00Z", target: { missingKind: "break_end" } },
    ],
    [
      { ...change, target: { entryId: itemId } },
      { ...change, at: "2026-01-05T17:00:00Z", target: { missingKind: "out" } },
    ],
    [
      { ...change, target: { entryId: itemId } },
      { ...change, at: "2026-01-05T17:00:00Z", target: { entryId: questionId } },
    ],
    [change, { ...change, target: { missingKind: "out" } }],
    [change, { ...change, at: "2026-01-05T08:00:00Z", target: { missingKind: "out" } }],
  ]),
)("refuses duplicate, mixed or unordered pair %#", (changes) =>
  invalid({ ...workerRequest, changes }),
);
it("orders repeated-hour choices by their instants without guessing the offset", () => {
  const value = {
    ...workerRequest,
    changes: [
      { target: { missingKind: "in" }, at: "2026-10-25T02:30:00+02:00", offsetMinutes: 120 },
      { target: { missingKind: "out" }, at: "2026-10-25T02:15:00+01:00", offsetMinutes: 60 },
    ],
  };
  expect(parse(value)).toEqual(value);
  invalid({ ...value, changes: [...value.changes].reverse() });
});

function query(value: string, mode: "worker" | "manager" = "worker") {
  expect(request).toHaveProperty("parseAttendanceDayQuery", expect.any(Function));
  return request.parseAttendanceDayQuery(new URLSearchParams(value), mode);
}
it("parses exact worker and manager day scopes with normalized identifiers", () => {
  expect(query("date=2026-02-28")).toEqual({ date: "2026-02-28" });
  expect(query(`date=2026-02-28&personId=${personId.toUpperCase()}`, "manager")).toEqual({
    date: "2026-02-28",
    personId,
  });
  for (const [value, mode] of [
    [`date=2026-02-28&extra=${extraId}`, "worker"],
    [`date=2026-02-28&extra=${extraId}&personId=${personId}`, "manager"],
  ] as const) {
    expect(() => query(value, mode)).toThrow(
      expect.objectContaining({ code: "management.request_invalid" }),
    );
  }
});
it.each(
  single([
    "",
    "date=2026-02-30",
    "date=2026-2-8",
    `date=2026-02-28&extra=`,
    `date=2026-02-28&extra=nope`,
    `date=2026-02-28&personId=${personId}`,
    "date=2026-02-28&date=2026-02-28",
    `date=2026-02-28&extra=${extraId}&extra=${extraId}`,
    `date=2026-02-28&nodeId=${personId}`,
  ]),
)("refuses a malformed or widened worker day scope %#", (value) => {
  expect(() => query(value)).toThrow(
    expect.objectContaining({ code: "management.request_invalid" }),
  );
});
it.each(
  single([
    "date=2026-02-28",
    "date=2026-02-28&personId=",
    "date=2026-02-28&personId=nope",
    `date=2026-02-28&personId=${personId}&personId=${personId}`,
  ]),
)("refuses an absent or duplicated manager subject %#", (value) => {
  expect(() => query(value, "manager")).toThrow(
    expect.objectContaining({ code: "management.request_invalid" }),
  );
});

it.each(single([null, [], "", "not-a-uuid"]))(
  "requires a manager proposal subject %#",
  (person) => {
    invalid(
      {
        ...base,
        action: "propose",
        personId: person,
        date: "2026-01-05",
        changes: [change],
        reason: "Check time",
      },
      "manager",
    );
  },
);
it("does not accept null for a confirmation target", () =>
  invalid({ ...base, action: "confirm", questionId: null }));
it("does not allow an extra field to replace a required field", () => {
  invalid({
    ...base,
    action: "request",
    changes: [change],
    reason: "Forgot",
    actorPersonId: personId,
  });
  expect(() => query(`date=2026-02-28&actorPersonId=${personId}`)).toThrow(
    expect.objectContaining({ code: "management.request_invalid" }),
  );
});
it.each(
  single([
    { ...base, action: "confirm", questionId },
    { ...base, action: "accept", itemId },
    { ...base, action: "disagree", itemId, reason: "No" },
    { ...base, action: "approve", itemId },
    { ...base, action: "decline", itemId },
  ]),
)("refuses attribution on every response action %#", (value) =>
  invalid({ ...value, actorPersonId: personId }),
);
it("refuses an unparseable month even with a timestamp-shaped value", () =>
  invalid({ ...workerRequest, changes: [{ ...change, at: "2026-13-05T09:00:00Z" }] }));
it("worker mode refuses a well-formed manager proposal", () =>
  invalid({
    ...base,
    action: "propose",
    personId,
    date: "2026-01-05",
    changes: [change],
    reason: "Check time",
  }));

const approvalTarget = { personId, date: "2026-01-05", digest: "A".repeat(64) };
it("preserves an explicit approval from the opened day", () => {
  const days = [{ ...approvalTarget, openedDay: true }];
  expect(request.parseAttendanceDayApprovals({ days })).toEqual(days);
});
it.each([
  { body: { days: [] }, field: "days" },
  { body: { days: [null] }, field: "days" },
  { body: { days: [{ ...approvalTarget, openedDay: "true" }] }, field: "days" },
  { body: { days: [approvalTarget], actor: personId }, field: "days" },
  { body: { days: [{ ...approvalTarget, actor: personId }] }, field: "days" },
  { body: { days: [{ ...approvalTarget, personId: "worker" }] }, field: "personId" },
  { body: { days: [{ ...approvalTarget, date: "2026-02-30" }] }, field: "date" },
  { body: { days: [{ ...approvalTarget, digest: "a".repeat(64) }] }, field: "digest" },
])("refuses a malformed approval batch at $field", ({ body, field }) => {
  expect(() => request.parseAttendanceDayApprovals(body)).toThrow(
    expect.objectContaining({
      code: "management.request_invalid",
      params: { field },
    }),
  );
});
it("parses a worker's not-working answer with exactly its keys and refuses it from a manager", () => {
  const value = { ...base, action: "not-working", questionId };
  expect(parse(value)).toEqual(value);
  invalid({ ...value, extra: personId });
  invalid({ ...base, action: "not-working" });
  invalid({ ...value, questionId: "not-a-uuid" });
  invalid(value, "manager");
});

it("only a manager changing departments alone can omit the reason for a proposal", () => {
  const part = { at: 0, departments: [extraId] };
  const edit = { entryId: questionId, changes: [part] };
  const proposal = {
    ...base,
    action: "propose",
    personId,
    date: "2026-01-05",
    reason: "",
    changes: [],
    tipEdits: [edit],
  };
  expect(parse(proposal, "manager")).toEqual(proposal);
  invalid(proposal);
  invalid({ ...workerRequest, tipEdits: [edit] });
  invalid({ ...proposal, changes: [change] }, "manager");
  const mixed = { ...proposal, changes: [change], reason: "Late start" };
  expect(parse(mixed, "manager")).toEqual(mixed);
  const added = { ...mixed, tipEdits: [{ ...edit, entryId: Date.parse("2026-01-05T09:00Z") }] };
  expect(parse(added, "manager")).toEqual(added);
  for (const tipEdits of [
    [],
    [null],
    [{ ...edit, changes: [] }],
    ...[
      { ...part, by: personId },
      { ...part, at: "0" },
      { ...part, departments: [] },
    ].map((row) => [{ ...edit, changes: [row] }]),
  ])
    invalid({ ...proposal, tipEdits }, "manager");
});

it("keeps a forgotten shift's single department or explicit all", () => {
  const body = { ...workerRequest, date: "2026-01-05" };
  for (const tipDepartment of ["bar", null]) {
    const value = { ...body, tipDepartment };
    expect(parse(value)).toEqual(value);
  }
  for (const tipDepartment of ["", ["bar"], 1]) invalid({ ...body, tipDepartment });
  invalid({ ...workerRequest, changes: [change], tipDepartment: "bar" });
});

it("accepts Keep as clocked only as an explicit manager approval", () => {
  const keep = { ...base, action: "approve", itemId, keepAsClocked: true };
  expect(parse(keep, "manager")).toEqual(keep);
  invalid(keep);
  invalid({ ...keep, action: "decline" }, "manager");
  invalid({ ...keep, keepAsClocked: "true" }, "manager");
  invalid({ ...keep, keepAsClocked: false }, "manager");
});

it("only managers can send a withdrawal and it carries no edits", () => {
  const value = {
    ...base,
    action: "propose",
    personId,
    date: "2026-01-05",
    withdraw: true,
    replaces: itemId,
    changes: [],
    reason: "",
  };
  expect(parse(value, "manager")).toEqual(value);
  invalid(value);
  invalid({ ...value, changes: [change] }, "manager");
  invalid({ ...value, replaces: undefined }, "manager");
  invalid({ ...value, reason: "Edit" }, "manager");
});
