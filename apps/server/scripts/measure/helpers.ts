import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { cpus, totalmem } from "node:os";
import { sql } from "drizzle-orm";
import { openVenueDatabase } from "@waitron/db";
import {
  nodeId as brandNodeId,
  PERSON_HEADER,
  readVariable,
  type EnvironmentVariableName,
} from "@waitron/shared";
import { DEVICE_COOKIE } from "../../src/device-session.js";
import { parseEnvFile } from "../../src/env-file.js";
import { enrolDeviceForTest } from "../../src/testing/enrol.js";
import { SESSION_COOKIE } from "../../src/till-session.js";
import { ADMIN_PIN } from "../dev-setup.js";
import { describeRuntime, runtime } from "../bench/runtime.js";

export function seconds(name: string, fallback: number): number {
  const raw = process.env[name];
  const value = raw === undefined || raw === "" ? fallback : Number(raw);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number`);
  return value;
}

export function fromEnvFile(envFile: string, name: EnvironmentVariableName): string {
  const value = readVariable(parseEnvFile(readFileSync(envFile, "utf8")), name);
  if (value === undefined || value === "") throw new Error(`${envFile} does not set ${name}`);
  return value;
}

export interface EnrolledDevices {
  profileId: string;
  personId: string;
  pin: string;
  cookies: string[];
}

/** Enrols one till device per name in the seeded demo venue, with the server down. */
export async function enrolTills(envFile: string, names: string[]): Promise<EnrolledDevices> {
  const venueDir = fromEnvFile(envFile, "WAITRON_VENUE_DIR");
  const cfg = {
    nodeId: brandNodeId(fromEnvFile(envFile, "WAITRON_NODE_ID")),
    locale: "es-ES",
    simplifiedInvoiceLimit: null,
  };
  const store = await openVenueDatabase(venueDir);
  try {
    const db = store.venue;
    const counter = await db.execute<{ id: string }>(
      sql`select id from device_profiles where starter = 'counter' and retired_at is null`,
    );
    const profileId = counter.rows[0]?.id;
    if (profileId === undefined) throw new Error("no Counter device profile in the demo venue");
    const { rows } = await db.execute<{ id: string }>(
      sql`select id from persons where display_name = 'Administrator'`,
    );
    const personId = rows[0]?.id;
    if (personId === undefined) throw new Error("no Administrator in the demo venue");
    const cookies: string[] = [];
    for (const name of names) {
      const device = await enrolDeviceForTest(db, cfg, { name, profileId });
      cookies.push(`${DEVICE_COOKIE}=${device.deviceId}.${device.token}`);
    }
    return { personId, profileId, pin: ADMIN_PIN, cookies };
  } finally {
    await store.close();
  }
}

export class Client {
  #cookie: string;
  #person: string | undefined;
  constructor(
    readonly base: string,
    cookie: string,
  ) {
    this.#cookie = cookie;
  }
  get cookie(): string {
    return this.#cookie;
  }
  async request(method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
    const response = await fetch(this.base + path, {
      method,
      headers: {
        cookie: this.#cookie,
        "content-type": "application/json",
        ...(this.#person === undefined ? {} : { [PERSON_HEADER]: this.#person }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${text}`);
    const json = (text === "" ? null : JSON.parse(text)) as Record<string, unknown>;
    const session = new RegExp(`${SESSION_COOKIE}=([^;]+)`).exec(
      response.headers.get("set-cookie") ?? "",
    );
    if (session !== null) this.#cookie = `${SESSION_COOKIE}=${session[1]}; ${this.#cookie}`;
    return json;
  }
  signedInAs(personId: string): void {
    this.#person = personId;
  }
}

/** One item from the counter's offers, sold the way the counter's zone starts its orders. */
export interface CounterSale {
  menuItemId: string;
  dining: string;
}

export function counterSale(offers: Record<string, unknown>): CounterSale {
  // `diningStartOf` answers null where the region has no takeaway VAT: everything is eaten here.
  const start = (offers.context as { dining?: { startsAs?: unknown } | null } | undefined)?.dining;
  const dining = start === null || start === undefined ? "eat_in" : start.startsAs;
  if (typeof dining !== "string") throw new Error("the counter's offers name no dining");
  return { menuItemId: firstMenuItem(offers), dining };
}

export async function sell(seller: Client, { menuItemId, dining }: CounterSale): Promise<void> {
  const id = randomUUID();
  await seller.request("POST", `/api/working-orders/${id}/payments`, {
    dining,
    submissionId: id,
    kind: "share",
    shareOf: 1,
    basket: { lines: [{ menuItemId, quantity: "1" }] },
    method: "cash",
    tendered: "100.00",
  });
}

export async function confirmClock(seller: Client): Promise<void> {
  try {
    const { challengeId } = await seller.request("POST", "/api/box-clock/challenge", {});
    await seller.request("POST", "/api/box-clock/confirm", { challengeId, deviceAt: Date.now() });
    console.log("confirmed the box's clock from the seller till");
  } catch (error) {
    console.log(`clock not confirmed (${String(error)}); continuing`);
  }
}

export function firstMenuItem(offers: unknown): string {
  const found = JSON.stringify(offers).match(/"menuItemId":"([0-9a-f-]{36})"/);
  if (found === null) throw new Error(`no menu item in the counter's offers`);
  return found[1]!;
}

export const percentile = (values: number[], p: number): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length === 0 ? NaN : sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)]!;
};

export const round = (value: number, places = 2): number => Number(value.toFixed(places));

export function machine() {
  return {
    commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    cpu: `${cpus()[0]?.model ?? "unknown"} × ${cpus().length}`,
    totalMemoryGb: round(totalmem() / 1e9),
    runtime: describeRuntime(runtime()),
  };
}
