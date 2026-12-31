import { randomBytes, randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  newCloudSignInAttempt,
  readCloudSignInAttempt,
  readCloudSignInReply,
  readCloudSignInReturn,
  readHeldSetupAdmin,
} from "./cloud-sign-in.js";

const origin = "https://cloud.example";
const registration = {
  venueId: randomUUID(),
  installationId: randomUUID(),
  organisationId: randomUUID(),
  legalBusinessId: randomUUID(),
};
const attempt = {
  ...newCloudSignInAttempt({ tab: randomUUID(), session: "a".repeat(64), kind: "setup" }),
  provisionalRegistration: registration,
};
const { requestId, expiresAt } = attempt;
const query = new URLSearchParams({
  ...{ request_id: requestId, state: attempt.state },
  ...{ code_challenge: "challenge", code_challenge_method: "S256" },
});
const authorizationUrl = `${origin}/login?${query}`;
const bound = { requestId, expiresAt, state: "account_bound" };
const complete = { requestId, expiresAt, state: "complete", registration };
const read = (action: "start" | "status", reply: unknown, held: typeof attempt = attempt) =>
  readCloudSignInReply(reply, origin, held, {
    action,
    args: ["", "", "challenge"],
  } as never);

it("reads the state Cloud reports for this box's own sign-in", () => {
  expect(read("status", { ...bound, state: "awaiting_cloud" })).toEqual({
    state: "awaiting_cloud",
    expiresAt,
  });
  expect(read("status", { ...bound, provisionalRegistration: registration })).toEqual({
    state: "account_bound",
    expiresAt,
    provisionalRegistration: registration,
  });
  const waiting = { ...bound, state: "awaiting_cloud", authorizationUrl };
  expect(read("start", waiting)).toEqual({ state: "awaiting_cloud", expiresAt, authorizationUrl });
  expect(read("status", complete)).toEqual({ state: "complete", expiresAt, registration });
});

const matched = { ...registration, organisationId: randomUUID(), legalBusinessId: randomUUID() };
it("keeps Demo on the provisional business", () => {
  expect(() =>
    read("status", { ...complete, registration: matched }, { ...attempt, setupIntent: "demo" }),
  ).toThrow();
});

it.each([
  { ...matched, installationId: randomUUID() },
  { ...matched, venueId: randomUUID() },
  { ...registration, organisationId: matched.organisationId },
  { ...registration, legalBusinessId: matched.legalBusinessId },
])("rejects a partial business change or a different installation or venue (%#)", (changed) => {
  expect(() => read("status", { ...complete, registration: changed })).toThrow();
});

it.each([
  ["another box's request", "status", { ...complete, requestId: randomUUID() }],
  ["no end time", "status", { ...complete, expiresAt: "soon" }],
  ["a start already finished", "start", { ...complete, authorizationUrl }],
  ["a venue before the sign-in is finished", "status", { ...bound, registration }],
  ["a finished sign-in without its venue", "status", { ...complete, registration: undefined }],
  [
    "another venue than the one set up here",
    "status",
    { ...complete, registration: { ...registration, venueId: randomUUID() } },
  ],
  [
    "a venue with no business",
    "status",
    { ...bound, provisionalRegistration: { ...registration, legalBusinessId: "" } },
  ],
  ["an unknown state", "status", { ...bound, state: "cancelled" }],
] as const)("refuses a Cloud answer with %s", (_what, action, reply) => {
  expect(() => read(action, reply)).toThrow();
});

it("takes a venue still being set up only while this box is setting one up", () => {
  const reply = { ...bound, provisionalRegistration: registration };
  expect(() => read("status", reply, { ...attempt, kind: undefined } as never)).toThrow();
});

it("refuses a return address that is not Cloud's own answer, and reads the two that are", () => {
  const code = randomBytes(32).toString("base64url");
  const back = { tab: attempt.tab, requestId, state: attempt.state };
  for (const answer of [{ code }, { error: "expired" }])
    expect(readCloudSignInReturn({ ...back, ...answer })).toEqual({
      requestId,
      state: attempt.state,
      ...answer,
    });
  for (const wrong of [back, { ...back, code: "short" }, { ...back, code, error: "expired" }])
    expect(() => readCloudSignInReturn(wrong)).toThrow("cloud.request_invalid");
});

it("refuses a damaged saved sign-in rather than carrying on for another venue or administrator", () => {
  const address = ["First", "", "28001", "Madrid", "Madrid"];
  const saved = {
    ...attempt,
    setupIntent: "demo",
    profile: ["ES", "Bar Pepe", address, "Pepe SL", "extra"],
  };
  expect(() => readCloudSignInAttempt(saved)).toThrow("cloud.state_invalid");
  const provisionalRegistration = { ...registration, venueId: "" };
  expect(() => readCloudSignInAttempt({ ...attempt, provisionalRegistration })).toThrow(
    "cloud.state_invalid",
  );
  const hash = `scrypt$${"a".repeat(32)}$${"b".repeat(64)}`;
  const admin = {
    ...{ displayName: "Ana", email: "ana@example.com", firstNames: null, lastNames: null },
    ...{ passwordHash: hash, pinHash: hash },
  };
  const held = { ...attempt, expiresAt: Date.parse(expiresAt), admin };
  expect(readHeldSetupAdmin(held)).toEqual(held);
  const noEmail = { ...held, admin: { ...admin, email: undefined } };
  expect(() => readHeldSetupAdmin(noEmail)).toThrow("cloud.state_invalid");
});
