import { beforeEach } from "vitest";
import { forgetRemembered } from "./theme/memos.js";

// Under per-test mutation coverage, a test that reads an answer an earlier test remembered runs none
// of the derivation, so no mutant of it is tried against that test.
// Vitest 5 counts what this file imports as imported by every test file, so importing derive.ts here
// would run every test for every mutant of the theme rules.
beforeEach(forgetRemembered);
