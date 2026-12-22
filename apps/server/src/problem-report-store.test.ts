import { randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { useSetupStateDir } from "./testing/setup-state-dir.js";
import { createProblemReportStore } from "./problem-report-store.js";

const state = useSetupStateDir();
it("keeps the first receipt and exact file across restarts and removes expired files at 30 days", async () => {
  let time = 100;
  const open = () =>
    createProblemReportStore(
      state,
      () => true,
      () => new Date(time),
    );
  const first = open();
  const report = { reportId: randomUUID(), deviceName: "Bar", description: "", text: "first\r\n" };
  await first.save("till", report);
  time++;
  const restarted = open();
  expect(await restarted.save("till", { ...report, deviceName: "Patio" })).toEqual({
    reportId: report.reportId,
    time: 100,
  });
  expect((await restarted.list())[0]?.deviceName).toBe("Bar");
  await expect(restarted.save("till", { ...report, text: "other" })).rejects.toMatchObject({
    code: "problem_report.conflict",
  });
  await expect(restarted.save("another till", report)).rejects.toMatchObject({
    code: "problem_report.conflict",
  });
  expect(await restarted.read(report.reportId)).toBe(report.text);
  await restarted.save("till", { ...report, reportId: randomUUID(), text: "second" });
  await restarted.expire(new Date(100 + 30 * 86400000));
  expect(await readdir(join(state, "problem-reports"))).toHaveLength(1);
  expect(await open().read(report.reportId)).toBeUndefined();
});

const other = useSetupStateDir();
it("evicts the oldest on the submitting device first and then the oldest on the box", async () => {
  let time = 0;
  const store = createProblemReportStore(
    other,
    () => true,
    () => new Date(++time),
  );
  const save = (device: string) =>
    store.save(device, {
      reportId: randomUUID(),
      deviceName: "Bar",
      description: "",
      text: "preview",
    });
  await save("other");
  await Promise.all(Array.from({ length: 11 }, () => save("one")));
  expect((await store.list()).map((r) => r.time)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 1]);
  for (let i = 0; i < 90; i++) await save(String(i));
  const kept = await store.list();
  expect(kept).toHaveLength(100);
  expect(kept.at(-1)?.time).toBe(3);
  expect(await readdir(join(other, "problem-reports"))).toHaveLength(100);
});
