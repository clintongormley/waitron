import { expect, it } from "vitest";
import { validateBackupModuleResult } from "@waitron/module";
import { ALL_MODULES } from "./modules.js";

const query = {
  async *rows(): AsyncGenerator<never> {
    yield* [];
    throw new Error("No database state belongs to this owner");
  },
};

it("passes workforce-es, which holds no data of its own, without reading any", async () => {
  const owner = ALL_MODULES.find(({ name }) => name === "workforce-es")!.backup!.verification!;
  const result = await owner.verifyRestoredData({
    before: query,
    after: query,
    entries: {
      async read() {
        throw new Error("No entries declared");
      },
    },
    source: {
      nodeId: "source",
      environment: "preproduction",
      createdAt: "2026-10-20T08:00:00.000Z",
    },
    sourceSchema: 0,
    targetSchema: 0,
    signal: new AbortController().signal,
  });
  expect(result).toEqual({ status: "passed", checks: [{ code: "data", status: "passed" }] });
  expect(validateBackupModuleResult(result, owner, false)).toEqual(result);
});
