import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { UnreadableReply } from "@waitron/fiscal";
import { writeFileDurable } from "@waitron/provisioning";
import { codeOf } from "@waitron/server-kit";
import type { BuiltRelease } from "@waitron/shared";
import { PROBLEM_REPORTS_DIR } from "@waitron/store";
import { createTurns } from "./backup-turns.js";
import type { Logger } from "./logger.js";
import { BOX_DEVICE, type createProblemReportStore } from "./problem-report-store.js";

/** Reports each kind of unreadable answer once per Waitron version. Nothing waits for the saving. */
export function replyReporter(
  stateDir: string,
  release: BuiltRelease,
  { save }: Pick<ReturnType<typeof createProblemReportStore>, "save">,
  { queue }: { queue: (code: string) => Promise<void> },
  log: Logger,
) {
  const file = join(stateDir, PROBLEM_REPORTS_DIR, "unreadable-replies.json");
  const version = (release.bundled && release.version) || "unreleased";
  const kept: string[] = [];
  try {
    const saved = JSON.parse(readFileSync(file, "utf8")) as { version: string; kinds: string[] };
    if (saved.version === version) kept.push(...saved.kinds);
  } catch {
    // No usable file: each kind is reported once more.
  }
  const [seen, turn] = [new Set(kept), createTurns()];
  const [rows, queued] = [new Set<string>(), new Set<string>()];
  const textOf = async (lines: UnreadableReply["lines"]) =>
    [`Waitron version: ${version}`, ...lines()].join("\n");
  // The kind goes last: a stop before it costs a repeated report, never a lost one.
  async function keep(code: string, text: string) {
    const report = { reportId: randomUUID(), deviceName: "", description: "", text };
    if (!rows.has(code)) await save(BOX_DEVICE, report);
    rows.add(code);
    if (!queued.has(code)) await queue(code);
    queued.add(code);
    await writeFileDurable(file, JSON.stringify({ version, kinds: [...kept, code] }), 0o600);
    kept.push(code);
  }
  return ({ code, lines }: UnreadableReply): void => {
    if (seen.has(code)) return;
    seen.add(code);
    const failed = (error: unknown) => {
      seen.delete(code);
      log("warn", "fiscal.unreadable_reply_unsaved", { reply: code, errorCode: codeOf(error) });
    };
    void textOf(lines)
      .then((text) => turn(() => keep(code, text)))
      .catch(failed);
  };
}
