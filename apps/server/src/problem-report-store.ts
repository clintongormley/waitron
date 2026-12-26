import { readdir, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { mkdirDurable, writeFileDurable } from "@waitron/provisioning";
import { PROBLEM_REPORTS_DIR } from "@waitron/store";
import { AppError, isUuid } from "@waitron/shared";
import { createTurns } from "./backup-turns.js";
import { errnoOf } from "./errno.js";
import type { ProblemDescription } from "./problem-report-api.js";
import { draftLifetime } from "./problem-report-description.js";
import "./errors.js";

type Report = ProblemDescription & { device: string; deviceName: string; text: string };
export const BOX_DEVICE = "box";
export function createProblemReportStore(
  stateDir: string,
  writable: () => boolean,
  now: () => Date,
) {
  const dir = join(stateDir, PROBLEM_REPORTS_DIR);
  const turn = createTurns();
  const file = (id: string) => join(dir, id);
  const check = () => {
    if (!writable()) throw new AppError("problem_report.conflict", {});
  };
  async function all(): Promise<Report[]> {
    const ids = await readdir(dir).catch((error: unknown) => {
      if (errnoOf(error) === "ENOENT") return [];
      throw error;
    });
    const rows = await Promise.all(
      ids
        .filter((id) => isUuid(id))
        .map(async (id) => JSON.parse(await readFile(file(id), "utf8")) as Report),
    );
    return rows.sort((a, b) => b.time - a.time);
  }
  return {
    save: (device: string, input: Omit<Report, "time" | "device">) =>
      turn(async () => {
        check();
        const { reportId } = input;
        const rows = await all();
        const prior = rows.find((row) => row.reportId === reportId);
        if (prior) {
          if (
            prior.device !== device ||
            prior.text !== input.text ||
            prior.description !== input.description
          )
            throw new AppError("problem_report.conflict", {});
          return { reportId, time: prior.time };
        }
        const same = rows.filter((row) => row.device === device);
        const others = device === BOX_DEVICE ? [] : rows.filter((row) => row.device !== BOX_DEVICE);
        const oldest =
          same.length >= 10 ? same.at(-1) : others.length >= 100 ? others.at(-1) : undefined;
        check();
        if (oldest) await unlink(file(oldest.reportId));
        const time = now().getTime();
        await mkdirDurable(dir, 0o700);
        await writeFileDurable(file(reportId), JSON.stringify({ ...input, time, device }), 0o600);
        return { reportId, time };
      }),
    list: () =>
      turn(async () =>
        (await all()).map(({ reportId, description, deviceName, time, device }) => ({
          reportId,
          description,
          deviceName,
          time,
          ...(device === BOX_DEVICE && { fromBox: true }),
        })),
      ),
    read: (id: string) => turn(async () => (await all()).find((row) => row.reportId === id)?.text),
    remove: (id: string) =>
      turn(async () => {
        check();
        await unlink(file(id)).catch((error: unknown) => {
          if (errnoOf(error) !== "ENOENT") throw error;
        });
      }),
    expire: (at: Date) =>
      turn(async () => {
        for (const row of await all())
          if (row.time <= at.getTime() - draftLifetime) await unlink(file(row.reportId));
      }),
  };
}
