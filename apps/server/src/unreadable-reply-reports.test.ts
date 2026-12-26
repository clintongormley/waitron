import { randomUUID } from "node:crypto";
import { mkdirSync, rmdirSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createProblemReportStore } from "./problem-report-store.js";
import { useSetupStateDir } from "./testing/setup-state-dir.js";
import { replyReporter } from "./unreadable-reply-reports.js";

const root = useSetupStateDir();
const state = "fiscal.unreadable_reply.submit.refexterna_is_required";
const page = "fiscal.unreadable_reply.list.html_page";
const reply = (code: string) => ({ code, lines: vi.fn(() => ["Request: x", "Reason: y"]) });

function box() {
  const dir = join(root, randomUUID());
  const writable = vi.fn(() => true);
  const store = createProblemReportStore(dir, writable, () => new Date());
  const [queue, log] = [vi.fn<(code: string) => Promise<void>>(async () => {}), vi.fn()];
  const file = join(dir, "problem-reports", "unreadable-replies.json");
  const start = (version: string | null = "1.10.0") =>
    replyReporter(dir, { bundled: true, version }, store, { queue }, log);
  const kinds = async () => JSON.parse(await readFile(file, "utf8")) as unknown;
  const kept = (list: string[], version = "1.10.0") =>
    vi.waitFor(async () => expect(await kinds()).toEqual({ version, kinds: list }));
  return { store, writable, queue, log, file, start, kinds, kept };
}

it("saves one report for two answers at once, marked as the box's, with the version", async () => {
  const b = box();
  const [report, first, second] = [b.start(), reply(state), reply(state)];
  report(first);
  report(second);
  expect([first.lines.mock.calls.length, second.lines.mock.calls.length]).toEqual([1, 0]);
  await b.kept([state]);
  const [row, ...more] = await b.store.list();
  expect(row!.fromBox).toBe(true);
  expect(more).toEqual([]);
  expect(await b.store.read(row!.reportId)).toBe("Waitron version: 1.10.0\nRequest: x\nReason: y");
  expect(b.queue.mock.calls).toEqual([[state]]);
  expect(b.log).not.toHaveBeenCalled();
});

it("an outage page does not hide a changed form, and a kind waits for its own report", async () => {
  const b = box();
  let finish!: () => void;
  b.queue.mockReturnValueOnce(new Promise((done) => setTimeout(done, 50)));
  b.queue.mockReturnValueOnce(new Promise((done) => (finish = done)));
  const report = b.start();
  report(reply(page));
  report(reply(state));
  await vi.waitFor(() => expect(b.queue).toHaveBeenCalledTimes(2));
  expect(await b.kinds()).toEqual({ version: "1.10.0", kinds: [page] });
  finish();
  await b.kept([page, state]);
  expect(await b.store.list()).toHaveLength(2);
});

it("stays quiet after a delete and a restart, and reports again after an upgrade", async () => {
  const b = box();
  b.start()(reply(state));
  await b.kept([state]);
  await b.store.remove((await b.store.list())[0]!.reportId);
  const again = reply(state);
  b.start()(again);
  expect(again.lines).not.toHaveBeenCalled();
  b.start(null)(reply(state));
  await b.kept([state], "unreleased");
  expect(await b.store.list()).toHaveLength(1);
  writeFileSync(b.file, '{"version":"1.10.0"}');
  b.start()(reply(page));
  await b.kept([page]);
});

it("after any failure logs one line and tries again, without a second row", async () => {
  const b = box();
  const report = b.start();
  const failsWith = async (
    errorCode: string,
    answer: Parameters<typeof report>[0] = reply(state),
  ) => {
    b.log.mockClear();
    report(answer);
    await vi.waitFor(() => expect(b.log).toHaveBeenCalled());
    const name = "fiscal.unreadable_reply_unsaved";
    expect(b.log.mock.calls).toEqual([["warn", name, { reply: state, errorCode }]]);
  };
  const lines = () => {
    throw new Error("no text");
  };
  await failsWith("unknown", { code: state, lines });
  b.writable.mockReturnValueOnce(false); // a spare, or a full disk
  await failsWith("problem_report.conflict");
  expect(b.queue).not.toHaveBeenCalled();
  b.queue.mockRejectedValueOnce(new Error("disk"));
  await failsWith("unknown");
  expect(b.queue).toHaveBeenCalledTimes(1);
  mkdirSync(b.file);
  await failsWith("unknown");
  expect(b.queue).toHaveBeenCalledTimes(2);
  rmdirSync(b.file);
  report(reply(state));
  await b.kept([state]);
  expect(b.queue.mock.calls).toEqual([[state], [state]]);
  expect(await b.store.list()).toHaveLength(1);
});
