import { readFileSync, realpathSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  REPLY_REFUSALS,
  VERB_PERMISSION,
  formatHostReply,
  parseHostRequest,
} from "../host-protocol.mjs";
import { networkCommand } from "../network-manager.mjs";
import { passingChecks } from "./checks.mjs";
import { readNotes } from "./notes.mjs";
import { SYSTEM_PATHS, readState, writeState } from "./state.mjs";
import { canSell, readyCopy, trialOpen, underLock } from "./update.mjs";

const unit = (step) => `waitron-system-update@${step}.service`;

/** Whether a step runs, or was asked for and is about to run. */
function busy(run, step) {
  const shown = run("systemctl", ["show", "--property=ActiveState,Job", unit(step)]);
  return !/^ActiveState=(inactive|failed)$/m.test(shown) || /^Job=[1-9]/m.test(shown);
}

async function read({ paths, run }) {
  const idle = {
    ok: true,
    date: (await readFile(paths.systemDate, "utf8")).trim(),
    state: "idle",
    step: null,
    target: null,
    reason: null,
    wentBack: false,
    at: null,
  };
  const record = await readState(paths);
  // A power cut can leave "preparing" behind with nothing running.
  if (!record || (record.state === "preparing" && !busy(run, "prepare"))) return idle;
  const { date: target, at, passed, reason } = record;
  let { state } = record;
  if (state === "trial")
    state = (await readNotes(paths)).running === record.system ? "checking" : "restarting";
  else if (state === "ready" && busy(run, "restart")) state = "restarting";
  const step = state === "preparing" ? record.step : null;
  const result = state === "failed" && { reason, wentBack: passed !== null };
  return { ...idle, state, step, target, at, ...result };
}

/** Leaves the work to the step's service, because a request is stopped after 14 seconds. */
async function begin(step, { date }, { paths, run, checks }) {
  const refusal = (reason) => ({ ok: false, reason });
  // Both services read the same file for their day, so no second request may write it.
  if (busy(run, "prepare") || busy(run, "restart")) return refusal("busy");
  if (step === "prepare" && (await trialOpen(paths))) return refusal("busy");
  await underLock(paths, async ({ refused, to }) => {
    if (step === "restart") await readyCopy({ date, paths, refused, to });
    else
      await writeState(paths, {
        state: "preparing",
        step: "copy",
        date,
        system: to,
        reason: null,
        passed: null,
      });
  });
  if (step === "restart" && !canSell(await checks())) return refusal("not_running");
  await writeFile(paths.request, `${date}\n`, { mode: 0o600 });
  run("systemctl", ["start", "--no-block", unit(step)]);
  return { ok: true };
}

export async function handleSystemRequest(
  line,
  {
    paths = SYSTEM_PATHS,
    run = networkCommand({ budget: 10_000 }),
    checks = () => passingChecks({ run }),
    log = (entry) => console.error(JSON.stringify(entry)),
  } = {},
) {
  const parsed = parseHostRequest(line);
  if (!parsed.ok) return `${JSON.stringify(parsed)}\n`;
  const { verb, fields, actor } = parsed.request;
  const step = { "system.prepare": "prepare", "system.restart": "restart" }[verb];
  if (!step && verb !== "system.read")
    return formatHostReply(verb, { ok: false, reason: "unknown_request" });
  try {
    log({ verb, actor, permission: actor.source === "person" ? VERB_PERMISSION[verb] : null });
    const box = { paths, run, checks };
    return formatHostReply(verb, await (step ? begin(step, fields, box) : read(box)));
  } catch (error) {
    console.error(error);
    const reason = REPLY_REFUSALS[verb].includes(error.reason) ? error.reason : "host_failed";
    return formatHostReply(verb, { ok: false, reason });
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))
  process.stdout.write(await handleSystemRequest(readFileSync(0, "utf8")));
