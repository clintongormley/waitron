import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetCloudVenueId, menus, saveCloudVenueId, withTransaction } from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createMenu } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { ServerConfig } from "./config.js";
import { createCustomerMenuAlert } from "./customer-menu-alert.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const START = Date.parse("2026-12-23T10:00:00.000Z");
const FIVE_MINUTES = 5 * 60_000;
const HOUR = 60 * 60_000;

let menuId: string;
let box: Pick<ServerConfig, "environment"> & {
  main: boolean;
  safeMode?: boolean;
  answer: string;
  ended: boolean;
  replaced?: true;
  failing: boolean;
};

beforeEach(async () => {
  box = { environment: "production", main: true, answer: "waiting", ended: false, failing: false };
  await seedVenue(suite.db, { name: "Main" });
  menuId = await withTransaction(suite.db, async (tx) => {
    await saveCloudVenueId(tx, "0193b4cc-984a-7f73-8cab-b5373af6720f");
    return (await createMenu(tx, { name: "Lunch" })).id;
  });
  await markOnline(true);
});

const markOnline = (onlineEnabled: boolean) =>
  suite.db.update(menus).set({ onlineEnabled, onlineAddress: "lunch" }).where(eq(menus.id, menuId));

function alertOf(connected = true) {
  const read = async (value: object) => {
    if (box.answer === "broken") throw new Error("unreadable");
    return value;
  };
  const customerMenuStatus = vi.fn(() => read({ status: box.answer }));
  const connection = {
    customerMenuStatus,
    status: () =>
      read({
        installation: { state: box.ended ? "revoked" : "active", replaced: box.replaced },
      }),
  };
  let steady = 0;
  const alert = createCustomerMenuAlert(
    box,
    suite.db,
    connected ? (connection as never) : undefined,
    () => {
      if (box.failing) throw new Error("unreadable");
      return box.main;
    },
    () => new Date(START),
    () => steady,
  );
  const readAt = (ms: number, clockStep = 0) => {
    steady = ms;
    return alert.source.read({ tx: suite.db, now: new Date(START + ms + clockStep) });
  };
  const at = async (ms: number, clockStep?: number) =>
    (await readAt(ms, clockStep)).map(({ code }) => code);
  return { ...alert, customerMenuStatus, readAt, at };
}

const DOWN = ["customer_menu.unreachable"];

describe("the alert that customers may be unable to open the online menu", () => {
  it("starts at five minutes, not a second before, and leads to Cloud services", async () => {
    const { source, readAt, at } = alertOf();
    expect(await at(0)).toEqual([]);
    expect(await at(FIVE_MINUTES - 1000)).toEqual([]);
    expect(await readAt(FIVE_MINUTES)).toEqual([
      {
        key: "customer_menu.unreachable",
        code: "customer_menu.unreachable",
        severity: "warning",
        since: "2026-12-23T10:00:00.000Z",
        screen: "cloud",
        params: {},
      },
    ]);
    expect(source).toMatchObject({ area: "diagnostics", permission: "system.manage" });
  });

  it("counts with no dashboard open, and the job's own work still runs", async () => {
    const { lookingFirst, at } = alertOf();
    const ran: AbortSignal[] = [];
    const { signal } = new AbortController();
    await lookingFirst(async (given) => void ran.push(given))(signal);
    expect(ran).toEqual([signal]);
    expect(await at(FIVE_MINUTES)).toEqual(DOWN);
  });

  it.each([
    ["forward", HOUR],
    ["back", -HOUR],
  ])("waits the same five minutes when the box's clock is put %s an hour", async (_way, step) => {
    const { at } = alertOf();
    await at(0);
    expect(await at(1000, step)).toEqual([]);
    expect(await at(FIVE_MINUTES - 1000, step)).toEqual([]);
    expect(await at(FIVE_MINUTES, step)).toEqual(DOWN);
  });

  it("shares one look between the job and the bell, counted from when it began", async () => {
    const { lookingFirst, customerMenuStatus, readAt } = alertOf();
    let answer!: (given: { status: string }) => void;
    customerMenuStatus.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const job = lookingFirst()(new AbortController().signal);
    await vi.waitFor(() => expect(customerMenuStatus).toHaveBeenCalledOnce());
    const bell = readAt(FIVE_MINUTES);
    answer({ status: "waiting" });
    await job;
    expect(await bell).toMatchObject([{ since: "2026-12-23T10:00:00.000Z" }]);
    expect(customerMenuStatus).toHaveBeenCalledOnce();
    await readAt(FIVE_MINUTES + 1000);
    expect(customerMenuStatus).toHaveBeenCalledTimes(2);
  });

  it("tells the bell when a shared look fails, runs the job's work, and looks again", async () => {
    const { lookingFirst, at } = alertOf();
    const work = vi.fn(async () => {});
    box.failing = true;
    const job = lookingFirst(work)(new AbortController().signal);
    await expect(at(0)).rejects.toThrow("unreadable");
    await job;
    expect(work).toHaveBeenCalledOnce();
    box.failing = false;
    expect(await at(0)).toEqual([]);
    expect(await at(FIVE_MINUTES)).toEqual(DOWN);
  });

  it("ends when the menu answers, and counts again from the next time it does not", async () => {
    const { at } = alertOf();
    await at(0);
    expect(await at(FIVE_MINUTES)).toEqual(DOWN);
    box.answer = "ready";
    expect(await at(FIVE_MINUTES + 1000)).toEqual([]);
    box.answer = "waiting";
    expect(await at(FIVE_MINUTES + 2000)).toEqual([]);
    expect(await at(2 * FIVE_MINUTES + 1000)).toEqual([]);
    expect(await at(2 * FIVE_MINUTES + 2000)).toEqual(DOWN);
  });

  it("ends when no menu is marked online", async () => {
    const { at } = alertOf();
    await at(0);
    expect(await at(FIVE_MINUTES)).toEqual(DOWN);
    await markOnline(false);
    expect(await at(FIVE_MINUTES + 1000)).toEqual([]);
  });

  it.each([
    ["with no Cloud connection to ask", false, "waiting"],
    ["when the saved connection cannot be read", true, "broken"],
  ] as const)("starts %s", async (_name, connected, given) => {
    box.answer = given;
    const { at } = alertOf(connected);
    await at(0);
    expect(await at(FIVE_MINUTES)).toEqual(DOWN);
  });

  it("says Cloud access has ended when it has", async () => {
    box.ended = true;
    const { at } = alertOf();
    await at(0);
    expect(await at(FIVE_MINUTES)).toEqual(["customer_menu.cloud_ended"]);
  });

  it("says another box took this one's place when Cloud says so", async () => {
    box.ended = box.replaced = true;
    const { at, readAt } = alertOf();
    await at(0);
    expect(await readAt(FIVE_MINUTES)).toMatchObject([
      { code: "customer_menu.box_replaced", key: "customer_menu.box_replaced", screen: "cloud" },
    ]);
  });

  it.each<[string, () => unknown]>([
    ["a menu was never online", () => markOnline(false)],
    ["the venue never joined Cloud", () => withTransaction(suite.db, forgetCloudVenueId)],
    ["it is a practice box", () => (box.environment = "preproduction")],
    ["safe mode is on", () => (box.safeMode = true)],
    ["it is a spare", () => (box.main = false)],
  ])("stays silent when %s", async (_name, arrange) => {
    await arrange();
    for (const ended of [false, true]) {
      box.ended = ended;
      const { at } = alertOf();
      await at(0);
      expect(await at(FIVE_MINUTES)).toEqual([]);
    }
  });
});
