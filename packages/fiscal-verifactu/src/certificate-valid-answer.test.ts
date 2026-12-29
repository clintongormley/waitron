import type { Database } from "@waitron/db";
import { expect, it } from "vitest";
import {
  forgetValidAnswer,
  readValidAnswer,
  rememberValidAnswer,
  type ValidAnswer,
} from "./certificate-valid-answer.js";

/** The memory only hangs on the open database; it never asks it anything. */
const opened = () => ({}) as Database;
const MINUTES_15 = 15 * 60_000;
const answer: ValidAnswer = {
  certificate: { fingerprint: "AB:12" },
  taxId: "B12345674",
  checkedAt: new Date("2026-10-18T11:00:00Z"),
  endpoint: "https://aeat.test/",
};

it("keeps the newest answer of each person", () => {
  const db = opened();
  const newer = { ...answer, certificate: { revision: "7" }, boundName: "ANA PEREZ" };
  rememberValidAnswer(db, "ana", answer);
  rememberValidAnswer(db, "ana", newer);
  rememberValidAnswer(db, "luis", answer);
  expect(readValidAnswer(db, "ana")).toEqual(newer);
  expect(readValidAnswer(db, "luis")).toEqual(answer);
  expect(readValidAnswer(db, "eva")).toBeNull();
});

it("forgets one person's answer and keeps the others'", () => {
  const db = opened();
  rememberValidAnswer(db, "ana", answer);
  rememberValidAnswer(db, "luis", answer);
  forgetValidAnswer(db, "ana");
  expect(readValidAnswer(db, "ana")).toBeNull();
  expect(readValidAnswer(db, "luis")).toEqual(answer);
});

it("lasts 15 minutes on the steady clock, however often it is read", () => {
  const db = opened();
  rememberValidAnswer(db, "ana", answer, () => 1_000);
  expect(readValidAnswer(db, "ana", () => 1_000 + MINUTES_15 - 1)).toEqual(answer);
  expect(readValidAnswer(db, "ana", () => 1_000 + MINUTES_15)).toBeNull();
});

it("is gone when the database is opened again", () => {
  rememberValidAnswer(opened(), "ana", answer);
  expect(readValidAnswer(opened(), "ana")).toBeNull();
});
