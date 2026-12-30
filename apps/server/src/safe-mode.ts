import { readSettings, VENUE_SETTINGS, type Transaction, type Database } from "@waitron/db";
import { hasOnlineMenu } from "@waitron/menu";
import { MODULES_SETTINGS } from "./modules.js";
import { AppError, safeModeParts as parts, type SafeModePart as Part } from "@waitron/shared";
import type { WaitronModule } from "@waitron/module";
import { join } from "node:path";
import { readDurableHostJson, writeDurableHostJson } from "@waitron/provisioning";
import { SAFE_MODE_FILE } from "@waitron/store";
import { withRecoveryLock } from "./recovery-lock.js";
import { readRecoveryState, cleared, writeRecoveryState } from "./recovery-state.js";
import { removeFileDurable } from "./fs-atomic.js";

type Choice = {
  nodeId: string;
  off: Part[];
  next?: Part[];
  trial?: "starting" | "running";
  failed?: Part[];
  stopped?: boolean;
};

function list(value: unknown): Part[] | undefined {
  return Array.isArray(value) && value.every((part: unknown) => parts.some((name) => name === part))
    ? (value as Part[])
    : undefined;
}

async function choice(stateDir: string): Promise<Choice | undefined> {
  const raw = (await readDurableHostJson(
    join(stateDir, SAFE_MODE_FILE),
    1024,
  )) as Partial<Choice> | null;
  if (typeof raw?.nodeId !== "string") return;
  return {
    nodeId: raw.nodeId,
    off: list(raw.off) ?? [...parts],
    next: list(raw.next),
    trial: raw.trial === "starting" || raw.trial === "running" ? raw.trial : undefined,
    failed: list(raw.failed),
    stopped: raw.stopped === true,
  };
}

function save(stateDir: string, value: Choice) {
  return writeDurableHostJson(join(stateDir, SAFE_MODE_FILE), value, 1024);
}

export async function canPauseMore(stateDir: string, nodeId: string, db: Database) {
  const saved = await choice(stateDir);
  const off = saved?.nodeId === nodeId ? active(saved) : [];
  const available = parts.filter((part) => !off.includes(part));
  return (await configuredParts(db, available)).length > 0;
}

// Only the process holding the venue lock can consume the choice. A second start
// seeing a consumed choice means the first did not survive its two minutes.
export async function beginChoice(stateDir: string, nodeId: string | undefined) {
  const saved = await choice(stateDir).catch(() => undefined);
  if (!saved?.next || saved.nodeId !== nodeId) return;
  const { off, next, trial } = saved;
  if (trial) {
    await save(stateDir, {
      nodeId,
      off,
      failed: off.filter((part) => !next.includes(part)),
      stopped: trial === "running",
    });
    return off.length === parts.length ? ("safe" as const) : ("pressed" as const);
  }
  await save(stateDir, { nodeId, off, next, trial: "starting" });
  let started = false;
  return {
    running: () => {
      started = true;
      return withRecoveryLock(stateDir, async () => {
        if ((await choice(stateDir))?.trial === "starting")
          await save(stateDir, { nodeId, off, next, trial: "running" });
      });
    },
    adopt: () =>
      withRecoveryLock(stateDir, async () => {
        const phase = (await choice(stateDir))?.trial;
        if (!phase) return;
        if (!started) return save(stateDir, { nodeId, off, next });
        if (next.length) await save(stateDir, { nodeId, off: next });
        else await clearSafeMode(stateDir);
      }),
  };
}

export function clearSafeMode(stateDir: string) {
  return removeFileDurable(join(stateDir, SAFE_MODE_FILE));
}

export async function endSafeMode(stateDir: string, selection: unknown, db?: Database) {
  const turnOn = list(selection);
  if (!turnOn?.length) throw new AppError("management.request_invalid", { field: "turnOn" });
  await withRecoveryLock(stateDir, async () => {
    const saved = await choice(stateDir);
    if (!saved) return;
    const state = await readRecoveryState(stateDir);
    if (state.refused) return;
    const off = active(saved);
    const next = off.filter(
      (part) => !turnOn.includes(part) && !(part === "cloud" && turnOn.includes("orders")),
    );
    const remaining = db ? await db.withWriteLock(() => configuredParts(db, next, true)) : next;
    await writeRecoveryState(stateDir, cleared(state));
    await save(stateDir, { nodeId: saved.nodeId, off, next: remaining.length ? next : [] });
  });
}

function active(saved: Choice) {
  return saved.trial && saved.next ? saved.next : saved.off;
}

export async function heldParts(
  stateDir: string,
  nodeId: string,
): Promise<{ off: Part[]; failure?: { parts: Part[]; stopped: boolean } }> {
  const saved = await choice(stateDir).catch(() => null);
  if (saved === null) {
    await clearSafeMode(stateDir).catch(() => {});
    return { off: [] };
  }
  if (saved?.nodeId === nodeId)
    return {
      off: active(saved),
      failure: saved.failed?.length ? { parts: saved.failed, stopped: !!saved.stopped } : undefined,
    };
  if (saved) await clearSafeMode(stateDir);
  return { off: [] };
}

async function configuredParts(
  tx: Transaction,
  off: readonly Part[],
  held = false,
): Promise<Part[]> {
  const { doc } = await readSettings(tx, MODULES_SETTINGS);
  if (held) return off.filter((p) => p === "orders" || p === "cloud" || doc.modules[p] !== false);
  const cloud =
    off.some((p) => p === "orders" || p === "cloud") &&
    (await readSettings(tx, VENUE_SETTINGS)).doc.cloudVenueId !== null;
  const orders = cloud && off.includes("orders") && (await hasOnlineMenu(tx));
  return parts.filter(
    (p) =>
      off.includes(p) &&
      (p === "orders" ? orders : p === "cloud" ? cloud : doc.modules[p] !== false),
  );
}

export function pausedParts(off: readonly Part[], stateDir: string, db: Database) {
  let ended = false;
  async function read(tx: Transaction) {
    if (ended) return [];
    return configuredParts(tx, off, true);
  }
  async function changed() {
    await withRecoveryLock(stateDir, async () => {
      if (ended || (await db.withWriteLock(() => read(db))).length) return;
      await clearSafeMode(stateDir);
      ended = true;
    });
  }
  return { read, changed };
}

// Handover, exports and backups still need every saved module's data.
export function modulesForStart(enabled: readonly WaitronModule[], off: readonly Part[]) {
  const running = enabled.filter(
    ({ name }) => (name !== "bookings" && name !== "payments") || !off.includes(name),
  );
  return { running, paymentsEnabled: running.some((module) => module.name === "payments") };
}
