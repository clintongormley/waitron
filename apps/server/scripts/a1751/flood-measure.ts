import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { Agent, request as httpsRequest } from "node:https";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import sharp from "sharp";
import { openVenueDatabase, saveCloudVenueId, withTransaction } from "@waitron/db";
import { DEFAULT_MAX_UPLOAD_BYTES, prepareImage, uploadImage } from "@waitron/media";
import {
  addProductToMenu,
  createMenu,
  createProduct,
  saveCustomerMenuOnlineSettings,
} from "@waitron/menu";
import { CLOUD_STAFF_CERT_FILE, CLOUD_STAFF_KEY_FILE } from "@waitron/store";
import { CUSTOMER_PHOTOS } from "../../src/customer-menu-public-view.js";
import { mintSelfSignedServerCert } from "../../src/self-signed-cert.js";
import { publishWorkingMenu } from "../../src/testing/publish-menu.js";
import { Client, confirmClock, enrolTills, fromEnvFile } from "../measure/helpers.js";

const DISHES = 200;
// What a phone photo becomes after upload preparation: `prepareImage` stores the long edge at
// 1600 pixels (`STORED_LONG_EDGE`), so drawing a rendition starts from a picture this size.
const PHOTO = { width: 1600, height: 1200 };
const ADDRESS = "flood";

interface Seeded {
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
  await mkdir(join(stateDir, "cloud"), { recursive: true, mode: 0o700 });
  await writeFile(join(stateDir, CLOUD_STAFF_KEY_FILE), material.serverKeyPem, { mode: 0o600 });
  await writeFile(join(stateDir, CLOUD_STAFF_CERT_FILE), material.serverCertPem);

  const store = await openVenueDatabase(fromEnvFile(envFile, "WAITRON_VENUE_DIR"));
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

  const { personId, pin, cookies } = await enrolTills(envFile, ["Flood seller"]);
  const seeded: Seeded = {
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

/** Asks the customer listener as the Cloud tunnel would: TLS over its socket, under its hostname. */
function customerClient(socketPath: string, hostname: string) {
  const agent = new Agent({ keepAlive: true });
  const get = (path: string) =>
    new Promise<Answer>((resolve, reject) => {
      const req = httpsRequest(
        {
          agent,
          socketPath,
          path,
          servername: hostname,
          headers: { host: hostname },
          rejectUnauthorized: false,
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
      req.end();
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

async function prove(seededFile: string, socketPath: string): Promise<void> {
  const seeded = JSON.parse(readFileSync(seededFile, "utf8")) as Seeded;
  const base = `http://127.0.0.1:${process.env.FLOOD_MEASURE_PORT ?? "18680"}`;
  const failures: string[] = [];
  const check = (what: string, status: number) => {
    console.log(`${status} ${what}`);
    if (status !== 200) failures.push(`${what} answered ${status}`);
  };

  for (let waited = 0; !existsSync(socketPath); waited++) {
    if (waited >= 60) throw new Error(`the customer menu socket ${socketPath} never appeared`);
    await sleep(1000);
  }
  const customer = customerClient(socketPath, seeded.hostname);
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
    check(`customer menu page ${pagePath}`, page.status);
    if (page.status !== 200) throw new Error(failures.join("; "));
    const snapshot = snapshotOf(page.body.toString("utf8"));
    const images = Object.keys(snapshot.photoUrls);
    const dishes = dishIds(snapshot.menu.members);
    console.log(`snapshot: ${dishes.length} dishes, ${images.length} with photos`);
    if (images.length < seeded.dishes)
      failures.push(`the snapshot has ${images.length} photos, not ${seeded.dishes}`);
    const dish = await customer.get(`${pagePath}/dish/${dishes[0]}`);
    check(`customer dish page ${pagePath}/dish/${dishes[0]}`, dish.status);
    const image = images[0]!;
    const photo = await customer.get(snapshot.photoUrls[image]!.list);
    check(
      `customer photo ${snapshot.photoUrls[image]!.list} (${photo.body.length} bytes)`,
      photo.status,
    );

    const seller = new Client(base, seeded.seller);
    await seller.request("POST", "/api/session", { personId: seeded.personId, pin: seeded.pin });
    seller.signedInAs(seeded.personId);
    await confirmClock(seller);
    const tillPath = `/media/renditions/${snapshot.photoUrls[image]!.detail.slice(CUSTOMER_PHOTOS.length)}`;
    for (const path of [tillPath, `/media/${image}`]) {
      const answer = await fetch(base + path, { headers: { cookie: seller.cookie } });
      const bytes = (await answer.arrayBuffer()).byteLength;
      check(`trading port ${path} (${bytes} bytes)`, answer.status);
    }
  } finally {
    customer.close();
  }
  if (failures.length > 0) throw new Error(failures.join("; "));
  console.log("proved: the customer listener and both till picture routes answer");
}

const [command, ...args] = process.argv.slice(2);
if (command === "seed" && args.length === 5)
  await seed(args[0]!, args[1]!, args[2]!, args[3]!, args[4]!);
else if (command === "prove" && args.length === 2) await prove(args[0]!, args[1]!);
else {
  console.error(
    "usage: flood-measure.ts seed <dev env file> <state folder> <stand-in ready file> <hostname> <seeded.json> | prove <seeded.json> <customer socket>",
  );
  process.exitCode = 2;
}
process.exit();
