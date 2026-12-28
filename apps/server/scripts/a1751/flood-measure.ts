import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { Agent as HttpAgent, request as httpRequest } from "node:http";
import { Agent as HttpsAgent, request as httpsRequest } from "node:https";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import {
  collectionSchedule,
  floorZones,
  openVenueDatabase,
  readVenueClock,
  saveCloudVenueId,
  saveSettings,
  serviceCommands,
  withTransaction,
} from "@waitron/db";
import { DEFAULT_MAX_UPLOAD_BYTES, prepareImage, uploadImage } from "@waitron/media";
import {
  addProductToMenu,
  createMenu,
  createProduct,
  saveCustomerMenuOnlineSettings,
} from "@waitron/menu";
import { CLOUD_DIR, CLOUD_STAFF_CERT_FILE, CLOUD_STAFF_KEY_FILE } from "@waitron/store";
import {
  COLLECTION_SETTINGS,
  resolveNewOrderZone,
  replaceMenuWeek,
  saveMenuPeriod,
} from "@waitron/venue-service";
import { loadKeyRing } from "@waitron/credentials";
import { seedZone } from "@waitron/db/testing/seed.js";
import { parseEnvFile } from "../../src/env-file.js";
import { tableCodes } from "../../src/guest-visit.js";
import { createTable } from "../../src/testing/live-table.js";
import { CUSTOMER_PHOTOS } from "../../src/customer-menu-public-view.js";
import { mintSelfSignedServerCert } from "../../src/self-signed-cert.js";
import { publishWorkingMenu } from "../../src/testing/publish-menu.js";
import {
  Client,
  confirmClock,
  counterSale,
  enrolTills,
  fromEnvFile,
  machine,
  percentile,
  round,
  seconds,
  sell,
  type CounterSale,
} from "../measure/helpers.js";

const DISHES = 200;
// What a phone photo becomes after upload preparation: `prepareImage` stores the long edge at
// 1600 pixels (`STORED_LONG_EDGE`), so drawing a rendition starts from a picture this size.
const PHOTO = { width: 1600, height: 1200 };
const ADDRESS = "flood";

const guest = () => process.env.FLOOD_MEASURE_MODE === "guest";
interface Seeded {
  zoneId?: string;
  visitor?: { code: string; label: string };
  personId: string;
  pin: string;
  seller: string;
  hostname: string;
  address: string;
  dishes: number;
}

/** A picture with a gradient and grain unique to `index`, so no two dishes share a photo. */
async function photoBytes(index: number): Promise<Uint8Array> {
  const { width, height } = PHOTO;
  const pixels = Buffer.alloc(width * height * 3);
  let seed = (index + 1) * 2654435761;
  const random = () => {
    seed = (seed * 1103515245 + 12345) >>> 0;
    return seed / 2 ** 32;
  };
  const hue = [(index * 37) % 256, (index * 91) % 256, (index * 53) % 256];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 3;
      for (let c = 0; c < 3; c++) {
        const shade = hue[c]! * 0.6 + ((x + y * (c + 1)) % 512) * 0.2;
        pixels[at + c] = Math.min(255, Math.max(0, shade + (random() - 0.5) * 40));
      }
    }
  return sharp(pixels, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 90 })
    .toBuffer();
}

async function seed(
  envFile: string,
  stateDir: string,
  standInFile: string,
  hostname: string,
  outFile: string,
) {
  const { venueId } = JSON.parse(readFileSync(standInFile, "utf8")) as { venueId: string };
  const material = mintSelfSignedServerCert({
    now: new Date(),
    hostnames: [hostname],
    ipAddresses: [],
  });
  await mkdir(join(stateDir, CLOUD_DIR), { recursive: true, mode: 0o700 });
  await writeFile(join(stateDir, CLOUD_STAFF_KEY_FILE), material.serverKeyPem, { mode: 0o600 });
  await writeFile(join(stateDir, CLOUD_STAFF_CERT_FILE), material.serverCertPem);

  const { personId, profileId, pin, cookies } = await enrolTills(envFile, ["Flood seller"]);
  const store = await openVenueDatabase(fromEnvFile(envFile, "WAITRON_VENUE_DIR"));
  let zoneId: string | undefined;
  let visitor: Seeded["visitor"];
  let storedBytes = 0;
  try {
    const db = store.venue;
    await withTransaction(db, (tx) => saveCloudVenueId(tx, venueId));
    const menu = await withTransaction(db, (tx) => createMenu(tx, { name: "Flood" }));
    for (let i = 0; i < DISHES; i++) {
      const prepared = await prepareImage(await photoBytes(i), {
        maxUploadBytes: DEFAULT_MAX_UPLOAD_BYTES,
      });
      storedBytes += prepared.bytes.byteLength;
      const name = `Flood dish ${i + 1}`;
      await withTransaction(db, async (tx) => {
        const { image } = await uploadImage(tx, { image: prepared, names: { es: name } });
        const product = await createProduct(tx, {
          name,
          categoryId: null,
          unitId: null,
          unitPrice: "5.00",
          image: image.filename,
        });
        await addProductToMenu(tx, { menuId: menu.id, productId: product.id });
      });
    }
    await withTransaction(db, async (tx) => {
      await publishWorkingMenu(tx, menu.id);
      if (guest()) {
        const counter = await resolveNewOrderZone(tx, { profileId });
        const { departmentId } = counter;
        const garden = await seedZone(tx, { name: "Flood tables", departmentId });
        zoneId = garden.id;
        await tx
          .update(floorZones)
          .set({ orderStart: "table", tableOrdering: "on" })
          .where(eq(floorZones.id, garden.id));
        const label = "Garden";
        const table = await createTable(tx, { zoneId, label });
        const ring = loadKeyRing(parseEnvFile(readFileSync(envFile, "utf8")));
        visitor = { code: (await tableCodes(tx, ring, false)).get(table.id)!, label };
        const { id: periodId } = await saveMenuPeriod(tx, departmentId, {
          name: "Guests",
          menuId: menu.id,
          onlineMenu: { menuId: menu.id },
          staffMenuIds: [],
        });
        await saveSettings(tx, COLLECTION_SETTINGS, {
          personId: null,
          expectedRevision: 0,
          doc: {
            [departmentId]: {
              enabled: true,
              zoneId: counter.zoneId,
              preparationMinutes: 1,
              intervalMinutes: 15,
              limit: 1_000_000,
            },
          },
        });
        const { dayCutover } = await readVenueClock(tx);
        await replaceMenuWeek(
          tx,
          departmentId,
          Array.from({ length: 7 }, (_, weekday) => ({
            weekday,
            slots: [{ periodId, startsAt: dayCutover, endsAt: dayCutover }],
          })),
          new Date(),
          1,
        );
      }
      await saveCustomerMenuOnlineSettings(tx, menu.id, {
        enabled: true,
        address: ADDRESS,
        photos: "large",
        styleId: null,
      });
    });
  } finally {
    await store.close();
  }
  console.log(
    `seeded ${DISHES} dishes online at /${ADDRESS}, photos ${PHOTO.width}×${PHOTO.height}, ` +
      `${Math.round(storedBytes / DISHES / 1000)} kB each as stored`,
  );

  const seeded: Seeded = {
    zoneId,
    visitor,
    personId,
    pin,
    seller: cookies[0]!,
    hostname,
    address: ADDRESS,
    dishes: DISHES,
  };
  writeFileSync(outFile, JSON.stringify(seeded, null, 2));
  console.log("enrolled one seller");
}

interface Answer {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

type Target = { socketPath: string; hostname: string } | { port: number };

/**
 * A kept-alive client: to the customer listener as the Cloud tunnel asks it (TLS over its socket,
 * under its hostname), or to the trading port over plain http.
 */
function keepAliveClient(target: Target) {
  const tls = "socketPath" in target;
  const agent = tls ? new HttpsAgent({ keepAlive: true }) : new HttpAgent({ keepAlive: true });
  const send = (tls ? httpsRequest : httpRequest) as typeof httpRequest;
  const options = tls
    ? {
        socketPath: target.socketPath,
        servername: target.hostname,
        headers: { host: target.hostname },
        rejectUnauthorized: false,
      }
    : { host: "127.0.0.1", port: target.port };
  const get = (path: string, check?: Check) =>
    new Promise<Answer>((resolve, reject) => {
      const req = send(
        {
          ...options,
          agent,
          path,
          ...(check &&
            tls && {
              method: "POST",
              headers: {
                host: target.hostname,
                origin: "https://" + target.hostname,
                ...(check.pass && { authorization: "Bearer " + check.pass }),
                "content-type": "application/json",
              },
            }),
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("end", () =>
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              body: Buffer.concat(chunks),
            }),
          );
          res.on("error", reject);
        },
      );
      req.on("error", reject);
      req.end(check?.body);
    });
  return { get, close: () => agent.destroy() };
}

interface Snapshot {
  defaultLanguage: string;
  photoUrls: Record<string, { list: string; detail: string }>;
  menu: { members: unknown[] };
}

function snapshotOf(html: string): Snapshot {
  const found =
    /<script type="application\/json" id="customer-menu-data">([\s\S]*?)<\/script>/.exec(html);
  if (found === null) throw new Error("the menu page carries no snapshot");
  return JSON.parse(found[1]!) as Snapshot;
}

function dishIds(members: unknown): string[] {
  return [...JSON.stringify(members).matchAll(/"dishId":"([0-9a-f-]{36})"/g)].map((m) => m[1]!);
}

const control = () => process.env.FLOOD_MEASURE_MODE === "control";
const BURST_PAIR = ["quiet-3", "burst"];
const BURST_KINDS = ["order", "collect-check"];
const BURST_PER_MINUTE = 480;
const BURST_LATE_MS = 250;
// A minute for each kind, then five seconds for the last replies.
const BURST_WINDOW_S = 125;
const WINDOWS = () =>
  control()
    ? ["quiet-1", "flood-1"]
    : [
        ...["quiet-1", "flood-1", "quiet-2", "flood-2"],
        ...(guest() && process.env.FLOOD_MEASURE_BURST !== "off" ? BURST_PAIR : []),
      ];

/** The customer listener answers: its socket exists and the menu page answers 200. */
async function customerMenu(socketPath: string, seeded: Seeded, phones: number) {
  for (let waited = 0; !existsSync(socketPath); waited++) {
    if (waited >= 60) throw new Error(`the customer menu socket ${socketPath} never appeared`);
    await sleep(1000);
  }
  const customer = keepAliveClient({ socketPath, hostname: seeded.hostname });
  try {
    let page = await customer.get(`/${seeded.address}`);
    for (let tries = 0; page.status !== 302 && tries < 30; tries++) {
      await sleep(1000);
      page = await customer.get(`/${seeded.address}`);
    }
    if (page.status !== 302)
      throw new Error(`/${seeded.address} answered ${page.status}, not a redirect to its language`);
    const pagePath = String(page.headers.location);
    page = await customer.get(pagePath);
    if (page.status !== 200)
      throw new Error(`customer menu page ${pagePath} answered ${page.status}`);
    const snapshot = snapshotOf(page.body.toString("utf8"));
    const images = Object.keys(snapshot.photoUrls).sort();
    const dishes = dishIds(snapshot.menu.members);
    if (images.length !== seeded.dishes || dishes.length !== seeded.dishes)
      throw new Error(`the snapshot has ${dishes.length} dishes and ${images.length} photos`);
    let check: Check | undefined;
    const passes: string[] = [];
    let collect: Check | undefined;
    let menuItemId: string | undefined;
    if (seeded.visitor) {
      const table = await customer.get("/_order/t/" + seeded.visitor.code);
      const data = snapshotOf(table.body.toString("utf8")) as Snapshot & {
        menu: { ordering: { edition: string }; members: { menuItemId: string }[] };
      };
      menuItemId = data.menu.members[0]?.menuItemId;
      if (!menuItemId) throw new Error("Missing guest dish");
      for (let i = 0; i < phones; i++) {
        const visit = await customer.get("/_order/api/visits", {
          body: JSON.stringify({ tableCode: seeded.visitor.code }),
        });
        const pass = visit.status === 200 && JSON.parse(visit.body.toString("utf8")).pass;
        if (!pass) throw new Error("Missing visitor pass");
        passes.push(pass);
      }
      const basket = {
        menuVersionId: data.menu.ordering.edition,
        expectedTotal: "5.00",
        dishes: [
          {
            kind: "dish",
            key: "a",
            quantity: 1,
            menuItemId,
            variantId: null,
            options: [],
            extras: [],
          },
        ],
      };
      const tableOrder = { bill: { newBill: { name: null, knownSeated: false } }, party: null };
      check = { body: JSON.stringify({ ...basket, table: tableOrder }) };
      const live = await customer.get("/_order/api/live/collect");
      const now = live.status === 200 && JSON.parse(live.body.toString("utf8")).now;
      if (!now) throw new Error(`collection cannot be ordered now: it answered ${live.status}`);
      const collection = { at: null, name: "Sam", email: "sam@example.org", language: "en" };
      const { menuVersionId } = now;
      collect = { body: JSON.stringify({ ...basket, menuVersionId, collection }) };
    }
    const { zoneId } = seeded;
    return { pagePath, snapshot, images, dishes, check, passes, collect, menuItemId, zoneId };
  } finally {
    customer.close();
  }
}

interface Sample {
  at: number;
  ms: number;
  ok: boolean;
  status?: number;
  error?: string;
}

async function timed(task: () => Promise<number>): Promise<Sample> {
  const at = Date.now();
  const started = performance.now();
  try {
    const status = await task();
    return { at, ms: performance.now() - started, ok: status === 200, status };
  } catch (error) {
    const message = String(error).slice(0, 200);
    const status = /answered (\d{3})/.exec(message)?.[1];
    return {
      at,
      ms: performance.now() - started,
      ok: false,
      ...(status === undefined ? {} : { status: Number(status) }),
      error: message,
    };
  }
}

/**
 * One task a second from `from`, returning no earlier than `to`; a task that overruns its second
 * delays the next tick.
 */
async function everySecond(from: number, to: number, task: () => Promise<Sample>) {
  const samples: Sample[] = [];
  let overruns = 0;
  for (let at = from; at < to; at += 1000) {
    await sleep(Math.max(0, at - Date.now()));
    samples.push(await task());
    if (Date.now() > at + 1000) overruns += 1;
  }
  await sleep(Math.max(0, to - Date.now()));
  return { samples, overruns };
}

interface FloodResult {
  /**
   * `counts`, `ok`, `firstOk`, `errors` and `took` cover only answers that ended within it. Absent
   * from files written before it.
   */
  window?: { from: number; to: number };
  counts: Record<string, Record<string, number>>;
  ok: Record<string, number>;
  firstOk: Record<string, number>;
  errors: Record<string, number>;
  /** By submission id, what each order was answered, whenever that was. */
  orders?: Record<string, number | "error" | "unanswered">;
  /** Milliseconds each answered collection request took, by kind. */
  took?: Record<string, number[]>;
  /** By kind, the burst requests sent within `BURST_LATE_MS` of their own due time. */
  onTime?: Record<string, number>;
}

interface WindowResult {
  name: string;
  from: number;
  to: number;
  warmupS: number;
  sales: Sample[];
  pictures: Sample[];
  overruns: { sales: number; pictures: number };
  flood?: FloodResult & { clients: number; photos: number; pages: number };
}

async function windowStep(name: string, seededFile: string, socketPath: string, outDir: string) {
  const seeded = JSON.parse(readFileSync(seededFile, "utf8")) as Seeded;
  const port = Number(process.env.FLOOD_MEASURE_PORT ?? "18680");
  const base = `http://127.0.0.1:${port}`;
  const warmupS = seconds("FLOOD_MEASURE_WARMUP_S", 60);
  const burst = name === "burst";
  const windowS = BURST_PAIR.includes(name)
    ? BURST_WINDOW_S
    : seconds("FLOOD_MEASURE_WINDOW_S", 300);
  const clients = burst ? 1 : Math.floor(seconds("FLOOD_MEASURE_CLIENTS", 64));
  const menu = await customerMenu(socketPath, seeded, name.startsWith("flood") ? clients : 0);

  const seller = new Client(base, seeded.seller);
  await seller.request("POST", "/api/session", { personId: seeded.personId, pin: seeded.pin });
  seller.signedInAs(seeded.personId);
  await confirmClock(seller);
  const item: CounterSale = counterSale(
    await seller.request("GET", "/api/default-service-zone/offers"),
  );
  if (menu.menuItemId) item.menuItemId = menu.menuItemId;
  const tillPictures = menu.images.map(
    (image) =>
      `/media/renditions/${menu.snapshot.photoUrls[image]!.detail.slice(CUSTOMER_PHOTOS.length)}`,
  );
  // One cycle across warm-up and window, so each restart draws the first 200 reads alike.
  let nextPicture = 0;
  const sale = () =>
    timed(async () => {
      await sell(seller, item);
      return 200;
    });
  const picture = () =>
    timed(async () => {
      const path = tillPictures[nextPicture++ % tillPictures.length]!;
      const answer = await fetch(base + path, { headers: { cookie: seller.cookie } });
      await answer.arrayBuffer();
      return answer.status;
    });
  const till = (from: number, to: number) =>
    Promise.all([everySecond(from, to, sale), everySecond(from, to, picture)]);

  const warmupFrom = Date.now();
  console.log(`${new Date(warmupFrom).toISOString()} ${name}: warm-up ${warmupS} s`);
  await till(warmupFrom, warmupFrom + warmupS * 1000);

  let flooder: ReturnType<typeof startFlood> | undefined;
  if (burst || name.startsWith("flood")) {
    const mixed = control()
      ? menu.images.map((image) => ({ kind: "photo", path: `/media/${image}` }))
      : interleave(menu);
    const requests = burst
      ? BURST_KINDS.map((kind) => mixed.find((request) => request.kind === kind)!)
      : mixed;
    flooder = startFlood(
      {
        target: control() ? { port } : { socketPath, hostname: seeded.hostname },
        requests,
        passes: menu.passes,
        clients,
        ...(burst && { perMinute: BURST_PER_MINUTE }),
      },
      join(outDir, `${name}.flood.json`),
    );
    await flooder.ready;
  }
  // The flood process must hold the window's bounds before it begins, so it sends nothing earlier
  // and counts no answer outside them.
  const from = Date.now() + 1000;
  const to = from + windowS * 1000;
  await flooder?.arm(from, to);
  console.log(`${new Date(from).toISOString()} ${name}: ${windowS} s`);
  const [sales, pictures] = await till(from, to);
  const result: WindowResult = {
    name,
    from,
    to,
    warmupS,
    sales: sales.samples,
    pictures: pictures.samples,
    overruns: { sales: sales.overruns, pictures: pictures.overruns },
  };
  if (flooder !== undefined) {
    const flood = await flooder.stop();
    const photos = burst ? 0 : control() ? menu.images.length : 2 * menu.images.length;
    const pages = burst || control() ? 0 : menu.dishes.length + 1;
    result.flood = { ...flood, clients, photos, pages };
  }
  writeFileSync(join(outDir, `${name}.json`), JSON.stringify(result));
}

/**
 * The 400 customer photo paths with the 201 pages between them, so every photo is asked early. The
 * 16 orders a round stay under the box's 300 a minute with 64 clients: it serves at most 120 photos
 * and pages a second, and a refused client waits at least one. Past 300, clients wait out the minute.
 */
function interleave(menu: Awaited<ReturnType<typeof customerMenu>>) {
  const photos = menu.images.flatMap((image) => {
    const { list, detail } = menu.snapshot.photoUrls[image]!;
    return [list, detail];
  });
  const pages = [menu.pagePath, ...menu.dishes.map((id) => `${menu.pagePath}/dish/${id}`)];
  const requests: FloodPlan["requests"] = [];
  photos.forEach((path, i) => {
    requests.push({ kind: "photo", path });
    if (menu.check && i % 10 === 0)
      requests.push(
        { kind: "live", path: "/_order/api/live/" + menu.zoneId },
        { kind: "check", path: "/_order/api/check", check: menu.check },
      );
    if (menu.collect && i % 25 === 5)
      requests.push(
        { kind: "collect-live", path: "/_order/api/live/collect" },
        { kind: "collect-check", path: "/_order/api/check", check: menu.collect },
        { kind: "order", path: "/_order/api/orders", check: menu.collect },
      );
    if (i % 2 === 1) requests.push({ kind: "page", path: pages[(i - 1) / 2]! });
  });
  for (const path of pages.slice(photos.length / 2)) requests.push({ kind: "page", path });
  return requests;
}

const COLLECTION = ["collect-live", "collect-check", "order"];

interface Check {
  pass?: string;
  body: string;
}
interface FloodPlan {
  passes: string[];
  target: Target;
  requests: { kind: string; path: string; check?: Check }[];
  clients: number;
  /** Instead of looping, each request in turn is sent this often, evenly, over a minute of its own. */
  perMinute?: number;
}

/** The flood in its own process, so its event loop never delays the till's timings. */
function startFlood(plan: FloodPlan, resultFile: string) {
  const planFile = `${resultFile}.plan`;
  writeFileSync(planFile, JSON.stringify(plan));
  const child = spawn(
    process.execPath,
    [...process.execArgv, fileURLToPath(import.meta.url), "flood", planFile, resultFile],
    { stdio: ["pipe", "pipe", "inherit"] },
  );
  const killOnExit = () => child.kill("SIGKILL");
  process.on("exit", killOnExit);
  console.log(`flood process ${child.pid}: ${plan.clients} clients`);
  const said = (word: string) =>
    new Promise<void>((resolve, reject) => {
      child.stdout.on("data", (chunk: Buffer) => {
        if (chunk.toString().includes(word)) resolve();
      });
      child.once("exit", (code) => reject(new Error(`the flood process exited ${code}`)));
    });
  const ready = said("ready");
  return {
    ready,
    arm: async (from: number, to: number) => {
      const armed = said("armed");
      child.stdin.write(`window ${from} ${to}\n`);
      await armed;
      if (Date.now() >= from) throw new Error("the flood process was armed after its window began");
    },
    stop: async (): Promise<FloodResult> => {
      const exited = once(child, "exit");
      child.kill("SIGTERM");
      await exited;
      rmSync(planFile);
      process.off("exit", killOnExit);
      return JSON.parse(readFileSync(resultFile, "utf8")) as FloodResult;
    },
  };
}

/** The driver's `window <from> <to>` line on standard input. */
async function windowMark(): Promise<{ from: number; to: number }> {
  let text = "";
  for await (const chunk of process.stdin) {
    text += String(chunk);
    const line = /^window (\d+) (\d+)\n/.exec(text);
    if (line !== null) return { from: Number(line[1]), to: Number(line[2]) };
  }
  throw new Error("the driver closed standard input before sending the window");
}

async function flood(planFile: string, resultFile: string) {
  const plan = JSON.parse(readFileSync(planFile, "utf8")) as FloodPlan;
  const stopped = new Promise((resolve) => process.once("SIGTERM", resolve));
  console.log("ready");
  const window = await windowMark();
  const { from, to } = window;
  console.log("armed");
  while (Date.now() < from) await sleep(from - Date.now());
  const client = keepAliveClient(plan.target);
  const result: FloodResult = { window, counts: {}, ok: {}, firstOk: {}, errors: {} };
  const within = (at: number) => at >= from && at <= to;
  const orders: NonNullable<FloodResult["orders"]> = (result.orders = {});
  const took: NonNullable<FloodResult["took"]> = (result.took = {});
  let next = 0;
  let stopping = false;
  const loop = async (once?: FloodPlan["requests"][number], pass?: string) => {
    do {
      const { kind, path, check: asked } = once ?? plan.requests[next++ % plan.requests.length]!;
      const id = kind === "order" ? crypto.randomUUID() : undefined;
      const check =
        id && asked
          ? { body: JSON.stringify({ ...JSON.parse(asked.body), submissionId: id }) }
          : kind === "check" && asked
            ? { body: asked.body, pass }
            : asked;
      if (id) orders[id] = "unanswered";
      const started = performance.now();
      try {
        const { status, headers, body } = await client.get(path, check);
        if (check && status === 200) {
          const reply = JSON.parse(body.toString("utf8"));
          if (
            id
              ? reply.order.total !== "5.00" || reply.order.state !== "waiting_for_payment"
              : reply.total !== "5.00" || reply.differences.length
          )
            throw new Error("Unexpected reply " + body.toString("utf8"));
        }
        const at = Date.now();
        if (stopping) return;
        if (id) orders[id] = status;
        if (within(at)) {
          const counts = (result.counts[kind] ??= {});
          counts[status] = (counts[status] ?? 0) + 1;
          if (COLLECTION.includes(kind)) (took[kind] ??= []).push(performance.now() - started);
          if (status === 200) {
            result.ok[kind] = (result.ok[kind] ?? 0) + 1;
            if (kind === "photo") result.firstOk[path] ??= at;
          }
        }
        // A refused client waits as asked, so the flood loads the box's limits rather than
        // measuring a storm of refusals.
        if (status === 429 || status === 503) {
          const retryAfter = Number(headers["retry-after"]);
          await sleep(1000 * (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 1));
        }
      } catch (error) {
        if (stopping) return;
        if (id) orders[id] = "error";
        if (!within(Date.now())) continue;
        const cause = (error as { code?: string }).code ?? String(error).slice(0, 80);
        const key = COLLECTION.includes(kind) ? `${kind}: ${cause}` : cause;
        result.errors[key] = (result.errors[key] ?? 0) + 1;
      }
    } while (!stopping && !once);
  };
  // Waiting for a signal does not keep a process alive once a burst's last reply is in.
  setInterval(() => {}, 1000);
  const { perMinute } = plan;
  if (perMinute) {
    const onTime: Record<string, number> = (result.onTime = {});
    for (const [minute, request] of plan.requests.entries())
      for (let i = 0; i < perMinute; i++) {
        const due = from + (minute + i / perMinute) * 60_000;
        await sleep(Math.max(0, due - Date.now()));
        if (Date.now() - due <= BURST_LATE_MS)
          onTime[request.kind] = (onTime[request.kind] ?? 0) + 1;
        void loop(request);
      }
  } else for (let i = 0; i < plan.clients; i++) void loop(undefined, plan.passes[i]);
  await stopped;
  stopping = true;
  writeFileSync(resultFile, JSON.stringify(result));
  client.close();
}

/** Saves the collection orders' submission ids and the number scheduled, once the server stops. */
async function held(venueDir: string, outDir: string) {
  const store = await openVenueDatabase(venueDir);
  try {
    const [ids, scheduled] = await store.venue.withReadTransaction(async (tx) => [
      await tx
        .select({ id: serviceCommands.submissionId })
        .from(serviceCommands)
        .where(eq(serviceCommands.kind, "guest.collection")),
      await tx.select({ id: collectionSchedule.orderId }).from(collectionSchedule),
    ]);
    const file = join(outDir, "orders-held.json");
    writeFileSync(file, JSON.stringify({ ids: ids.map(({ id }) => id), orders: scheduled.length }));
  } finally {
    await store.close();
  }
}

type Verdict = "PASS" | "FAIL" | "no samples" | "info" | "VALID" | "INVALID";
interface Row {
  measure: string;
  value: string | number;
  limit: string;
  result: Verdict;
}

function report(outDir: string) {
  const windows = WINDOWS().map(
    (name) => JSON.parse(readFileSync(join(outDir, `${name}.json`), "utf8")) as WindowResult,
  );
  const ms = (samples: Sample[]) => samples.filter((s) => s.ok).map((s) => s.ms);
  const inPhase = (samples: Sample[], from: number, to: number) =>
    samples.filter((s) => s.at >= from && s.at < to);
  const rows: Row[] = [];
  const validity: Row[] = [];
  const info: Row[] = [];
  const valid = (measure: string, value: string | number, limit: string, pass: boolean) =>
    validity.push({ measure, value, limit, result: pass ? "VALID" : "INVALID" });
  const empty: string[] = [];
  const drawing = { sales: 0, pictures: 0 };

  for (let pair = 0; pair < windows.length; pair += 2) {
    const quiet = windows[pair]!;
    const loud = windows[pair + 1]!;
    const flooded = loud.flood!;
    const burst = loud.name === "burst";
    const windowS = (loud.to - loud.from) / 1000;
    // A file without the flood's own window counted answers over the flood's whole life.
    const wholeFlood = flooded.window === undefined;
    const firsts = Object.values(flooded.firstOk).filter((at) => at >= loud.from && at <= loud.to);
    const allDrawn = firsts.length === flooded.photos;
    const drawnAt = allDrawn ? Math.max(...firsts) : loud.to;
    const phases = control()
      ? [{ label: "whole window", from: loud.from, to: loud.to }]
      : burst
        ? BURST_KINDS.map((kind, i) => ({
            label: kind + " minute",
            from: loud.from + i * 60_000,
            to: loud.from + (i + 1) * 60_000,
          }))
        : [
            { label: "drawing phase", from: loud.from, to: drawnAt },
            { label: "after drawing", from: drawnAt, to: loud.to },
          ];
    if (!control() && !burst) {
      drawing.sales += ms(inPhase(loud.sales, loud.from, drawnAt)).length;
      drawing.pictures += ms(inPhase(loud.pictures, loud.from, drawnAt)).length;
    }
    for (const { label, from, to } of phases)
      for (const measure of ["sales", "pictures"] as const) {
        // Till pictures draw fresh early in every window and come from memory later.
        const q = ms(
          inPhase(quiet[measure], quiet.from + (from - loud.from), quiet.from + (to - loud.from)),
        );
        const f = ms(inPhase(loud[measure], from, to));
        const what = `${measure === "sales" ? "Sale" : "Till picture"}, ${loud.name} ${label} vs ${quiet.name} same span`;
        if (q.length === 0) empty.push(`${quiet.name} ${label} ${measure}`);
        if (f.length === 0) empty.push(`${loud.name} ${label} ${measure}`);
        const [q95, q50, f95, f50] = [
          percentile(q, 0.95),
          percentile(q, 0.5),
          percentile(f, 0.95),
          percentile(f, 0.5),
        ];
        const limit95 = Math.max(q95 * 1.2, q95 + 25);
        const judge = (pass: boolean): Verdict =>
          q.length === 0 || f.length === 0 ? "no samples" : pass ? "PASS" : "FAIL";
        rows.push({
          measure: `${what}: p95 over ${f.length} (ms)`,
          value: round(f95),
          limit: `≤ ${round(limit95)} (${quiet.name} same span p95 ${round(q95)} over ${q.length})`,
          result: judge(f95 <= limit95),
        });
        rows.push({
          measure: `${what}: p50 (ms)`,
          value: round(f50),
          limit: `≤ ${round(q50 + 10)} (${quiet.name} same span p50 ${round(q50)})`,
          result: judge(f50 <= q50 + 10),
        });
      }
    const answered = (flooded.ok.page ?? 0) + (flooded.ok.photo ?? 0);
    if (guest() && !burst)
      for (const kind of ["live", "check", ...COLLECTION])
        valid(
          loud.name + " successful " + kind,
          flooded.ok[kind] ?? 0,
          "> 0",
          (flooded.ok[kind] ?? 0) > 0,
        );
    for (const kind of burst ? BURST_KINDS : guest() ? COLLECTION : []) {
      const onTime = flooded.onTime?.[kind] ?? 0;
      const { 200: ok = 0, 429: refused = 0, ...others } = flooded.counts[kind] ?? {};
      if (burst) {
        const limit = `= ${BURST_PER_MINUTE}`;
        const all = (count: number) => count === BURST_PER_MINUTE;
        valid(`burst ${kind}: sent ≤ ${BURST_LATE_MS} ms late`, onTime, limit, all(onTime));
        const measure = `burst ${kind}: answered 200 within the window`;
        rows.push({ measure, value: ok, limit, result: all(ok) ? "PASS" : "FAIL" });
      }
      const errors = Object.entries(flooded.errors).filter(([key]) => key.startsWith(kind + ":"));
      const took = flooded.took?.[kind] ?? [];
      info.push({
        measure: `${loud.name} ${kind}: answered 200 / refused 429 / failed; p50, p95 and longest reply (ms)`,
        value: `${ok} / ${refused} / ${JSON.stringify({ ...others, ...Object.fromEntries(errors) })}; ${round(percentile(took, 0.5))}, ${round(percentile(took, 0.95))}, ${round(took.reduce((a, b) => Math.max(a, b), 0))}`,
        limit: "—",
        result: "info",
      });
    }
    if (burst) continue;
    const span = wholeFlood
      ? "over the whole flood (file predates in-window counts)"
      : "within the window";
    info.push(
      {
        measure: `${loud.name} flood answers by kind and status ${span} (${flooded.clients} clients)`,
        value: JSON.stringify(flooded.counts),
        limit: "—",
        result: "info",
      },
      {
        measure: `${loud.name} flood errors`,
        value: JSON.stringify(flooded.errors),
        limit: "—",
        result: "info",
      },
      {
        measure: `${loud.name} successful (200) answers per second ${span}`,
        value: round(answered / windowS),
        limit: "—",
        result: "info",
      },
      {
        measure: `${loud.name} ${control() ? "distinct originals" : "photos drawn: distinct photo paths"} answered 200`,
        value: firsts.length,
        limit: `of ${flooded.photos}`,
        result: "info",
      },
    );
    if (!control()) {
      info.push({
        measure: `${loud.name} drawing phase length (s)`,
        value: allDrawn ? round((drawnAt - loud.from) / 1000, 1) : "not finished",
        limit: "—",
        result: "info",
      });
      valid(
        `${loud.name}: customer photo paths answered 200 within the window`,
        firsts.length,
        `= ${flooded.photos}`,
        allDrawn,
      );
      valid(
        `${loud.name}: successful page and photo answers per second ${span}`,
        round(answered / windowS),
        "≥ 20",
        answered / windowS >= 20,
      );
    }
  }
  const saleFailures = windows.flatMap((w) => w.sales.filter((s) => !s.ok));
  rows.push({
    measure: `Sales that failed, all windows (${windows.reduce((n, w) => n + w.sales.length, 0)} sales)`,
    value: saleFailures.length,
    limit: "= 0",
    result: saleFailures.length === 0 ? "PASS" : "FAIL",
  });
  if (guest()) {
    const box = JSON.parse(readFileSync(join(outDir, "orders-held.json"), "utf8")) as {
      ids: string[];
      orders: number;
    };
    const sent = Object.assign({}, ...windows.map((w) => w.flood?.orders ?? {})) as NonNullable<
      FloodResult["orders"]
    >;
    const ids = new Set(box.ids);
    const answered = Object.keys(sent).filter((id) => sent[id] === 200);
    const edge = box.ids.filter((id) => sent[id] === "unanswered").length;
    const lost = answered.filter((id) => !ids.has(id)).length;
    const extra = box.ids.filter((id) => sent[id] !== 200 && sent[id] !== "unanswered");
    const agree = lost === 0 && extra.length === 0 && box.orders === box.ids.length;
    rows.push({
      measure: `Orders the box holds: ${box.orders}; orders answered 200: ${answered.length}; held but unanswered when a flood stopped: ${edge}`,
      value: `${lost} answered but not held; ${extra.length} held after another answer ${JSON.stringify(extra.map((id) => sent[id] ?? "never sent"))}`,
      limit: "0 of each",
      result: agree ? "PASS" : "FAIL",
    });
  }
  for (const w of windows) {
    const failed = w.pictures.filter((s) => !s.ok);
    const statuses: Record<string, number> = {};
    for (const s of failed)
      statuses[s.status ?? s.error!] = (statuses[s.status ?? s.error!] ?? 0) + 1;
    info.push(
      {
        measure: `${w.name} till picture failures (of ${w.pictures.length})`,
        value: `${failed.length} ${JSON.stringify(statuses)}`,
        limit: "—",
        result: "info",
      },
      {
        measure: `${w.name} overruns (sales / pictures)`,
        value: `${w.overruns.sales} / ${w.overruns.pictures}`,
        limit: "—",
        result: "info",
      },
    );
  }
  if (!control()) {
    valid("Successful sales in both drawing phases", drawing.sales, "≥ 60", drawing.sales >= 60);
    valid(
      "Successful till pictures in both drawing phases",
      drawing.pictures,
      "≥ 60",
      drawing.pictures >= 60,
    );
  }
  valid(
    "Phases with no successful samples",
    empty.join(", ") || "none",
    "none",
    empty.length === 0,
  );

  const invalid = validity.some((row) => row.result === "INVALID");
  const failed = rows.some((row) => row.result === "FAIL");
  const saleRowFailed = rows.some(
    (row) => row.measure.startsWith("Sale,") && row.result === "FAIL",
  );
  const overall = invalid ? "INVALID" : failed ? "FAIL" : "PASS";
  const first = control()
    ? invalid
      ? "# Customer flood control (A1751): INVALID"
      : saleRowFailed
        ? "# Customer flood control (A1751): the measurement SEES a slowdown"
        : "# Customer flood control (A1751): the measurement is BLIND: no slowdown seen"
    : `# Customer flood (A1751): overall ${overall}`;
  const loud = windows[1]!.flood!;
  const header = {
    ...machine(),
    mode: control() ? "control" : guest() ? "guest" : "default",
    clients: loud.clients,
    floodTarget: control()
      ? `${loud.photos} original photos on the trading port`
      : `${loud.photos} customer photos and ${loud.pages} pages on the customer socket`,
    windows: windows.map((w) => ({
      name: w.name,
      warmupS: w.warmupS,
      seconds: round((w.to - w.from) / 1000, 1),
      sales: w.sales.length,
      pictures: w.pictures.length,
    })),
  };
  const table = (list: Row[]) => [
    "| Measure | Value | Limit | Result |",
    "| --- | --- | --- | --- |",
    ...list.map((row) => `| ${row.measure} | ${row.value} | ${row.limit} | ${row.result} |`),
  ];
  const markdown = [
    first,
    "",
    `- Commit: ${header.commit}`,
    `- Processor: ${header.cpu}; memory ${header.totalMemoryGb} GB (1 GB = 1e9 bytes)`,
    `- Runtime: ${header.runtime}`,
    `- Flood: ${header.clients} clients in a closed loop, ${header.floodTarget}`,
    `- Windows, each after a restart and a till-only warm-up: ${header.windows.map((w) => `${w.name} ${w.seconds} s after ${w.warmupS} s (${w.sales} sales, ${w.pictures} till pictures)`).join("; ")}`,
    "",
    ...table(rows),
    "",
    ...table(validity),
    "",
    ...table(info),
    "",
    "A flood value over its limit, computed from the same span of the quiet window before it (timed",
    "from each window's start, after the same warm-up), shows FAIL; any FAIL makes the run FAIL, and",
    "any INVALID row makes it INVALID whatever the rows show. Till picture failures and the rows",
    "marked info are information only.",
    "",
    ...(guest()
      ? [
          "Orders held are read from the box's database after the last window and matched to the replies",
          "by submission id, over each flood's whole life. The only orders that row allows without a reply",
          "are those still waiting for one when their flood was stopped. Nothing is paid or emailed.",
          ...(windows.at(-1)!.name === "burst"
            ? [
                "The burst is not part of that closed loop: one sender's requests, each due 125 ms after the",
                "last, on a host allowing 600 of each a minute, not 300.",
              ]
            : []),
          "",
        ]
      : []),
  ].join("\n");
  writeFileSync(
    join(outDir, "flood-report.json"),
    JSON.stringify({ header, overall: first, rows, validity, info }, null, 2),
  );
  writeFileSync(join(outDir, "flood-report.md"), markdown);
  console.log(markdown);
  const pass = control() ? !invalid && saleRowFailed : overall === "PASS";
  if (!pass) process.exitCode = 1;
}

const [command, ...args] = process.argv.slice(2);
if (command === "seed" && args.length === 5)
  await seed(args[0]!, args[1]!, args[2]!, args[3]!, args[4]!);
else if (command === "window" && args.length === 4)
  await windowStep(args[0]!, args[1]!, args[2]!, args[3]!);
else if (command === "flood" && args.length === 2) await flood(args[0]!, args[1]!);
else if (command === "held" && args.length === 2) await held(args[0]!, args[1]!);
else if (command === "report" && args.length === 1) report(args[0]!);
else {
  console.error(
    "usage: flood-measure.ts seed <dev env file> <state folder> <stand-in ready file> <hostname> <seeded.json> | window <name> <seeded.json> <customer socket> <results> | flood <plan file> <result file> (started by window) | held <venue folder> <results> | report <results>",
  );
  process.exitCode = 2;
}
process.exit();
