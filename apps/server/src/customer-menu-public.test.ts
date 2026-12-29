import { setPhonePaymentForTest } from "./testing/payment-settings.js";
import { customerMenuOriginFor } from "./cloud-customer-menu.js";
import { guestBuild } from "./testing/guest-build.js";
import { request as httpRequest } from "node:http";
import { serve } from "@hono/node-server";
import { tableCodes } from "./guest-visit.js";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { request } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkServerIdentity } from "node:tls";
import {
  CORE_CHANGE_SOURCES,
  CORE_MIGRATIONS,
  billDepartures,
  customerMenuStyles,
  departments,
  deployment,
  diningTables,
  floorZones,
  parties,
  partyTables,
  products,
  installChangeFeed,
  stampDeployment,
  subscribeToChanges,
  withTransaction,
} from "@waitron/db";
import { seedWorkingOrder, seedPerson, seedVenue, seedZone } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { MEDIA_CHANGE_SOURCES, uploadImage } from "@waitron/media";
import { samplePreparedImage } from "@waitron/media/testing/sample-image.js";
import {
  addProductToMenu,
  addProducts,
  createMenu,
  createSectionIn,
  createProduct,
  readCustomerMenuStyles,
  writeCustomerMenuStyle,
  MENU_CHANGE_SOURCES,
  previewMenu,
  publishMenu,
  queueMenuPublication,
  readMenuStructure,
  saveCustomerMenuOnlineSettings,
  updateMenuDetails,
  writeContentLanguages,
} from "@waitron/menu";
import * as menuPackage from "@waitron/menu";
import { AppError, type CustomerMenuPhotoSize } from "@waitron/shared";
import { replaceZoneClosedWeek, replaceMenuWeek, saveMenuPeriod } from "@waitron/venue-service";
import { eq } from "drizzle-orm";

import sharp from "sharp";
import { expect, it, onTestFinished, vi } from "vitest";
import { createCustomerMenuApp, startCustomerMenuListener } from "./customer-menu-public.js";
import { customerMenuTestFont } from "./testing/customer-menu-font.js";
import { mintSelfSignedServerCert } from "./self-signed-cert.js";
import * as guestTable from "./guest-table.js";
import { guestTableHeader } from "./guest-table.js";
import { createPublicMenuView } from "./customer-menu-public-view.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const online = { enabled: true, address: "lunch", photos: "small", styleId: null } as const;

async function fixture(
  withPhoto = false,
  {
    inSection = false,
    photos = online.photos,
    photoWidth = 24,
  }: { inSection?: boolean; photos?: CustomerMenuPhotoSize; photoWidth?: number } = {},
) {
  await installChangeFeed(suite.db, [
    ...CORE_CHANGE_SOURCES,
    ...MENU_CHANGE_SOURCES,
    ...MEDIA_CHANGE_SOURCES,
  ]);
  await seedVenue(suite.db, { name: 'Venue & "Terrace"' });
  const prepared = withPhoto ? await samplePreparedImage({ width: photoWidth }) : undefined;
  const { menu, person, photo, productId } = await withTransaction(suite.db, async (tx) => {
    const person = await seedPerson(tx);
    await tx.insert(customerMenuStyles).values({
      name: "Default",
      nameKey: "default",
      isDefault: true,
      appearance: {},
    });
    await writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "es"] });
    const menu = await createMenu(tx, { name: "Lunch", names: { en: "Lunch", es: "Menu" } });
    const photo = prepared
      ? (await uploadImage(tx, { image: prepared, names: { en: "Soup" } })).image
      : null;
    let productId: string | undefined;
    if (photo) {
      const product = await createProduct(tx, {
        name: "Soup",
        customerName: { es: 'Soup "Special"' },
        categoryId: null,
        unitId: null,
        unitPrice: "5.00",
        image: photo.filename,
      });
      productId = product.id;
      if (inSection) {
        const { rootSectionId } = await readMenuStructure(tx, menu.id);
        const section = await createSectionIn(tx, rootSectionId, { internalName: "Starters" });
        await addProducts(tx, section.id, [product.id]);
      } else await addProductToMenu(tx, { menuId: menu.id, productId: product.id });
    }
    await publishMenu(tx, menu.id, (await previewMenu(tx, menu.id)).hash, person);
    await saveCustomerMenuOnlineSettings(tx, menu.id, { ...online, photos });
    return { menu, person, photo, productId };
  });
  const view = createPublicMenuView(suite.db, "en");
  onTestFinished(() => view.close());
  return { menu, person, photo, productId, view };
}

it("serves only the chosen logo with dish photos off, then withdraws it", async () => {
  const { menu, photo, view } = await fixture(true, { photos: "none" });
  const logo = await samplePreparedImage({ width: 42 });
  const filename = await withTransaction(suite.db, async (tx) => {
    const { image } = await uploadImage(tx, { image: logo, names: { en: "Logo" } });
    await tx
      .update(customerMenuStyles)
      .set({ logoImage: image.filename })
      .where(eq(customerMenuStyles.isDefault, true));
    return image.filename;
  });
  const app = createCustomerMenuApp(
    await guestBuild(),
    view,
    async () => true,
    () => {},
  );
  const snapshot = (await view.read()).menus.get("lunch")?.get("en");
  expect(snapshot?.appearance?.logoImage).toBe(filename);
  expect(snapshot?.photoUrls[photo!.filename]).toBeUndefined();
  const logoUrl = snapshot!.logoUrl!;
  expect(logoUrl).toMatch(/^\/_customer-menu\/photos\//);
  const response = await ask(app, logoUrl);
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/webp");
  await withTransaction(suite.db, (tx) =>
    saveCustomerMenuOnlineSettings(tx, menu.id, { ...online, enabled: false }),
  );
  expect((await ask(app, logoUrl)).status).toBe(404);
});

it("serves separate recipes when a dish photo is also the menu logo", async () => {
  const { menu, photo, view } = await fixture(true);
  await withTransaction(suite.db, async (tx) => {
    await tx
      .update(customerMenuStyles)
      .set({ logoImage: photo!.filename })
      .where(eq(customerMenuStyles.isDefault, true));
  });
  const snapshot = (await view.read()).menus.get("lunch")?.get("en");
  const dish = snapshot!.photoUrls[photo!.filename]!;
  const logo = snapshot!.logoUrl!;
  expect(logo).toContain("/display/");
  const app = createCustomerMenuApp(
    await guestBuild(),
    view,
    async () => true,
    () => {},
  );
  for (const url of [dish.list, dish.detail, logo]) expect((await ask(app, url)).status).toBe(200);
  await withTransaction(suite.db, (tx) =>
    saveCustomerMenuOnlineSettings(tx, menu.id, { ...online, photos: "none" }),
  );
  expect((await ask(app, dish.list)).status).toBe(404);
  expect((await ask(app, dish.detail)).status).toBe(404);
  expect((await ask(app, logo)).status).toBe(200);
});

it("redraws the published text after a new edition and removes an address switched off", async () => {
  const { menu, person, view } = await fixture();
  const english = async () => (await view.read()).menus.get("lunch")?.get("en")?.menu.name;
  expect(await english()).toBe("Lunch");
  await withTransaction(suite.db, (tx) =>
    updateMenuDetails(tx, menu.id, { names: { en: "Dinner", es: "Menu" } }),
  );
  expect(await english()).toBe("Lunch");
  await withTransaction(suite.db, async (tx) =>
    publishMenu(tx, menu.id, (await previewMenu(tx, menu.id)).hash, person),
  );
  expect(await english()).toBe("Dinner");
  await withTransaction(suite.db, (tx) =>
    saveCustomerMenuOnlineSettings(tx, menu.id, { ...online, enabled: false }),
  );
  expect(await english()).toBeUndefined();
});

it("serves a scheduled edition at its due time before the activation job writes", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const startsAt = Date.now();
  const { menu, person, view } = await fixture();
  const due = startsAt + 60_000;
  await withTransaction(suite.db, async (tx) => {
    await updateMenuDetails(tx, menu.id, { names: { en: "Dinner", es: "Menu" } });
    await queueMenuPublication(
      tx,
      menu.id,
      (await previewMenu(tx, menu.id)).hash,
      new Date(due),
      person,
    );
  });
  const english = async () => (await view.read()).menus.get("lunch")?.get("en")?.menu.name;
  vi.setSystemTime(due - 1);
  expect(await english()).toBe("Lunch");
  vi.setSystemTime(due);
  expect(await english()).toBe("Dinner");
});

it("refreshes enabled languages and the prepared style without republishing", async () => {
  const { menu, view } = await fixture();
  expect((await view.read()).menus.get("lunch")?.get("es")?.menu.name).toBe("Menu");
  await withTransaction(suite.db, async (tx) => {
    await writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en"] });
    const [style] = await readCustomerMenuStyles(tx, menu.id);
    await writeCustomerMenuStyle(tx, menu.id, style!.id, { pageColor: "#101216" });
  });
  const snapshots = (await view.read()).menus.get("lunch");
  expect([...snapshots!.keys()]).toEqual(["en"]);
  expect(snapshots?.get("en")?.appearance).toMatchObject({
    scheme: "dark",
    tokens: { "--wt-color-bg": "#101216" },
  });
});

it("serves the saved named style without publishing another menu edition", async () => {
  const { menu, view } = await fixture();
  const appearance = async () => (await view.read()).menus.get("lunch")?.get("en")?.appearance;
  expect((await appearance())?.tokens["--wt-color-bg"]).not.toBe("#1f2928");
  await withTransaction(suite.db, async (tx) => {
    const [style] = await tx
      .insert(customerMenuStyles)
      .values({ name: "Terrace", nameKey: "terrace", appearance: { pageColor: "#1f2928" } })
      .returning();
    await saveCustomerMenuOnlineSettings(tx, menu.id, { ...online, styleId: style!.id });
  });
  expect(await appearance()).toMatchObject({
    scheme: "dark",
    tokens: { "--wt-color-bg": "#1f2928" },
  });
});

it("renders only the exact public photo recipe and withdraws it when photos are turned off", async () => {
  const { menu, photo, view } = await fixture(true);
  const path = `/_customer-menu/photos/v1/${photo!.filename}/square/5000-5000-100.webp`;
  expect((await view.read()).menus.get("lunch")?.get("en")?.photoUrls).toEqual({
    [photo!.filename]: {
      list: path,
      detail: `/_customer-menu/photos/v2/${photo!.filename}/till/5000-5000-100.webp`,
    },
  });
  expect(await view.readPhoto(path.replace("/square/", "/display/"))).toBeNull();
  expect(
    Buffer.from((await view.readPhoto(path))!)
      .subarray(8, 12)
      .toString(),
  ).toBe("WEBP");
  await withTransaction(suite.db, (tx) =>
    saveCustomerMenuOnlineSettings(tx, menu.id, { ...online, photos: "none" }),
  );
  expect(await view.readPhoto(path)).toBeNull();
});

async function putDinnerOnline(person: string, names?: { en: string; es?: string }) {
  await withTransaction(suite.db, async (tx) => {
    const dinner = await createMenu(tx, { name: "Dinner", names });
    await publishMenu(tx, dinner.id, (await previewMenu(tx, dinner.id)).hash, person);
    await saveCustomerMenuOnlineSettings(tx, dinner.id, { ...online, address: "dinner" });
  });
}

const cloudOrigin = "https://cloud.example";
const cloudApp = (
  root: string,
  view: Parameters<typeof createCustomerMenuApp>[1],
  cloudOrigin?: string,
  publicOrigin?: () => Promise<string | undefined>,
) =>
  createCustomerMenuApp(
    root,
    view,
    async () => true,
    () => {},
    undefined,
    publicOrigin,
    cloudOrigin,
  );

async function httpsFixture(
  publicOrigin = async (): Promise<string | undefined> => "https://guest.example",
  photoWidth?: number,
) {
  const f = await fixture(true, { inSection: true, photoWidth });
  const stateDir = await mkdtemp(join(tmpdir(), "wt-customer-"));
  onTestFinished(() => rm(stateDir, { recursive: true, force: true }));
  const hostname = "staff.waitron.local";
  const socketPath = join(stateDir, "customer-menu.sock");
  const root = await guestBuild();
  await mkdir(join(stateDir, "cloud"));
  await writeFile(join(root, "THIRD-PARTY-NOTICES.txt"), "Notices");
  let ca: string;
  async function install() {
    const cert = mintSelfSignedServerCert({
      now: new Date(),
      hostnames: [hostname],
      ipAddresses: [],
    });
    await writeFile(join(stateDir, "cloud/staff.key"), cert.serverKeyPem);
    await writeFile(join(stateDir, "cloud/staff.crt"), cert.serverCertPem);
    ca = cert.caCertPem;
  }
  await install();
  let remoteAccess = true;
  let serving = true;
  const listener = startCustomerMenuListener(
    { root, socketPath, stateDir },
    f.view,
    () => {},
    async () => remoteAccess,
    () => serving,
    publicOrigin,
  );
  onTestFinished(() => listener?.close());
  expect(listener?.isListening()).toBe(true);
  return {
    ...f,
    setRemoteAccess(enabled: boolean) {
      remoteAccess = enabled;
    },
    stepDown: () => {
      serving = false;
    },
    async renew() {
      await install();
      listener!.checkNow();
    },
    ask(path: string, method = "GET", host = hostname, servername = hostname) {
      return new Promise<{ status: number; body: string; headers: Record<string, unknown> }>(
        (resolve, reject) => {
          const req = request(
            {
              socketPath,
              path,
              method,
              servername,
              checkServerIdentity: (_name, certificate) =>
                checkServerIdentity(hostname, certificate),
              ca,
              agent: false,
              headers: { Host: host },
            },
            async (res) => {
              let body = "";
              for await (const chunk of res) body += chunk;
              resolve({ status: res.statusCode!, body, headers: res.headers });
            },
          );
          req
            .on("error", reject)
            .setTimeout(4000, () => req.destroy(new Error("Customer request timed out")));
          req.end();
        },
      );
    },
  };
}

it("distinguishes a menu named en from the English front page and keeps printed aliases", async () => {
  const { menu, view, person } = await fixture();
  await withTransaction(suite.db, async (tx) => {
    await writeContentLanguages(tx, { defaultLanguage: "es", languages: ["es", "en"] });
    await saveCustomerMenuOnlineSettings(tx, menu.id, { ...online, address: "en" });
  });
  const app = createCustomerMenuApp(
    await guestBuild(),
    view,
    async () => true,
    () => {},
  );
  const redirects = async (path: string, target: string) => {
    const response = await ask(app, path);
    expect(response.status, path).toBe(302);
    expect(response.headers.get("location"), path).toBe(target);
  };
  await redirects("/menu/en", "/carta/en");
  await redirects("/carta/en", "/es/carta/en");
  await redirects("/carta", "/es/carta/en");
  await redirects("/en/carta/en", "/en/menu/en");
  await redirects("/en", "/en/menu/en");
  await putDinnerOnline(person);
  for (const path of ["/en", "/en/menu"]) {
    const front = await ask(app, path);
    expect(front.status).toBe(200);
    const html = await front.text();
    expect(html).toContain('"front":');
    expect(html).toContain('"address":"en"');
    expect(html).toContain('"address":"dinner"');
    expect(html).not.toContain('"ordering":');
  }
  for (const path of ["/dinner", "/dinner/en", "/en/menu/en/extra", "/fr"])
    expect((await ask(app, path)).status, path).toBe(404);
});

it("serves a language-first dish preview and preserves the dish across a word redirect", async () => {
  const { menu, view, productId } = await fixture(true);
  await withTransaction(suite.db, (tx) =>
    saveCustomerMenuOnlineSettings(tx, menu.id, { ...online, address: "comida" }),
  );
  const app = createCustomerMenuApp(
    await guestBuild(),
    view,
    async () => true,
    () => {},
  );
  const path = `/en/menu/comida/dish/${productId}`;
  expect((await ask(app, `/en/carta/comida/dish/${productId}`)).headers.get("location")).toBe(path);
  const dish = await ask(app, path);
  expect(dish.status).toBe(200);
  expect(await dish.text()).toContain('property="og:title" content="Soup"');
});

it("serves the guest snapshot and exact HTTPS reads, with relative redirects and no staff routes", async () => {
  const { ask } = await httpsFixture();
  for (const path of ["/", "/menu/lunch"])
    expect(await ask(path)).toMatchObject({ status: 302, headers: { location: "/en/menu/lunch" } });
  expect(await ask("/es/carta/lunch")).toMatchObject({
    status: 200,
    body: expect.stringContaining('"language":"es"'),
    headers: { "cache-control": "public, max-age=60" },
  });
  expect(await ask("/es/carta/lunch", "HEAD")).toMatchObject({ status: 200, body: "" });
  expect(await ask("/_customer-menu/assets/menu-123.js")).toMatchObject({
    status: 200,
    body: "export {};",
    headers: { "cache-control": "public, max-age=31536000, immutable" },
  });
  for (const path of [
    "/management-api/session",
    "/management-api/session?source=social",
    "/fr/menu/lunch",
    "/en/menu/lunch/dish/1",
    "/en/menu/lunch/dish/E63762B0-DA86-4F4E-920B-23DE0E97AB33",
    "/en/menu/lunch/dish/10000000-0000-4000-8000-000000000001/",
    "/fr/menu/lunch/dish/10000000-0000-4000-8000-000000000001",
    "/_customer-menu/THIRD-PARTY-NOTICES.txt",
    "/_customer-menu/assets/menu-456.js",
  ])
    expect((await ask(path)).status, path).toBe(404);
  expect((await ask("/en/menu/lunch", "POST")).status).toBe(404);
  expect((await ask("/en/menu/lunch", "GET", "other.waitron.local")).status).toBe(404);
  expect(
    (await ask("/en/menu/lunch", "GET", "staff.waitron.local", "other.waitron.local")).status,
  ).toBe(404);
});

it("previews the saved menu link with the venue's name and the preview photo", async () => {
  const { ask, photo } = await httpsFixture();
  const saved = await ask((await ask("/menu/lunch")).headers.location as string);
  expect(saved.status).toBe(200);
  expect(saved.body).toContain('<meta property="og:title" content="Lunch">');
  expect(saved.body).toContain(
    '<meta property="og:description" content="Venue &amp; &quot;Terrace&quot;">',
  );
  expect(saved.body).toContain(
    '<meta property="og:url" content="https://guest.example/en/menu/lunch">',
  );
  expect(saved.body).toContain(
    `<meta property="og:image" content="https://guest.example/_customer-menu/photos/v1/${photo!.filename}/preview/5000-5000-100.webp">`,
  );
});

it("shares the published dish in its language over HTTPS", async () => {
  const { ask, productId, photo } = await httpsFixture();
  const path = `/es/carta/lunch/dish/${productId}`;
  const dish = await ask(path);
  expect(dish.status).toBe(200);
  expect(dish.body).toContain("<title>Soup &quot;Special&quot;</title>");
  expect(dish.body).toContain('<meta property="og:title" content="Soup &quot;Special&quot;">');
  expect(dish.body).toContain('<meta property="og:description" content="Menu">');
  expect(dish.body).toContain(
    '<meta property="og:site_name" content="Venue &amp; &quot;Terrace&quot;">',
  );
  expect(dish.body).toContain(`<meta property="og:url" content="https://guest.example${path}">`);
  const image = `https://guest.example/_customer-menu/photos/v1/${photo!.filename}/preview/5000-5000-100.webp`;
  expect(dish.body).toContain(`<meta property="og:image" content="${image}">`);
  expect(await ask(path, "HEAD")).toMatchObject({ status: 200, body: "" });
  expect(await ask(path + "?source=social", "HEAD")).toMatchObject({
    status: 302,
    body: "",
    headers: { location: path },
  });
});

it("serves the menu preview for a stale dish and uses its published photos", async () => {
  const { ask, menu, photo, productId } = await httpsFixture();
  const missing = "/es/carta/lunch/dish/10000000-0000-4000-8000-000000000001";
  const stale = await ask(missing);
  expect(stale.status).toBe(200);
  expect(stale.body).toBe((await ask("/es/carta/lunch")).body);
  expect(stale.body).toContain('<meta property="og:title" content="Menu">');
  expect(stale.body).toContain(
    '<meta property="og:url" content="https://guest.example/es/carta/lunch">',
  );
  expect(stale.body).toContain(
    '<meta property="og:description" content="Venue &amp; &quot;Terrace&quot;">',
  );
  expect(stale.body).toContain(
    `<meta property="og:image" content="https://guest.example/_customer-menu/photos/v1/${photo!.filename}/preview/5000-5000-100.webp">`,
  );

  const dish = `/es/carta/lunch/dish/${productId}`;
  await withTransaction(suite.db, async (tx) => {
    await tx
      .update(customerMenuStyles)
      .set({ logoImage: photo!.filename })
      .where(eq(customerMenuStyles.isDefault, true));
  });
  const image = `<meta property="og:image" content="https://guest.example/_customer-menu/photos/v1/${photo!.filename}/preview/5000-5000-100.webp">`;
  expect((await ask("/es/carta/lunch")).body).toContain(image);
  expect((await ask(missing)).body).toContain(image);
  expect((await ask(dish)).body).toContain(image);

  await withTransaction(suite.db, (tx) =>
    saveCustomerMenuOnlineSettings(tx, menu.id, { ...online, photos: "none" }),
  );
  expect((await ask(dish)).body).toContain(image);
});

it("serves the link preview enlarged to at least 600 wide, and keeps it out of the guest snapshot", async () => {
  const { photo, view } = await fixture(true);
  const app = createCustomerMenuApp(
    await guestBuild(),
    view,
    async () => true,
    () => {},
  );
  const page = await (await ask(app, "/en/menu/lunch")).text();
  expect(page).toContain('"photoUrls"');
  expect(page).not.toContain("/preview/");
  const response = await ask(
    app,
    `/_customer-menu/photos/v1/${photo!.filename}/preview/5000-5000-100.webp`,
  );
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/webp");
  const { width } = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
  expect(width).toBeGreaterThanOrEqual(600);
});

it("previews the menu with a dish photo over a logo whose stored copy is narrower than 300, but not over a wider one", async () => {
  const { ask, photo } = await httpsFixture(undefined, 400);
  const useLogo = async (width: number, height?: number) => {
    const logo = await samplePreparedImage({ width, height });
    return withTransaction(suite.db, async (tx) => {
      const { image } = await uploadImage(tx, { image: logo, names: { en: "Logo" } });
      await tx
        .update(customerMenuStyles)
        .set({ logoImage: image.filename })
        .where(eq(customerMenuStyles.isDefault, true));
      return image.filename;
    });
  };
  const image = (filename: string) =>
    `<meta property="og:image" content="https://guest.example/_customer-menu/photos/v1/${filename}/preview/5000-5000-100.webp">`;
  await useLogo(299);
  expect((await ask("/en/menu/lunch")).body).toContain(image(photo!.filename));
  await useLogo(300, 4000);
  expect((await ask("/en/menu/lunch")).body).toContain(image(photo!.filename));
  const wide = await useLogo(300);
  expect((await ask("/en/menu/lunch")).body).toContain(image(wide));
});

it.each([
  ["is unavailable", async (): Promise<undefined> => undefined],
  [
    "cannot be read",
    async () => {
      throw new Error("Status read failed");
    },
  ],
] as const)("serves text previews when the public origin %s", async (_label, origin) => {
  const { ask } = await httpsFixture(origin);
  const menu = await ask("/en/menu/lunch");
  expect(menu.status).toBe(200);
  expect(menu.body).toContain('<meta property="og:title" content="Lunch">');
  expect(menu.body).toContain(
    '<meta property="og:description" content="Venue &amp; &quot;Terrace&quot;">',
  );
  expect(menu.body).not.toContain('property="og:url"');
  expect(menu.body).not.toContain('property="og:image"');
});

it("serves uploaded fonts through the customer listener only while their menu is online", async () => {
  const { ask, menu } = await httpsFixture();
  const font = customerMenuTestFont();
  const path = `/_customer-menu/fonts/${font.hash}.woff2`;
  expect((await ask(path)).status).toBe(404);
  const changes: string[] = [];
  onTestFinished(
    subscribeToChanges(({ resources }) => changes.push(...resources.map(({ type }) => type))),
  );
  await withTransaction(suite.db, async (tx) => {
    const [style] = await readCustomerMenuStyles(tx, menu.id);
    await writeCustomerMenuStyle(tx, menu.id, style!.id, { headingFontFile: font });
  });
  expect(new Set(changes)).toEqual(new Set(["customer_menu_styles"]));
  const page = await ask("/en/menu/lunch");
  expect(page.body).toContain(path);
  expect(page.body).not.toContain(font.name);
  expect(await ask(path, "HEAD")).toMatchObject({ status: 200, body: "" });
  expect(await ask(path)).toMatchObject({
    status: 200,
    body: expect.stringMatching(/^wOF2/),
    headers: {
      "content-type": "font/woff2",
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
  expect((await ask(path + "?query")).status).toBe(404);
  await withTransaction(suite.db, (tx) =>
    saveCustomerMenuOnlineSettings(tx, menu.id, { ...online, enabled: false }),
  );
  expect((await ask(path)).status).toBe(404);
});

it("strips queries only from page paths", async () => {
  const { ask, photo } = await httpsFixture();
  for (const path of ["/", "/menu/lunch", "/en/menu/lunch"])
    expect(await ask(path + "?source=social")).toMatchObject({
      status: 302,
      headers: { location: path },
    });
  for (const path of [
    "/_customer-menu/assets/menu-123.js",
    `/_customer-menu/photos/v1/${photo!.filename}/square/5000-5000-100.webp`,
  ]) {
    expect((await ask(path)).status).toBe(200);
    expect((await ask(path + "?source=social")).status).toBe(404);
  }
});

it("keeps the customer socket on the staff certificate renewal path", async () => {
  const { ask, renew } = await httpsFixture();
  expect((await ask("/en/menu/lunch")).status).toBe(200);
  await renew();
  expect((await ask("/en/menu/lunch")).status).toBe(200);
});

it("refuses even installed assets after the serving gate closes", async () => {
  const { ask, setRemoteAccess, stepDown } = await httpsFixture();
  expect((await ask("/_customer-menu/assets/menu-123.js")).status).toBe(200);
  setRemoteAccess(false);
  expect((await ask("/en/menu/lunch")).status).toBe(404);
  stepDown();
  expect((await ask("/en/menu/lunch")).status).toBe(404);
  setRemoteAccess(true);
  for (const path of ["/_customer-menu/assets/menu-123.js", "/en/menu/lunch"])
    expect(await ask(path)).toMatchObject({
      status: 503,
      headers: { "cache-control": "no-store" },
    });
});

it.each(["small", "large"] as const)(
  "serves the framed list and detail photos for a dish inside a section in %s",
  async (photos) => {
    const { photo, view } = await fixture(true, { inSection: true, photos });
    const list = `/_customer-menu/photos/v1/${photo!.filename}/square/5000-5000-100.webp`;
    const detail = `/_customer-menu/photos/v2/${photo!.filename}/till/5000-5000-100.webp`;
    expect((await view.read()).menus.get("lunch")?.get("en")?.photoUrls).toEqual({
      [photo!.filename]: { list, detail },
    });
    for (const url of [list, detail]) {
      expect(
        Buffer.from((await view.readPhoto(url))!)
          .subarray(8, 12)
          .toString(),
      ).toBe("WEBP");
    }
  },
);

it("builds one view for reads that arrive together", async () => {
  const { view } = await fixture();
  const builds = vi.spyOn(menuPackage, "readLiveDocuments");
  onTestFinished(() => builds.mockRestore());
  const [first, second] = await Promise.all([view.read(), view.read()]);
  expect(second).toBe(first);
  expect(builds).toHaveBeenCalledOnce();
});

const ask = (app: { request(path: string): Response | Promise<Response> }, path: string) =>
  app.request(`http://menu.example${path}`);

it("refuses to start from a guest build without the snapshot slot", async () => {
  const { view } = await fixture();
  const root = await guestBuild('<html lang="en"><title>Menu</title></html>');
  expect(() =>
    createCustomerMenuApp(
      root,
      view,
      async () => true,
      () => {},
    ),
  ).toThrow("Customer menu snapshot slot missing");
});

it("serves the guest build's icons with a short cache and nothing else beside them", async () => {
  const { view } = await fixture();
  const app = createCustomerMenuApp(
    await guestBuild(),
    view,
    async () => true,
    () => {},
  );
  const icon = await ask(app, "/_customer-menu/favicon.svg");
  expect(icon.status).toBe(200);
  expect(icon.headers.get("cache-control")).toBe("public, max-age=60");
  expect(icon.headers.get("content-type")).toContain("image/svg+xml");
  expect(await icon.text()).toBe("<svg></svg>");
  for (const path of ["/_customer-menu/notes.txt", "/_customer-menu/assets/fonts"])
    expect((await ask(app, path)).status, path).toBe(404);
});

it("lists every published menu on the front page, and finds nothing for an unknown one", async () => {
  const { person, view } = await fixture();
  await putDinnerOnline(person, { en: "Dinner & <late>" });
  const app = createCustomerMenuApp(
    await guestBuild(),
    view,
    async () => true,
    () => {},
  );
  const front = await ask(app, "/");
  expect(front.status).toBe(200);
  expect(front.headers.get("cache-control")).toBe("public, max-age=60");
  const html = await front.text();
  expect(html).toContain('<html lang="en">');
  expect(html).toContain("<title>Venue &amp; &quot;Terrace&quot;</title>");
  expect(html).toContain(
    '"menus":[{"address":"dinner","name":"Dinner & \\u003clate>"},{"address":"lunch","name":"Lunch"}]',
  );
  for (const path of ["/menu/supper", "/en/menu/supper", "/_customer-menu/photos/v1/missing.webp"])
    expect((await ask(app, path)).status, path).toBe(404);
});

it("orders by the displayed name and uses the house style on every list address", async () => {
  const { person, view } = await fixture();
  await putDinnerOnline(person, { en: "Supper", es: "Evening" });
  await withTransaction(suite.db, (tx) =>
    tx
      .update(customerMenuStyles)
      .set({ appearance: { pageColor: "#fff1dd" } })
      .where(eq(customerMenuStyles.isDefault, true)),
  );
  const app = cloudApp(await guestBuild(), view);
  for (const path of ["/menu", "/", "/en", "/es", "/es/carta"]) {
    const html = await (await ask(app, path)).text();
    const names = path.startsWith("/es") ? ["Evening", "Menu"] : ["Lunch", "Supper"];
    expect(html, path).toContain('"front":');
    const { front } = JSON.parse(/id="customer-menu-data">(.*?)<\/script>/.exec(html)![1]!);
    expect(front.menus.map((entry: { name: string }) => entry.name)).toEqual(names);
    expect(front.appearance.tokens["--wt-color-bg"]).toBe("#fff1dd");
  }
});

it.each([
  ["en", "en"],
  ["es", "es"],
  ["ca", "es"],
  ["ca-ES-valencia", "es"],
  ["gl", "es"],
])("ends the front page's list with the report link in %s", async (language, lang) => {
  const { person, view } = await fixture();
  await withTransaction(suite.db, (tx) =>
    writeContentLanguages(tx, { defaultLanguage: language, languages: [language] }),
  );
  await putDinnerOnline(person);
  const root = await guestBuild();
  const publicOrigin = vi.fn(async () => "https://guest.example");
  const front = async (cloudOrigin?: string) =>
    (
      await cloudApp(root, view, cloudOrigin, publicOrigin).request("https://staff.example/")
    ).text();
  expect(await front()).toContain('"front":');
  expect(await front()).not.toContain("report");
  expect(publicOrigin).not.toHaveBeenCalled();
  const html = await front(cloudOrigin);
  expect(html).not.toContain("staff.example");
  expect(html).toContain(
    '"reportUrl":"https://cloud.example/report#menu=https%3A%2F%2Fguest.example%2F&lang=' +
      lang +
      '"',
  );
});

it.each([
  ["is absent", undefined],
  ["has no answer", async () => undefined],
  ["fails", () => Promise.reject(new Error("No route"))],
])("leaves the address out of the list's report link when the public one %s", async (_, origin) => {
  const { person, view } = await fixture();
  await putDinnerOnline(person);
  const app = cloudApp(await guestBuild(), view, cloudOrigin, origin);
  const response = await app.request("https://staff.example/");
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain('"reportUrl":"https://cloud.example/report#lang=en"');
  expect(html).not.toContain("staff.example");
});

it("gives the guest page the Cloud address only where the box has one", async () => {
  const { view } = await fixture();
  const root = await guestBuild();
  const snapshot = async (cloudOrigin?: string) => {
    const app = cloudApp(root, view, cloudOrigin);
    const body = await (await ask(app, "/en/menu/lunch")).text();
    return JSON.parse(/id="customer-menu-data">(.*?)<\/script>/.exec(body)![1]!) as object;
  };
  expect(await snapshot(cloudOrigin)).toHaveProperty("cloudOrigin", cloudOrigin);
  expect(await snapshot()).not.toHaveProperty("cloudOrigin");
});

it("finds no front page when no menu is online", async () => {
  const { menu, view } = await fixture();
  await withTransaction(suite.db, (tx) =>
    saveCustomerMenuOnlineSettings(tx, menu.id, { ...online, enabled: false }),
  );
  const app = createCustomerMenuApp(
    await guestBuild(),
    view,
    async () => true,
    () => {},
  );
  expect((await ask(app, "/")).status).toBe(404);
});

it("asks guests to retry once eight requests are already waiting", async () => {
  const { view } = await fixture();
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let waiting = 0;
  const app = createCustomerMenuApp(
    await guestBuild(),
    view,
    async () => {
      waiting++;
      await held;
      return true;
    },
    () => {},
  );
  const first = Array.from({ length: 8 }, () => ask(app, "/en/menu/lunch"));
  await vi.waitFor(() => expect(waiting).toBe(8));
  const refused = await ask(app, "/en/menu/lunch");
  expect(refused.status).toBe(429);
  expect(refused.headers.get("retry-after")).toBe("1");
  release();
  expect((await Promise.all(first)).map(({ status }) => status)).toEqual(Array(8).fill(200));
});

it("refuses a reply larger than 2 MiB", async () => {
  const { view } = await fixture();
  const root = await guestBuild();
  await writeFile(join(root, "assets/huge.js"), Buffer.alloc(2 * 1024 * 1024 + 1));
  const app = createCustomerMenuApp(
    root,
    view,
    async () => true,
    () => {},
  );
  expect((await ask(app, "/_customer-menu/assets/huge.js")).status).toBe(503);
  expect((await ask(app, "/_customer-menu/assets/menu-123.js")).status).toBe(200);
});

it("answers 503 when the box steps down while a menu or photo is being read", async () => {
  const { photo, view } = await fixture(true);
  let serving = true;
  const app = createCustomerMenuApp(
    await guestBuild(),
    {
      ...view,
      read: async () => {
        const read = await view.read();
        serving = false;
        return read;
      },
      readPhoto: async (path) => {
        const bytes = await view.readPhoto(path);
        serving = false;
        return bytes;
      },
    },
    async () => true,
    () => {},
    () => serving,
  );
  expect((await ask(app, "/en/menu/lunch")).status).toBe(503);
  serving = true;
  const photoPath = `/_customer-menu/photos/v1/${photo!.filename}/square/5000-5000-100.webp`;
  const refused = await ask(app, photoPath);
  expect(refused.status).toBe(503);
  expect(refused.headers.get("cache-control")).toBe("no-store");
});

it("asks guests to retry while the photo renderer is busy", async () => {
  const { photo, view } = await fixture(true);
  const log = vi.fn();
  const app = createCustomerMenuApp(
    await guestBuild(),
    {
      ...view,
      readPhoto: async () => {
        throw new AppError("image.busy", {});
      },
    },
    async () => true,
    log,
  );
  const busy = await ask(
    app,
    `/_customer-menu/photos/v1/${photo!.filename}/square/5000-5000-100.webp`,
  );
  expect(busy.status).toBe(429);
  expect(busy.headers.get("retry-after")).toBe("1");
  expect(log).not.toHaveBeenCalled();
});

it("logs a failed menu read and answers 503", async () => {
  const { view } = await fixture();
  const log = vi.fn();
  const app = createCustomerMenuApp(
    await guestBuild(),
    {
      ...view,
      read: async () => {
        throw new AppError("storage.disk_full", {});
      },
    },
    async () => true,
    log,
  );
  expect((await ask(app, "/en/menu/lunch")).status).toBe(503);
  expect(log).toHaveBeenCalledWith("warn", "server.customer_menu_read_failed", {
    errorCode: "storage.disk_full",
  });
});

it("answers 503 when a menu read takes longer than four seconds", async () => {
  const { view } = await fixture();
  const app = createCustomerMenuApp(
    await guestBuild(),
    { ...view, read: () => new Promise(() => {}) },
    async () => true,
    () => {},
  );
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const answer = ask(app, "/en/menu/lunch");
  await vi.advanceTimersByTimeAsync(3999);
  let settled = false;
  void Promise.resolve(answer).then(() => (settled = true));
  await vi.advanceTimersByTimeAsync(0);
  expect(settled).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect((await answer).status).toBe(503);
});

it("shares an area's live read only after admission, apart from browsing traffic", async () => {
  const { view } = await fixture();
  const zoneId = crypto.randomUUID();
  const path = "/_order/api/live/" + zoneId;
  const origin = "https://guest.example";
  let releaseBrowsing!: () => void;
  let releaseLive!: () => void;
  const browsing = new Promise<void>((resolve) => (releaseBrowsing = resolve));
  const live = new Promise<void>((resolve) => (releaseLive = resolve));
  const read = vi.fn(async () => {
    await live;
    return { menuVersionId: "lunch" };
  });
  const app = createCustomerMenuApp(
    await guestBuild(),
    {
      ...view,
      ordering: {
        zoneId,
        read,
        menu: async () => (await view.read()).menus.get("lunch")?.get("en"),
        visitor: { code: "garden", label: "Garden" },
      },
    },
    async (request) => {
      if (new URL(request.url).pathname === "/") await browsing;
      return true;
    },
    () => {},
    undefined,
    async () => origin,
  );
  expect((await app.request(path, { headers: { Origin: "https://other.example" } })).status).toBe(
    403,
  );
  expect((await ask(app, "/_order/api/live/" + crypto.randomUUID())).status).toBe(404);
  expect(read).not.toHaveBeenCalled();
  const pages = Array.from({ length: 8 }, () => ask(app, "/"));
  try {
    expect((await ask(app, "/")).status).toBe(429);
    expect((await ask(app, "/_customer-menu/assets/menu-123.js")).status).toBe(200);
    const polls = [ask(app, path), app.request(path + "?ignored", { headers: { Origin: origin } })];
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    const more = Array.from({ length: 6 }, () => ask(app, path));
    expect((await ask(app, path)).status).toBe(429);
    releaseLive();
    await Promise.all(more);
    for (const response of await Promise.all(polls)) {
      expect(response.headers.get("cache-control")).toBe("public, max-age=5");
      expect(await response.json()).toEqual({ menuVersionId: "lunch" });
    }
    expect(read).toHaveBeenCalledOnce();
    await ask(app, path);
    expect(read).toHaveBeenCalledTimes(2);
  } finally {
    releaseLive();
    releaseBrowsing();
    await Promise.all(pages);
  }
});

async function collectionApp(venue?: { name: string }) {
  const { view, menu } = await fixture(!!venue);
  const origin = "https://guest.example";
  const collection = {
    order: async (key: string, language?: string) =>
      key === "correct"
        ? { order: { number: 42, language } }
        : ({ status: 410, error: "order.closed" } as const),
    live: async (): Promise<object> => ({ times: [], venue }),
    check: vi.fn(async (): Promise<object> => ({ total: "14.00" })),
    send: vi.fn<(...sent: unknown[]) => Promise<object>>(async () => ({ orderKey: "key" })),
  };
  let serving = true;
  const make = async (offered?: typeof collection) =>
    createCustomerMenuApp(
      await guestBuild(),
      {
        ...view,
        returnPayment: async () => ({ state: "paid", declined: false }),
        ordering: {
          zoneId: "garden",
          read: async () => ({}),
          menu: async (_, language) =>
            (await view.read()).menus.get("lunch")?.get(language ?? "en"),
          visitor: { code: "garden", label: "Garden" },
          collection: offered,
        },
      },
      async () => true,
      () => {},
      () => serving,
      async () => origin,
    );
  const app = await make(collection);
  expect(await (await ask(app, "/_order/t/garden")).text()).not.toContain('"pass":');
  const headers = { Origin: origin, "Content-Type": "application/json" };
  const post = (path: string, body: object | string, changes: Record<string, string> = {}) =>
    app.request("/_order/api/" + path, {
      method: "POST",
      headers: { ...headers, ...changes },
      body:
        typeof body === "string" || body instanceof ReadableStream ? body : JSON.stringify(body),
      duplex: "half",
    } as RequestInit);
  return { app, make, collection, menu, post, stop: () => (serving = false) };
}
const dish = {
  ...{ kind: "dish", key: "a", quantity: 1, menuItemId: crypto.randomUUID(), variantId: null },
  ...{ options: [], extras: [] },
};
const basket = { menuVersionId: crypto.randomUUID(), expectedTotal: "14.00", dishes: [dish] };
const collected = {
  ...basket,
  submissionId: crypto.randomUUID(),
  collection: { at: null, name: "Sam", email: "sam@example.org", language: "en" },
};

it("answers each wrong guest request with its own refusal, never reaching the till", async () => {
  const { view } = await fixture();
  const origin = "https://guest.example";
  const reached = vi.fn(async () => null as never);
  const till = { readPayment: reached, returnPayment: reached, writePayment: reached };
  const ordering = { read: reached, table: reached, call: reached, tableOrder: reached };
  const app = cloudApp(
    await guestBuild(),
    { ...view, ...till, ordering: { zoneId: "garden", ...ordering } },
    undefined,
    async () => origin,
  );
  const id = "77777777-7777-4777-8777-777777777777";
  const json = { "Content-Type": "application/json" };
  const bearer = { ...json, Authorization: "Bearer visit-123456789012" };
  const invalid = (field: string) => ({ code: "request.invalid", params: { field } });
  const cases: [string, Record<string, string>, string | undefined, number, object?][] = [
    ["back/abc", {}, undefined, 404],
    ["api/payments/abc", {}, undefined, 404],
    ["api/payments/abc/stop", bearer, "{}", 404],
    ["api/dishes/abc", bearer, "{}", 404],
    ["api/table", bearer, "{}", 405, { code: "request.method", params: {} }],
    [`api/dishes/${id}`, json, "{}", 401, { code: "pass.invalid", params: {} }],
    ["api/payments", bearer, "null", 400, invalid("body")],
    ["api/payments", bearer, "", 400, invalid("body")],
    ["api/call", { ...bearer, "Content-Type": "text/plain" }, "{}", 400, invalid("Content-Type")],
    ["api/call", bearer, "{", 400, invalid("body")],
    ["api/call", bearer, '{"what":"bill","billId":""}', 400, invalid("billId")],
  ];
  for (const [path, sent, body, status, error] of cases) {
    const method = body === undefined ? "GET" : "POST";
    const headers = { Origin: origin, ...sent };
    const reply = await app.request("/_order/" + path, {
      method,
      headers,
      body: body || undefined,
    });
    expect.soft(reply.status, path).toBe(status);
    if (error) expect.soft(await reply.json(), path).toEqual({ error });
  }
  expect(reached).not.toHaveBeenCalled();
});

it("keeps table visits and collection on the venue's printed addresses", async () => {
  const { installationFixture } = await import("../test/cloud-installation-fixture.js");
  const preferred = "garden.example";
  const printed = "v-garden.example";
  const custom = "menu.garden.example";
  let publicHostnames: unknown = [preferred, printed, custom, "bad.example/path", 1];
  const cloud = await installationFixture(undefined, {
    remoteAccess: () => ({
      state: "ready",
      configuration: { publicHostname: preferred, publicHostnames },
    }),
  });
  onTestFinished(() => cloud.close());
  await cloud.client.refresh();
  const { view } = await fixture();
  const app = createCustomerMenuApp(
    await guestBuild(),
    {
      ...view,
      ordering: {
        zoneId: "garden",
        read: async () => ({}),
        visit: async () => ({ pass: "private", endsAt: "2026-12-24T00:00:00Z", table: {} }),
        collection: {
          order: async () => ({ order: {} }),
          live: async () => ({ times: [] }),
          check: async () => ({ total: "14.00" }),
          send: async () => ({ orderKey: "saved" }),
        },
      },
    },
    async () => true,
    () => {},
    undefined,
    customerMenuOriginFor(cloud.client),
  );
  const post = (route: string, origin: string, body: object) =>
    app.request("/_order/api/" + route, {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const live = (origin: string) => app.request("/_order/api/live/collect", { headers: { origin } });
  const scan = { tableCode: "a".repeat(43) };
  expect(await cloud.client.customerMenuStatus()).toEqual({
    status: "ready",
    origin: "https://garden.example",
  });
  for (const host of [printed, preferred, custom]) {
    const origin = "https://" + host;
    expect(await (await post("visits", origin, scan)).json()).toMatchObject({ pass: "private" });
    expect(await (await post("orders", origin, collected)).json()).toEqual({ orderKey: "saved" });
    expect((await live(origin)).status).toBe(200);
  }
  for (const origin of ["https://other.example", "http://" + printed, "https://bad.example/path"]) {
    expect((await post("visits", origin, scan)).status).toBe(403);
    expect((await live(origin)).status).toBe(403);
  }
  for (const list of [printed, undefined]) {
    publicHostnames = list;
    await cloud.client.refresh();
    expect((await live("https://" + printed)).status).toBe(403);
    expect((await live("https://" + preferred)).status).toBe(200);
  }
});

it("lets in a collection order or check only from the public site and in the right shape", async () => {
  const { app, make, collection, post } = await collectionApp();
  const invalid = (field: string) => ({ code: "request.invalid", params: { field } });
  const foreign = { code: "request.foreign", params: {} };
  const noPass = { code: "pass.invalid", params: {} };
  const both = { ...collected, table: {} };
  const badTime = { ...collected, collection: { ...collected.collection, at: "noon" } };
  const refusals: [string, object | string, Record<string, string>, number, object][] = [
    ["orders", collected, { Origin: "null" }, 403, foreign],
    ["orders", both, {}, 400, invalid("table")],
    ["check", both, {}, 400, invalid("table")],
    ["orders", basket, {}, 400, invalid("collection")],
    ["orders", { ...basket, table: {} }, {}, 401, noPass],
    ["check", { ...basket, table: {} }, {}, 401, noPass],
    ["check", basket, {}, 401, noPass],
    ["orders", badTime, {}, 400, invalid("at")],
    ["orders", "{", {}, 400, invalid("body")],
  ];
  for (const [path, body, headers, status, error] of refusals) {
    const reply = await post(path, body, headers);
    const what = `${path} ${status} ${JSON.stringify(error)}`;
    expect.soft(reply.status, what).toBe(status);
    expect.soft(await reply.json(), what).toEqual({ error });
    expect.soft(reply.headers.get("cache-control"), what).toBe("no-store");
  }
  expect((await ask(app, "/_order/api/orders")).status).toBe(405);
  for (const used of [collection.check, collection.send]) expect(used).not.toHaveBeenCalled();
  const box = await make();
  for (const path of ["orders", "live/collect"])
    expect((await box.request("/_order/api/" + path, { method: "POST" })).status).toBe(404);
  expect((await ask(box, "/_order/api/live/collect")).status).toBe(404);
});

it("passes on what a collection check or order answers, and the live times for five seconds", async () => {
  const { app, collection, post, stop } = await collectionApp();
  const live = await ask(app, "/_order/api/live/collect");
  expect(live.headers.get("cache-control")).toBe("public, max-age=5");
  expect(await live.json()).toEqual({ times: [] });
  for (const [path, work, answer] of [
    ["check", collection.check, { total: "14.00" }],
    ["orders", collection.send, { orderKey: "key" }],
  ] as const) {
    const reply = await post(path, collected);
    expect(reply.status).toBe(200);
    expect(reply.headers.get("cache-control")).toBe("no-store");
    expect(await reply.json()).toEqual(answer);
    for (const status of [409, 503] as const) {
      const error = { code: status === 409 ? "order.changed" : "venue.unavailable", params: {} };
      work.mockResolvedValueOnce({ status, error });
      const refused = await post(path, collected);
      expect(refused.status).toBe(status);
      expect(await refused.json()).toEqual({ error });
      expect(refused.headers.get("retry-after")).toBe(status === 503 ? "1" : null);
    }
  }
  await post("orders", collected, { "Accept-Language": "ca" });
  expect(collection.send).toHaveBeenLastCalledWith(collected, expect.any(Function), "ca");
  collection.send.mockImplementationOnce(async () => {
    stop();
    return { orderKey: "key" };
  });
  const error = { code: "venue.unavailable", params: {} };
  expect(await (await post("orders", collected)).json()).toEqual({ error });
});

it("works on two collection checks and two orders at once, and 300 of each a minute", async () => {
  const { app, collection, post } = await collectionApp();
  let time = performance.now();
  const clock = vi.spyOn(performance, "now").mockImplementation(() => time);
  let release!: () => void;
  const held = new Promise<object>((resolve) => (release = () => resolve({})));
  onTestFinished(() => {
    release();
    clock.mockRestore();
  });
  const stalled = [1, 2].map(() => post("orders", new ReadableStream()));
  const refusedWith = async (reply: Response, seconds: string) => {
    expect(reply.status).toBe(429);
    expect(await reply.json()).toEqual({ error: { code: "limit.reached", params: {} } });
    expect(reply.headers.get("retry-after")).toBe(seconds);
  };
  for (const [path, work] of [
    ["check", collection.check],
    ["orders", collection.send],
  ] as const) {
    work.mockReturnValueOnce(held).mockReturnValueOnce(held);
    const busy = [post(path, collected), post(path, collected)];
    await vi.waitFor(() => expect(work).toHaveBeenCalledTimes(2));
    await refusedWith(await post(path, collected), "1");
    if (path === "check") expect((await ask(app, "/en/menu/lunch")).status).toBe(200);
    else {
      release();
      await Promise.all(busy);
    }
  }
  for (const path of ["check", "orders"]) {
    for (let i = 2; i < 300; i++) {
      time += 10;
      if (i < 12) expect((await post(path, { ...collected, dishes: [] })).status).toBe(400);
      expect((await post(path, collected)).status).toBe(200);
    }
    time += 10;
  }
  await refusedWith(await post("check", collected), "55");
  await refusedWith(await post("orders", collected), "55");
  time += 55000;
  expect((await post("check", collected)).status).toBe(200);
  expect((await post("orders", collected)).status).toBe(200);
  await Promise.all(stalled);
}, 15_000);

it("reports only the area's live menu and availability without taking the write lock", async () => {
  const { menu, productId } = await fixture(true);
  const zone = await seedZone(suite.db, { name: "Garden" });
  const at = new Date("2026-12-23T12:00:00Z");
  await withTransaction(suite.db, async (tx) => {
    await tx
      .update(departments)
      .set({ receiptText: { phone: "922 123 456" } })
      .where(eq(departments.id, zone.departmentId));
    await saveCustomerMenuOnlineSettings(tx, menu.id, { ...online, enabled: false, address: null });
    await tx.update(products).set({ available: false }).where(eq(products.id, productId!));
    const { id } = await saveMenuPeriod(tx, zone.departmentId, {
      name: "Lunch",
      menuId: menu.id,
      staffMenuIds: [],
    });
    const draft = await createMenu(tx, { name: "Dinner" });
    const dinner = await saveMenuPeriod(tx, zone.departmentId, {
      name: "Dinner",
      menuId: draft.id,
      staffMenuIds: [],
    });
    await replaceMenuWeek(
      tx,
      zone.departmentId,
      Array.from({ length: 7 }, (_, weekday) => ({
        weekday,
        slots:
          weekday === 4
            ? []
            : [
                { periodId: id, startsAt: "11:00", endsAt: "15:00" },
                { periodId: dinner.id, startsAt: "19:00", endsAt: "22:00" },
              ],
      })),
      at,
      1,
    );
    await replaceZoneClosedWeek(
      tx,
      zone.id,
      Array.from({ length: 7 }, (_, weekday) => ({
        weekday,
        ranges: [{ startsAt: "14:00", endsAt: "14:30" }],
      })),
      1,
      at,
    );
  });
  const tableId = crypto.randomUUID();
  await suite.db
    .insert(diningTables)
    .values({ id: tableId, label: "Window", zoneId: zone.id, onFloor: true });
  await suite.db.update(floorZones).set({ tableOrdering: "on" }).where(eq(floorZones.id, zone.id));
  const scan = async () =>
    (await guestTableHeader(suite.db, { tableId, partyId: null, bills: [] }, at)).ordering.state;
  const visitor = { code: crypto.randomUUID(), label: "Garden" };
  const view = createPublicMenuView(suite.db, "en", { zoneId: zone.id, now: () => at, visitor });
  onTestFinished(() => view.close());
  const app = createCustomerMenuApp(
    await guestBuild(),
    view,
    async () => true,
    () => {},
  );
  const lock = vi.spyOn(suite.db, "withWriteLock");
  onTestFinished(() => {
    lock.mockRestore();
  });
  const live = () => ask(app, "/_order/api/live/" + zone.id);
  expect(await scan()).toBe("open");
  const response = await live();
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body).toEqual({
    version: 1,
    at: at.toISOString(),
    timeZone: "Europe/Madrid",
    currency: "EUR",
    venue: { name: 'Venue & "Terrace"', address: null, phone: "922 123 456" },
    languages: ["en", "es"],
    defaultLanguage: "en",
    ordering: { state: "open" },
    menus: [{ menuVersionId: expect.any(String), names: { en: "Lunch", es: "Menu" } }],
    menuVersionId: body.menus[0].menuVersionId,
    now: null,
    times: [],
    soldOut: { products: [productId], optionLabels: [] },
  });
  const table = "/_order/t/" + visitor.code;
  const entry = await ask(app, table + "?ignored");
  expect(entry.headers.get("x-robots-tag")).toBe("noindex");
  expect(entry.status).toBe(200);
  expect(entry.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  expect(entry.headers.get("referrer-policy")).toBe("no-referrer");
  expect(entry.headers.get("cache-control")).toBe("no-store");
  const html = await entry.text();
  expect(html).toContain(JSON.stringify({ place: zone.id, label: "Garden" }));
  expect(html).toContain(body.menuVersionId);
  expect(html).not.toContain(visitor.code);
  expect((await app.request(table, { method: "HEAD" })).status).toBe(200);
  expect((await ask(app, "/_order/t/" + crypto.randomUUID())).status).toBe(404);
  const visit = vi.fn(async () => null);
  const scans = createCustomerMenuApp(
    await guestBuild(),
    {
      ...view,
      ordering: { ...view.ordering!, visit },
    },
    async () => true,
    () => {},
  );
  const other = "/_order/t/" + "a".repeat(22);
  const scanPage = await ask(scans, other + "?ignored");
  expect(scanPage.status).toBe(200);
  const sharedPage = await scanPage.text();
  expect(sharedPage).toEqual(await (await ask(scans, table)).text());
  expect(sharedPage).toContain('"visit":true');
  expect(sharedPage).not.toContain('"tablePay":true');
  const handle = async () => null;
  const payments = cloudApp(await guestBuild(), {
    ...view,
    ordering: { ...view.ordering!, visit },
    writePayment: handle,
    readPayment: handle,
  });
  expect(await (await ask(payments, table)).text()).toContain('"tablePay":true');
  expect((await scans.request(other, { method: "HEAD" })).status).toBe(200);
  expect((await ask(scans, other + "/staff")).status).toBe(404);
  expect(visit).not.toHaveBeenCalled();
  const menuPath = "/_order/api/menu/" + body.menuVersionId;
  for (const language of ["en", "es"]) {
    const page = await ask(app, menuPath + "/" + language + (language === "es" ? "?ignored" : ""));
    expect(page.status).toBe(200);
    expect(page.headers.get("cache-control")).toBe("public, max-age=60");
    const snapshot = await page.json();
    expect(snapshot.menu).toMatchObject({
      language,
      ordering: { edition: body.menuVersionId, maxQuantity: 50 },
      members: [{ productId, menuItemId: expect.any(String) }],
    });
    const cold = createPublicMenuView(suite.db, "en", { zoneId: zone.id, now: () => at });
    onTestFinished(() => cold.close());
    const photo = snapshot.photoUrls[snapshot.menu.members[0].image].list;
    expect.soft(await cold.readPhoto(photo)).not.toBeNull();
    expect((await ask(app, photo)).status).toBe(200);
  }
  expect((await ask(app, "/")).status).toBe(404);
  expect((await ask(app, "/en/menu/lunch")).status).toBe(404);
  expect((await ask(app, menuPath + "/de")).status).toBe(404);
  const stale = await ask(app, "/_order/api/menu/" + crypto.randomUUID() + "/en");
  expect(stale.status).toBe(404);
  expect(await stale.json()).toMatchObject({ error: { code: "menu.not_current" } });
  at.setUTCHours(13);
  expect(await scan()).toBe("area_closed");
  expect(await (await live()).json()).toMatchObject({
    ordering: { state: "closed", opensAt: "2026-12-23T13:30:00.000Z" },
    menuVersionId: body.menuVersionId,
  });
  for (const hour of [17, 19]) {
    at.setUTCHours(hour);
    expect(await scan()).toBe("outside_hours");
    expect.soft(await (await live()).json()).toMatchObject({
      ordering: { state: "closed", opensAt: "2026-12-25T10:00:00.000Z" },
      menus: body.menus,
      menuVersionId: body.menuVersionId,
    });
  }
  expect(lock).not.toHaveBeenCalled();
});

it("returns only the verified payment state to a different browser", async () => {
  const { view } = await fixture();
  const id = "77777777-7777-4777-8777-777777777777";
  const url = "/_order/api/payments/" + id;
  const root = await guestBuild();
  expect((await ask(cloudApp(root, view), url)).status).toBe(404);
  const readPayment = async (ref: string) =>
    ref === id
      ? { state: "waiting" as const, declined: true, amount: "27.00", email: "private@example.org" }
      : null;
  const app = cloudApp(root, { ...view, readPayment });
  const reply = await ask(app, url + "?state=paid");
  expect(reply.status).toBe(200);
  expect(reply.headers.get("cache-control")).toBe("no-store");
  expect(await reply.json()).toEqual({ version: 1, state: "waiting", declined: true });
  const missing = await ask(app, url.slice(0, -1) + "8");
  expect(missing.status).toBe(404);
  expect(await missing.json()).toEqual({ error: { code: "payment.unknown", params: {} } });
  expect((await app.request(url, { method: "HEAD" })).status).toBe(405);
});

it("tells the phone that its receipt email is queued and never the address", async () => {
  const { view } = await fixture();
  const url = "/_order/api/payments/77777777-7777-4777-8777-777777777777";
  const paid = { state: "paid" as const, declined: false, emailQueued: true as const };
  const readPayment = async () => ({ ...paid, email: "private@example.org" });
  const reply = await ask(cloudApp(await guestBuild(), { ...view, readPayment }), url);
  expect(await reply.json()).toEqual({ version: 1, ...paid });
});

it("keeps menu capacity during payment reads and withholds their results after stepdown", async () => {
  const { view } = await fixture();
  const url = "/_order/api/payments/77777777-7777-4777-8777-777777777777";
  let serving = true;
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const readPayment = vi.fn(async () => {
    await held;
    return { state: "paid" as const, declined: false };
  });
  const app = createCustomerMenuApp(
    await guestBuild(),
    { ...view, readPayment },
    async () => true,
    () => {},
    () => serving,
  );
  const reads = Array.from({ length: 8 }, () => ask(app, url));
  try {
    await vi.waitFor(() => expect(readPayment).toHaveBeenCalledTimes(8));
    const busy = await ask(app, url);
    expect(busy.status).toBe(429);
    expect(await busy.json()).toEqual({ error: { code: "limit.reached", params: {} } });
    expect((await ask(app, "/en/menu/lunch")).status).toBe(200);
  } finally {
    serving = false;
    release();
  }
  for (const reply of await Promise.all(reads)) {
    expect(reply.status).toBe(503);
    expect(reply.headers.get("retry-after")).toBe("1");
    expect(await reply.json()).toEqual({ error: { code: "venue.unavailable", params: {} } });
  }
});

it("accepts collection payment presses only from the public site with the order pass", async () => {
  const { view } = await fixture();
  const root = await guestBuild();
  const origin = "https://guest.example.org";
  const url = "/_order/api/payments";
  const submissionId = "77777777-7777-4777-8777-777777777777";
  const paymentId = "88888888-8888-4888-8888-888888888888";
  const stop = url + "/" + paymentId + "/stop";
  const body = JSON.stringify({ submissionId, collection: { expectedTotal: "12.30" } });
  const headers = {
    origin,
    authorization: "Bearer key-123456789012",
    "content-type": "application/json",
  };
  const start = { method: "POST", headers, body };
  expect((await cloudApp(root, view).request(url, start)).status).toBe(404);
  const payment = {
    paymentId,
    state: "waiting" as const,
    declined: false,
    payUrl: "https://example.org/pay",
    amount: "12.30",
    toBill: "12.30",
    tip: "0.00",
    stopsAt: null,
  };
  const writePayment = vi.fn(
    async (): ReturnType<NonNullable<Parameters<typeof cloudApp>[1]["writePayment"]>> => ({
      payment,
    }),
  );
  const app = cloudApp(root, { ...view, writePayment }, undefined, async () => origin);
  const post = (changes: RequestInit, target = url) =>
    app.request(target, { ...start, ...changes });
  const withoutOrigin = new Headers(headers);
  withoutOrigin.delete("origin");
  const offline = cloudApp(root, { ...view, writePayment });
  expect((await offline.request(url, { ...start, headers: withoutOrigin })).status).toBe(403);
  expect((await post({ headers: withoutOrigin })).status).toBe(403);
  expect((await post({ headers: { ...headers, origin: "null" } })).status).toBe(403);
  expect((await post({ headers: { ...headers, authorization: "" } })).status).toBe(401);
  expect((await post({ headers: { ...headers, "content-type": "text/plain" } })).status).toBe(400);
  const oversized = await post({ headers: { ...headers, "content-length": "65537" } });
  expect(oversized.status).toBe(413);
  expect(await oversized.json()).toEqual({ error: { code: "request.too_large", params: {} } });
  expect((await post({ body: " ".repeat(65537) })).status).toBe(413);
  expect((await post({ body: "{" })).status).toBe(400);
  expect((await post({ body: body.replace("12.30", "12.3") })).status).toBe(400);
  expect((await post({ body: body.replace("{", '{"workingOrderId":"other",') })).status).toBe(400);
  expect((await post({}, stop)).status).toBe(400);
  expect((await app.request(stop, { method: "OPTIONS" })).status).toBe(405);
  expect(writePayment).not.toHaveBeenCalled();
  expect(await (await post({})).json()).toEqual({ payment });
  expect(writePayment).toHaveBeenCalledWith(
    "key-123456789012",
    { submissionId, expectedTotal: "12.30" },
    origin,
  );
  const table = {
    billId: "99999999-9999-4999-8999-999999999999",
    what: { kind: "everything" },
    toBill: "12.30",
    tip: "1.00",
    receipt: { kind: "email", email: "guest@example.org", language: "es" },
  };
  const visit = "visit-123456789012";
  const pay = (fields: object) =>
    post({
      headers: { ...headers, authorization: "Bearer " + visit },
      body: JSON.stringify({ submissionId, ...fields }),
    });
  for (const fields of [
    { table, collection: { expectedTotal: "12.30" } },
    { table: { ...table, what: { kind: "unknown" } } },
    { table: { ...table, receipt: { kind: "printed" } } },
    { table: { ...table, tip: "1.0" } },
    { table: { ...table, toBill: "12.3" } },
    { table: { ...table, receipt: { ...table.receipt, email: "guest" } } },
    { table: { ...table, receipt: { ...table.receipt, language: null } } },
  ])
    expect((await pay(fields)).status).toBe(400);
  expect(await (await pay({ table })).json()).toEqual({ payment });
  expect(writePayment).toHaveBeenLastCalledWith(visit, { submissionId, table }, origin);
  const { billId: orderId, ...details } = table;
  const approved = { orderId, ...details };
  expect((await pay({ table: approved })).status).toBe(200);
  expect(writePayment).toHaveBeenLastCalledWith(visit, { submissionId, table: approved }, origin);
  expect((await pay({ table: { ...approved, what: { kind: "amount" } } })).status).toBe(400);
  expect((await pay({ table: { ...table, orderId } })).status).toBe(400);
  const part = { ...table, what: { kind: "amount" }, receipt: { kind: "none" } };
  expect((await pay({ table: part })).status).toBe(200);
  expect(writePayment).toHaveBeenLastCalledWith(visit, { submissionId, table: part }, origin);
  const pick = { lineId: table.billId, quantity: 0.125 };
  const dishes = (lines: unknown) => ({ ...table, what: { kind: "dishes", lines } });
  for (const lines of [
    null,
    [],
    [pick, pick],
    [null],
    [{ ...pick, quantity: 0 }],
    [{ ...pick, quantity: 1.0001 }],
    [{ ...pick, lineId: "wrong" }],
    [{ ...pick, price: 1 }],
  ])
    expect((await pay({ table: dishes(lines) })).status).toBe(400);
  const selection = dishes([pick]);
  expect((await pay({ table: { ...selection, receipt: { kind: "printed" } } })).status).toBe(400);
  expect((await pay({ table: selection })).status).toBe(200);
  expect(writePayment).toHaveBeenLastCalledWith(visit, { submissionId, table: selection }, origin);
  writePayment.mockResolvedValueOnce(null);
  const busy = await post({ body: "{}" }, stop);
  expect(busy.status).toBe(503);
  expect(busy.headers.get("retry-after")).toBe("1");
  expect(writePayment).toHaveBeenLastCalledWith("key-123456789012", { paymentId }, origin);
  const error = { code: "payment.amount_changed", params: {} };
  writePayment.mockResolvedValueOnce({ status: 409, error });
  const refused = await post({});
  expect(refused.status).toBe(409);
  expect(await refused.json()).toEqual({ error });
  expect((await post({ body: JSON.stringify({ leave: true }) }, stop)).status).toBe(200);
  expect(writePayment).toHaveBeenLastCalledWith(
    "key-123456789012",
    { paymentId, leave: true },
    origin,
  );
  for (let i = 4; i < 20; i++) expect((await post({})).status).toBe(200);
  expect((await post({})).status).toBe(429);
  const { billId } = table;
  const ask = (question: object = { billId, lines: [pick] }) =>
    post({ body: JSON.stringify(question) });
  expect((await ask({ billId, lines: [] })).status).toBe(400);
  expect((await ask({ billId, lines: [pick], toBill: "1.00" })).status).toBe(400);
  writePayment.mockResolvedValueOnce({ busy: true });
  expect((await ask()).status).toBe(429);
  writePayment.mockResolvedValue({ toBill: "4.09" });
  expect(await (await ask()).json()).toEqual({ toBill: "4.09" });
  const asked = { asking: true, table: { billId, what: selection.what } };
  expect(writePayment.mock.lastCall).toMatchObject(["key-123456789012", asked, origin]);
  for (let i = 2; i < 60; i++) expect((await ask()).status).toBe(200);
  expect((await ask()).status).toBe(429);
  writePayment.mockResolvedValue({ payment });
  expect(
    (await post({ headers: { ...headers, authorization: "Bearer Key-123456789012" } })).status,
  ).toBe(200);
  const clock = vi.spyOn(performance, "now").mockReturnValue(performance.now() + 60001);
  onTestFinished(() => clock.mockRestore());
  expect((await post({})).status).toBe(200);
});

it.each(["fixed", "chunked"])(
  "frees all eight slots after interrupted payment uploads (%s)",
  async (format) => {
    const { view } = await fixture();
    const origin = "https://guest.example.org";
    const writePayment = vi.fn(async () => null);
    const app = cloudApp(
      await guestBuild(),
      { ...view, writePayment },
      undefined,
      async () => origin,
    );
    const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
    onTestFinished(() => {
      server.close();
    });
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing port");
    const url = "/_order/api/payments";
    const headers = {
      origin,
      authorization: "Bearer key-123456789012",
      "content-type": "application/json",
    };
    const upload = () =>
      new Promise<number>((resolve, reject) => {
        const req = httpRequest(
          {
            host: "127.0.0.1",
            port: address.port,
            path: url,
            method: "POST",
            headers: format === "fixed" ? { ...headers, "content-length": 100 } : headers,
          },
          (res) => {
            res.resume();
            resolve(res.statusCode!);
          },
        );
        req.on("error", reject);
        req.setTimeout(6500, () => req.destroy(new Error("No upload deadline")));
        req.write("{");
        onTestFinished(() => {
          req.destroy();
        });
      });
    expect(await Promise.all(Array.from({ length: 8 }, upload))).toEqual(Array(8).fill(503));
    expect((await app.request(url, { method: "POST", headers, body: "{}" })).status).toBe(400);
    expect(writePayment).not.toHaveBeenCalled();
  },
  10000,
);

it("admits another scan when origin checks finish after the deadline and bodies stall", async () => {
  const { view } = await fixture();
  const origin = "https://guest.example";
  const visit = async () => ({ pass: "private", endsAt: "2026-12-24T00:00:00Z", table: {} });
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => (release = resolve));
  const app = createCustomerMenuApp(
    await guestBuild(),
    { ...view, ordering: { zoneId: "garden", read: async () => ({}), visit } },
    async () => true,
    () => {},
    undefined,
    async () => {
      await waiting;
      return origin;
    },
  );
  const scan = (body: BodyInit) =>
    app.request("/_order/api/visits", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body,
      duplex: "half",
    } as RequestInit);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const stalled = Array.from({ length: 8 }, () => scan(new ReadableStream()));
    await vi.advanceTimersByTimeAsync(4001);
    for (const response of await Promise.all(stalled)) expect(response.status).toBe(503);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect((await scan(JSON.stringify({ tableCode: "a".repeat(43) }))).status).toBe(200);
  } finally {
    vi.useRealTimers();
  }
});

it("admits a table code exchange only as bounded JSON from the public origin", async () => {
  const { view } = await fixture();
  const origin = "https://guest.example";
  const tableCode = "a".repeat(43);
  const result = { pass: "private.visit.pass", endsAt: "2026-12-24T00:00:00Z", table: {} };
  const visit = vi.fn(async (code: string) => (code === tableCode ? result : null));
  const log = vi.fn();
  const app = createCustomerMenuApp(
    await guestBuild(),
    {
      ...view,
      ordering: { zoneId: "garden", read: async () => ({}), visit },
    },
    async () => true,
    log,
    undefined,
    async () => origin,
  );
  const url = "/_order/api/visits?ignored";
  const post = (from: string, body = JSON.stringify({ tableCode }), type = "application/json") =>
    app.request(url, {
      method: "POST",
      headers: { ...(from && { Origin: from }), "Content-Type": type },
      body,
    });
  for (const from of ["", "null", origin + ".other"]) {
    const reply = await post(from);
    expect(reply.status).toBe(403);
    expect(await reply.json()).toMatchObject({ error: { code: "request.foreign" } });
  }
  expect((await post(origin, "{}", "text/plain")).status).toBe(400);
  expect((await post(origin, "{")).status).toBe(400);
  expect((await post(origin, '{"tableCode":"short"}')).status).toBe(400);
  const full = JSON.stringify({ tableCode }).padEnd(65536);
  expect((await post(origin, full + " ")).status).toBe(413);
  expect((await app.request(url, { method: "OPTIONS" })).status).toBe(405);
  expect((await app.request("/api/staff", { method: "POST" })).status).toBe(404);
  expect(visit).not.toHaveBeenCalled();
  const cancel = vi.fn();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const stalled = app.request(url, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json", "Content-Length": "50" },
      body: new ReadableStream({ cancel }),
      duplex: "half",
    } as RequestInit);
    await vi.advanceTimersByTimeAsync(4001);
    expect((await stalled).status).toBe(503);
    expect(cancel).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
  const answer = await post(origin, full);
  expect(answer.status).toBe(200);
  expect(answer.headers.get("cache-control")).toBe("no-store");
  expect(await answer.json()).toEqual(result);
  const unknown = await post(origin, JSON.stringify({ tableCode: "b".repeat(22) }));
  expect(unknown.status).toBe(404);
  expect(await unknown.json()).toMatchObject({ error: { code: "table.code_unknown" } });
  visit.mockRejectedValueOnce(new Error(tableCode + result.pass));
  expect((await post(origin)).status).toBe(503);
  expect(JSON.stringify(log.mock.calls)).not.toContain(tableCode);
  expect(JSON.stringify(log.mock.calls)).not.toContain(result.pass);
});

it("exchanges a code and refreshes only the current party summary without taking the write lock", async () => {
  const db = suite.db;
  await seedVenue(db);
  const zone = await seedZone(db, { name: "Dining" });
  const tableId = crypto.randomUUID();
  await db.insert(diningTables).values({ id: tableId, zoneId: zone.id, label: "Window" });
  const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
  const tableCode = (await withTransaction(db, (tx) => tableCodes(tx, ring, false))).get(tableId);
  const emailReady = vi.fn(async () => false);
  const log = vi.fn();
  let at = new Date("2026-12-23T12:00:00Z");
  const view = createPublicMenuView(db, "en", {
    zoneId: zone.id,
    now: () => at,
    tables: { ring, annotators: [] },
    payment: { invoiceEmailAvailable: emailReady, log },
  });
  onTestFinished(() => view.close());
  const origin = "https://guest.example";
  const app = createCustomerMenuApp(
    await guestBuild(),
    view,
    async () => true,
    () => {},
    undefined,
    async () => origin,
  );
  const lock = vi.spyOn(db, "withWriteLock");
  onTestFinished(() => {
    lock.mockRestore();
  });
  const reply = await app.request("/_order/api/visits", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ tableCode }),
  });
  expect(reply.status).toBe(200);
  const { pass, table } = await reply.json();
  expect(table).toEqual({
    version: 1,
    at: at.toISOString(),
    place: zone.id,
    table: { name: "Window", area: "Dining" },
    ordering: { state: "menu_only", bookedFor: null },
    payFirst: false,
    phonePayment: false,
    guests: null,
    askGuests: true,
    call: "not_offered",
    billRequested: false,
    bills: [],
    movedAlone: false,
  });
  expect(lock).not.toHaveBeenCalled();
  const read = (token: string) =>
    app.request("/_order/api/table", { headers: { Authorization: "Bearer " + token } });
  expect((await read("invalid")).status).toBe(401);
  const openedBy = await seedPerson(db);
  const partyId = crypto.randomUUID();
  const stamp = at.toISOString();
  await db.insert(parties).values({
    id: partyId,
    openedBy,
    allergyAnswer: "none",
    allergyAnsweredBy: openedBy,
    allergyAnsweredAt: stamp,
    billRequestedAt: stamp,
  });
  await db.insert(partyTables).values({ tableId, partyId, joinedAt: stamp });
  const billId = crypto.randomUUID();
  await seedWorkingOrder(db, { id: billId, partyId, billNumber: 1 });
  lock.mockClear();
  const choose = (id: string, token = pass) =>
    app.request("/_order/api/table/" + id, {
      headers: { Authorization: "Bearer " + token, "Accept-Language": "en-GB" },
    });
  expect(await (await read(pass)).json()).toEqual(table);
  expect(await (await choose(billId)).json()).toMatchObject({
    bill: { billId },
    ordering: { state: "menu_only" },
  });
  expect(lock).not.toHaveBeenCalled();
  await db.update(floorZones).set({ tableOrdering: "on" }).where(eq(floorZones.id, zone.id));
  lock.mockClear();
  const current = await read(pass);
  expect(current.headers.get("cache-control")).toBe("no-store");
  expect(await current.json()).toEqual({
    ...table,
    call: "none",
    ordering: { state: "outside_hours", bookedFor: null },
    askGuests: false,
    billRequested: true,
    bills: [{ billId, name: null, number: 1, paid: false }],
  });
  expect((await choose(billId, "invalid")).status).toBe(401);
  const unknown = await choose(crypto.randomUUID());
  expect(unknown.status).toBe(400);
  expect(await unknown.json()).toEqual({
    error: { code: "request.invalid", params: { field: "billId" } },
  });
  expect(lock).not.toHaveBeenCalled();
  await setPhonePaymentForTest(db, true, ring);
  lock.mockClear();
  const offered = async () => (await (await choose(billId)).json()).phonePayment;
  expect(await offered()).toBe(false);
  emailReady.mockRejectedValueOnce(new Error("Missing mail key"));
  expect(await offered()).toBe(false);
  expect(log).toHaveBeenCalledWith(
    "warn",
    "invoice_delivery.email_check_failed",
    expect.any(Object),
  );
  emailReady.mockResolvedValue(true);
  expect(await offered()).toBe(true);
  expect(lock).not.toHaveBeenCalled();
  await setPhonePaymentForTest(db, false);
  lock.mockClear();
  expect(await offered()).toBe(false);
  const balance = vi.spyOn(guestTable, "guestBillBalance");
  onTestFinished(() => {
    balance.mockRestore();
  });
  const selected = await choose(billId);
  expect(balance.mock.calls[0]?.[4]).toBe("en-GB");
  expect(selected.headers.get("cache-control")).toBe("no-store");
  expect((await selected.json()).bill).toEqual({
    billId,
    number: 1,
    name: null,
    total: "0.00",
    paid: "0.00",
    waiting: "0.00",
    owed: "0.00",
    courses: [],
    discount: "0.00",
    setMenus: [],
    tips: null,
    printed: false,
    split: null,
    history: { payments: [], tips: "0.00" },
    payments: [],
    link: expect.stringMatching(/^[A-Za-z0-9_-]{88}\.[A-Za-z0-9_-]{43}$/),
  });
  await db.update(floorZones).set({ tableOrdering: "off" });
  const second = crypto.randomUUID();
  await seedWorkingOrder(db, { id: second, partyId, billNumber: 2 });
  const refreshed = await choose(billId);
  expect(refreshed.status).toBe(200);
  const off = await refreshed.json();
  expect(off.bill).not.toHaveProperty("link");
  expect(off).toMatchObject({
    ordering: { state: "menu_only" },
    bill: { billId, owed: "0.00" },
    bills: [{ billId }, { billId: second }],
    call: "none",
    askGuests: false,
    billRequested: true,
  });
  expect(await (await choose(second)).json()).toMatchObject({ bill: { billId: second } });
  expect(await (await read(pass)).json()).toEqual(table);
  expect((await choose(crypto.randomUUID())).status).toBe(400);
  at = new Date("2026-12-24T00:00:00Z");
  expect((await choose(billId)).status).toBe(410);
  expect((await read(pass)).status).toBe(410);
  expect(lock).not.toHaveBeenCalled();
});

it.each(["Pay", "Return"])(
  "releases each timed-out %s slot once even after a late answer",
  async (action) => {
    const { view } = await fixture();
    const origin = "https://guest.example.org";
    let release!: () => void;
    const late = new Promise<null>((resolve) => (release = () => resolve(null)));
    const handle = vi.fn(() => new Promise<null>(() => {})).mockReturnValueOnce(late);
    const app = cloudApp(
      await guestBuild(),
      { ...view, writePayment: handle, returnPayment: handle },
      undefined,
      async () => origin,
    );
    const requestPayment = () =>
      action === "Return"
        ? app.request("/_order/back/77777777-7777-4777-8777-777777777777")
        : app.request("/_order/api/payments", {
            method: "POST",
            headers: {
              origin,
              authorization: "Bearer key-123456789012",
              "content-type": "application/json",
            },
            body: JSON.stringify({
              submissionId: "77777777-7777-4777-8777-777777777777",
              collection: { expectedTotal: "12.30" },
            }),
          });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const stalled = Array.from({ length: 8 }, requestPayment);
      await vi.advanceTimersByTimeAsync(4001);
      for (const response of await Promise.all(stalled)) expect(response.status).toBe(503);
      expect(handle).toHaveBeenCalledTimes(8);
      const next = Array.from({ length: 8 }, requestPayment);
      await vi.advanceTimersByTimeAsync(0);
      expect(handle).toHaveBeenCalledTimes(16);
      release();
      await vi.advanceTimersByTimeAsync(0);
      const ninth = requestPayment();
      await vi.advanceTimersByTimeAsync(4001);
      expect((await ninth).status).toBe(429);
      for (const response of await Promise.all(next)) expect(response.status).toBe(503);
    } finally {
      vi.useRealTimers();
    }
  },
);

async function callFixture() {
  const db = suite.db;
  const { menu, person: openedBy } = await fixture();
  const zone = await seedZone(db, { name: "Dining" });
  const start = new Date("2026-12-23T12:00:00Z");
  let at = start;
  const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
  const tableCode = await withTransaction(db, async (tx) => {
    const { id } = await saveMenuPeriod(tx, zone.departmentId, {
      name: "Lunch",
      menuId: menu.id,
      staffMenuIds: [],
    });
    const dinner = await saveMenuPeriod(tx, zone.departmentId, {
      name: "Dinner",
      menuId: (await createMenu(tx, { name: "Dinner" })).id,
      staffMenuIds: [],
    });
    await replaceMenuWeek(
      tx,
      zone.departmentId,
      Array.from({ length: 7 }, (_, weekday) => ({
        weekday,
        slots: [
          { periodId: id, startsAt: "11:00", endsAt: "15:00" },
          { periodId: dinner.id, startsAt: "17:00", endsAt: "19:00" },
        ],
      })),
      at,
      1,
    );
    await tx.update(floorZones).set({ tableOrdering: "on" }).where(eq(floorZones.id, zone.id));
    await tx
      .insert(diningTables)
      .values(["Window", "Door"].map((id) => ({ id, label: id, zoneId: zone.id, onFloor: true })));
    return (await tableCodes(tx, ring, false)).get("Window")!;
  });
  const view = createPublicMenuView(db, "en", {
    zoneId: zone.id,
    now: () => at,
    tables: { ring, annotators: [] },
  });
  onTestFinished(() => view.close());
  const origin = "https://guest.example";
  const app = createCustomerMenuApp(
    await guestBuild(),
    view,
    async () => true,
    () => {},
    undefined,
    async () => origin,
  );
  const pass = (await view.ordering!.visit!(tableCode))!.pass;
  const call = (what: string, billId: string | null, from: string | null = origin, token = pass) =>
    app.request("/_order/api/call", {
      method: "POST",
      headers: {
        ...(from === null ? {} : { Origin: from }),
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ what, billId }),
    });
  return {
    db,
    call,
    zoneId: zone.id,
    start,
    origin,
    openedBy,
    advance: (ms: number) => (at = new Date(start.getTime() + ms)),
    read: () => view.ordering!.table!(pass),
  };
}

it("routes guest calls to the current table and keeps the first request time", async () => {
  const { db, call, start, origin, openedBy, advance } = await callFixture();
  const times = async () =>
    await db
      .select({ id: diningTables.id, at: diningTables.callingAt })
      .from(diningTables)
      .orderBy(diningTables.id);
  expect((await call("waiter", null, null)).status).toBe(403);
  expect((await call("waiter", null, "https://other.example")).status).toBe(403);
  expect((await call("waiter", null, origin, "invalid")).status).toBe(401);
  expect((await call("other", null)).status).toBe(400);
  expect((await call("waiter", "unknown")).status).toBe(400);
  expect(await times()).toEqual([
    { id: "Door", at: null },
    { id: "Window", at: null },
  ]);
  for (const delay of [0, 60000]) {
    advance(delay);
    const reply = await call("waiter", null);
    expect(reply.status).toBe(200);
    expect(reply.headers.get("cache-control")).toBe("no-store");
    expect(await reply.json()).toMatchObject({
      table: { call: "calling", ordering: { state: "open" } },
    });
    expect(await times()).toEqual([
      { id: "Door", at: null },
      { id: "Window", at: start.toISOString() },
    ]);
  }
  const at = advance(60000);
  for (const id of ["Window", "Door"]) {
    await db.insert(parties).values({ id, openedBy });
    await db.insert(partyTables).values({ tableId: id, partyId: id, joinedAt: at.toISOString() });
  }
  const billId = crypto.randomUUID();
  await seedWorkingOrder(db, {
    id: billId,
    partyId: "Door",
    billNumber: 1,
  });
  await db.insert(billDepartures).values({ billId, partyId: "Window" });
  expect(await (await call("waiter", billId)).json()).toMatchObject({
    table: { table: { name: "Door" }, movedAlone: true, call: "calling" },
  });
  expect(await times()).toEqual([
    { id: "Door", at: at.toISOString() },
    { id: "Window", at: start.toISOString() },
  ]);
});

it("offers guest calls again two minutes after staff answer and stops outside hours", async () => {
  const { db, call, start, advance, read } = await callFixture();
  await db
    .update(diningTables)
    .set({ onMyWayAt: start.toISOString() })
    .where(eq(diningTables.id, "Window"));
  advance(119999);
  expect(await (await call("waiter", null)).json()).toMatchObject({ table: { call: "coming" } });
  advance(120000);
  expect(await read()).toMatchObject({ table: { call: "none" } });
  expect(await (await call("waiter", null)).json()).toMatchObject({ table: { call: "calling" } });
  expect(
    await db
      .select({ coming: diningTables.onMyWayAt })
      .from(diningTables)
      .where(eq(diningTables.id, "Window")),
  ).toEqual([{ coming: null }]);
  await db.update(diningTables).set({ callingAt: null });
  advance(5 * 3600000);
  expect(await (await call("waiter", null)).json()).toMatchObject({
    table: { call: "not_offered" },
  });
  expect((await db.select().from(diningTables)).every((t) => t.callingAt === null)).toBe(true);
});

it("keeps calls for a moved bill through Off while the destination is staffed", async () => {
  const { db, call, openedBy, start, advance, zoneId } = await callFixture();
  for (const id of ["Window", "Door"]) {
    await db.insert(parties).values({ id, openedBy });
    await db
      .insert(partyTables)
      .values({ tableId: id, partyId: id, joinedAt: start.toISOString() });
  }
  const billId = crypto.randomUUID();
  await seedWorkingOrder(db, { id: billId, partyId: "Door", billNumber: 1 });
  await seedWorkingOrder(db, { id: crypto.randomUUID(), partyId: "Door", billNumber: 2 });
  await db.insert(billDepartures).values({ billId, partyId: "Window" });
  await db.update(floorZones).set({ tableOrdering: "off" });
  await withTransaction(db, (tx) =>
    replaceZoneClosedWeek(
      tx,
      zoneId,
      Array.from({ length: 7 }, (_, weekday) => ({
        weekday,
        ranges: [{ startsAt: "17:00", endsAt: "18:00" }],
      })),
      1,
      start,
    ),
  );
  expect(await (await call("waiter", null)).json()).toMatchObject({
    table: { call: "not_offered", bills: [] },
  });
  advance(4 * 3600000);
  expect(await (await call("bill", billId)).json()).toMatchObject({
    table: { call: "not_offered", billRequested: false },
  });
  advance(3 * 3600000);
  for (const what of ["waiter", "bill", "bill"]) {
    expect(await (await call(what, billId)).json()).toMatchObject({
      table: {
        table: { name: "Door" },
        ordering: { state: "menu_only" },
        movedAlone: true,
        bills: [{ billId }],
        call: "calling",
        billRequested: what === "bill",
      },
    });
  }
});

it("keeps calls and bill requests available after lunch only while the seated party's area is open", async () => {
  const { db, call, start, openedBy, advance, zoneId } = await callFixture();
  const partyId = "party";
  await db.insert(parties).values({ id: partyId, openedBy });
  await db
    .insert(partyTables)
    .values({ tableId: "Window", partyId, joinedAt: start.toISOString() });
  await seedWorkingOrder(db, { id: "open", partyId, billNumber: 1 });
  await withTransaction(db, (tx) =>
    replaceZoneClosedWeek(
      tx,
      zoneId,
      Array.from({ length: 7 }, (_, weekday) => ({
        weekday,
        ranges: [{ startsAt: "17:00", endsAt: "18:00" }],
      })),
      1,
      start,
    ),
  );
  advance(4 * 3600000);
  expect(await (await call("bill", "open")).json()).toMatchObject({
    table: { call: "not_offered", billRequested: false },
  });
  advance(3 * 3600000);
  expect(await (await call("waiter", "open")).json()).toMatchObject({
    table: { call: "calling", ordering: { state: "outside_hours" } },
  });
  expect(await (await call("bill", "open")).json()).toMatchObject({
    table: { billRequested: true },
  });
  advance(4 * 3600000);
  expect(await (await call("waiter", "open")).json()).toMatchObject({
    table: { call: "not_offered" },
  });
});

it("guest calls request the bill once and still reach a waiter after payment", async () => {
  const { db, call, start, openedBy, advance } = await callFixture();
  const partyId = "party";
  await db.insert(parties).values({ id: partyId, openedBy });
  await db
    .insert(partyTables)
    .values({ tableId: "Window", partyId, joinedAt: start.toISOString() });
  await seedWorkingOrder(db, { id: "open", partyId, billNumber: 1 });
  await seedWorkingOrder(db, {
    id: "paid",
    partyId,
    billNumber: 2,
    status: "settled",
    settledAt: start.toISOString(),
  });
  await seedWorkingOrder(db, {
    id: "merged",
    partyId,
    status: "abandoned",
    mergedIntoBillId: "open",
  });
  for (const [what, billId] of [
    ["bill", "paid"],
    ["waiter", "merged"],
  ] as const) {
    const reply = await call(what, billId);
    expect(reply.status).toBe(409);
    expect(await reply.json()).toEqual({ error: { code: "bill.closed", params: { billId } } });
  }
  expect(await (await call("waiter", "paid")).json()).toMatchObject({
    table: { call: "calling", billRequested: false },
  });
  for (const delay of [0, 60000]) {
    advance(delay);
    expect(await (await call("bill", "open")).json()).toMatchObject({
      table: { billRequested: true },
    });
    expect(await db.select().from(parties)).toMatchObject([
      { revision: 1, billRequestedAt: start.toISOString(), quietActivityAt: start.toISOString() },
    ]);
  }
});

it("limits reads to 30 per minute for each order key", async () => {
  const { app } = await collectionApp();
  const read = (key = "correct") =>
    app.request("/_order/api/order", { headers: { Authorization: "Bearer " + key } });
  for (let i = 0; i < 30; i++) expect((await read()).status).toBe(200);
  expect((await read()).status).toBe(429);
  expect((await read("old")).status).toBe(410);
});

it("serves the private order only with a bearer key and never caches it", async () => {
  const { app } = await collectionApp();
  const url = "/_order/api/order";
  const headers = { Authorization: "Bearer correct", "Accept-Language": "ca" };
  const response = await app.request(url, { headers });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ number: 42, language: "ca" });
  expect((await app.request(url + "?key=correct")).status).toBe(401);
  expect(
    (await app.request(url, { headers: { ...headers, Origin: "https://other.example" } })).status,
  ).toBe(403);
  const closed = await app.request(url, { headers: { Authorization: "Bearer old" } });
  expect(closed.status).toBe(410);
  expect(await closed.json()).toEqual({ error: { code: "order.closed", params: {} } });
});

it("names the venue on a payment return without embedding the dishes", async () => {
  const { app, collection } = await collectionApp({ name: "Sunny terrace" });
  expect(await (await ask(app, "/_order/collect")).text()).toContain("Soup");
  const response = await ask(app, "/_order/back/" + crypto.randomUUID());
  expect(response.headers.get("x-robots-tag")).toBe("noindex");
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain("<title>Sunny terrace</title>");
  expect(html).toContain('"members":[]');
  const live = await collection.live();
  collection.live = async () => [live, live];
  const returned = await ask(app, "/_order/back/" + crypto.randomUUID());
  expect(await returned.text()).toContain("<title>Sunny terrace</title>");
});

it("opens collection without a table pass only on a collection host", async () => {
  const { app, make } = await collectionApp();
  const url = "/_order/collect";
  expect((await ask(await make(), url)).status).toBe(404);
  const page = await ask(app, url);
  expect(page.status).toBe(200);
  expect(page.headers.get("cache-control")).toBe("no-store");
  expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  expect(page.headers.get("referrer-policy")).toBe("no-referrer");
  const body = await page.text();
  expect(body).toContain('"place":"collect"');
  expect(body).toContain('"label":"Collection"');
  expect(body).not.toContain('"pass":');
});

it("tells the collection page and a table's page which kind of venue it is", async () => {
  await fixture();
  const view = createPublicMenuView(suite.db, "en", { zoneId: "garden", now: () => new Date() });
  onTestFinished(() => view.close());
  const reached = vi.fn(async (): Promise<object> => ({}));
  const app = cloudApp(await guestBuild(), {
    ...view,
    ordering: {
      ...view.ordering!,
      menu: async () => (await view.read()).menus.get("lunch")?.get("en"),
      visitor: { code: "garden", label: "Garden" },
      visit: async () => null,
      collection: {
        order: async () => ({ order: {} }),
        live: reached,
        check: reached,
        send: reached,
      },
    },
  });
  const pages = async () => [
    await (await ask(app, "/_order/collect")).text(),
    await (await ask(app, "/_order/t/" + "a".repeat(22))).text(),
  ];
  for (const page of await pages()) {
    expect(page).toContain('"place":');
    expect(page).not.toContain('"environment":');
  }
  await stampDeployment(suite.db, "preproduction");
  for (const page of await pages()) expect(page).toContain('"environment":"preproduction"');
  await suite.db.update(deployment).set({ environment: "production" });
  for (const page of await pages()) expect(page).toContain('"environment":"production"');
});

it("serves the collection page for an emailed order without disclosing the key", async () => {
  const { app, make } = await collectionApp();
  const key = "a".repeat(22) + "." + "b".repeat(43);
  const url = "/_order/o/" + key;
  expect((await ask(await make(), url)).status).toBe(404);
  expect((await ask(app, url + "/extra")).status).toBe(404);
  const page = await ask(app, url);
  expect(page.headers.get("x-robots-tag")).toBe("noindex");
  expect(page.status).toBe(200);
  expect(page.headers.get("referrer-policy")).toBe("no-referrer");
  expect(page.headers.get("cache-control")).toBe("no-store");
  const body = await page.text();
  expect(body).toContain('"place":"collect"');
  expect(body).not.toContain(key);
});

it("passes Change to cancellation and returns the cancelled order", async () => {
  const { view } = await fixture();
  const root = await guestBuild();
  const origin = "https://guest.example.org";
  const url = "/_order/api/cancel";
  const submissionId = "77777777-7777-4777-8777-777777777777";
  const headers = {
    origin,
    authorization: "Bearer key-123456789012",
    "content-type": "application/json",
  };
  const request = { method: "POST", headers, body: JSON.stringify({ submissionId }) };
  expect((await cloudApp(root, view).request(url, request)).status).toBe(404);
  const order = { state: "cancelled", refunded: null };
  const cancelOrder = vi.fn(
    async (): ReturnType<NonNullable<Parameters<typeof cloudApp>[1]["cancelOrder"]>> => ({ order }),
  );
  const app = cloudApp(root, { ...view, cancelOrder }, undefined, async () => origin);
  const post = (changes: RequestInit = {}) => app.request(url, { ...request, ...changes });
  expect((await post({ headers: { ...headers, origin: "null" } })).status).toBe(403);
  expect((await post({ headers: { ...headers, authorization: "" } })).status).toBe(401);
  for (const body of [
    { submissionId, change: "true" },
    { submissionId, amount: "12.30" },
    { submissionId: "bad" },
    {},
  ])
    expect((await post({ body: JSON.stringify(body) })).status).toBe(400);
  expect(cancelOrder).not.toHaveBeenCalled();
  expect(await (await post()).json()).toEqual(order);
  expect(cancelOrder).toHaveBeenCalledWith("key-123456789012", submissionId, undefined, false);
  const response = await post({ body: JSON.stringify({ submissionId, change: true }) });
  expect(await response.json()).toEqual(order);
  expect(cancelOrder).toHaveBeenLastCalledWith("key-123456789012", submissionId, undefined, true);
  const error = { code: "order.cannot_cancel", params: { state: "received" } };
  cancelOrder.mockResolvedValueOnce({ status: 409, error });
  const refused = await post();
  expect(refused.status).toBe(409);
  expect(await refused.json()).toEqual({ error });
});

it("serves the table page for a bill link and collection for an order key", async () => {
  const { view } = await fixture();
  const reached = async () => ({});
  const ordering = {
    zoneId: "garden",
    read: reached,
    menu: async () => (await view.read()).menus.get("lunch")?.get("en"),
    visitor: { code: "garden", label: "Garden" },
    visit: async () => null,
  };
  const collection = { order: vi.fn(), live: reached, check: reached, send: reached };
  const build = await guestBuild();
  const link = "a".repeat(88) + "." + "b".repeat(43);
  for (const offered of [undefined, collection]) {
    const app = cloudApp(build, { ...view, ordering: { ...ordering, collection: offered } });
    const page = await ask(app, "/_order/o/" + link);
    expect(page.status).toBe(200);
    const told = ["x-robots-tag", "referrer-policy", "cache-control"];
    expect(told.map((h) => page.headers.get(h))).toEqual(["noindex", "no-referrer", "no-store"]);
    const body = await page.text();
    expect(body).toContain('"order":{"place":"garden","label":"Garden","visit":true');
    expect(body).not.toContain(link);
    for (const wrong of [link.slice(1), "a" + link, link + "/extra"])
      expect((await ask(app, "/_order/o/" + wrong)).status).toBe(404);
    const order = await ask(app, "/_order/o/" + link.slice(66));
    expect(order.status).toBe(offered ? 200 : 404);
    if (offered) expect(await order.text()).toContain('"place":"collect"');
  }
});

it("leaves room for a new menu visit when dish photos reach their limit", async () => {
  const { view, photo } = await fixture(true);
  const app = createCustomerMenuApp(await guestBuild(), view, async () => true, vi.fn());
  const clock = vi.spyOn(performance, "now").mockReturnValue(performance.now());
  onTestFinished(() => clock.mockRestore());
  const picture = () =>
    ask(app, `/_customer-menu/photos/v1/${photo!.filename}/square/5000-5000-100.webp`);
  const burst = await Promise.all([
    ...Array.from({ length: 8 }, picture),
    ask(app, "/en/menu/lunch"),
  ]);
  expect(burst.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200, 429, 429, 200]);
  clock.mockReturnValue(performance.now() + 1000);
  for (let n = 0; n < 90; n++) expect((await picture()).status).toBe(200);
  const refused = await picture();
  expect(refused.status).toBe(429);
  expect(refused.headers.get("retry-after")).toBe("1");
  for (let n = 0; n < 30; n++) expect((await ask(app, "/en/menu/lunch")).status).toBe(200);
  expect((await ask(app, "/en/menu/lunch")).status).toBe(429);
});

it("reports the first available phone while offering each department separately", async () => {
  const { make, collection } = await collectionApp();
  const live = [null, "+34 123 456 789", "123"].map((phone, i) => ({
    departmentId: String(i),
    departmentName: "Counter " + i,
    departmentAddress: "counter-" + i,
    defaultLanguage: "en",
    languages: ["en", "es"],
    venue: { name: "Terrace", phone },
    ordering: { state: "paused" },
  }));
  const app = await make({ ...collection, live: async () => live });
  const response = await ask(app, "/order");
  expect(response.status).toBe(200);
  const chooser = await response.text();
  expect(chooser).toContain('"collectionOnly":true');
  expect(chooser).toContain('"menus":[]');
  expect(chooser).toContain('"departmentAddress":"counter-2"');
  expect(chooser).toContain('"departmentName":"Counter 0"');
  expect((await ask(app, "/es/pedir/old")).headers.get("location")).toBe("/es/pedir");
  const home = await ask(app, "/");
  expect(home.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  const both = await home.text();
  expect(both).toContain('"departmentAddress":"counter-1"');
  expect(both).toContain('"address":"lunch"');
  expect(response.headers.get("X-Waitron-Collection")).toBe("1");
  expect(response.headers.get("X-Waitron-Collection-Phone")).toBe("+34 123 456 789");
  const available = await ask(app, "/_order/api/live/collect");
  expect(await available.json()).toEqual(live);
  expect(available.headers.get("cache-control")).toBe("public, max-age=5");
});

it("reports collection separately from table visits, including paused and closed counters", async () => {
  const { make, collection, stop } = await collectionApp();
  const venue = { name: "Terrace", phone: "+34 123 456 789" };
  const ordering = { state: "paused" };
  const live = async () => ({ ordering, venue, languages: ["en", "es"], defaultLanguage: "en" });
  const app = await make({ ...collection, live });
  for (const [path, code] of [
    ["/_order/collect", 200],
    ["/pedir", 302],
    ["/es/pedir", 200],
    ["/fr/order", 404],
    ["/en", 200],
    ["/", 200],
  ] as const) {
    for (const method of ["GET", "HEAD"]) {
      const response = await app.request(path, { method });
      expect(response.status, path).toBe(code);
      expect(response.headers.get("X-Waitron-Collection"), path).toBe("1");
      expect(response.headers.get("X-Waitron-Collection-Phone"), path).toBe(venue.phone);
      if (method === "HEAD") expect(await response.text()).toBe("");
    }
  }
  expect((await ask(app, "/pedir")).headers.get("location")).toBe("/order");
  expect((await ask(app, "/es/order")).headers.get("location")).toBe("/es/pedir");
  const spanish = await ask(app, "/es/pedir");
  expect(spanish.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  expect(await spanish.text()).toContain('"language":"es"');
  for (const path of ["/_order/t/garden", "/en/menu/lunch", "/_order/api/live/collect"]) {
    const reply = await ask(app, path);
    expect(reply.headers.has("X-Waitron-Collection"), path).toBe(false);
    expect(reply.headers.has("X-Waitron-Collection-Phone"), path).toBe(false);
  }
  ordering.state = "closed";
  expect((await ask(app, "/")).headers.get("X-Waitron-Collection")).toBe("1");
  venue.phone = "";
  expect((await ask(app, "/")).headers.has("X-Waitron-Collection-Phone")).toBe(false);
  venue.phone = "123456789";
  ordering.state = "off";
  for (const path of ["/", "/en", "/order", "/_order/collect"]) {
    const reply = await ask(app, path);
    expect(reply.headers.get("X-Waitron-Collection"), path).toBe("0");
    expect(reply.headers.has("X-Waitron-Collection-Phone"), path).toBe(false);
    if (path === "/order") expect(reply.status).toBe(404);
    if (path === "/") expect(reply.headers.get("location")).toBe("/en/menu/lunch");
  }
  stop();
  const down = await ask(app, "/");
  expect(down.status).toBe(503);
  expect(down.headers.has("X-Waitron-Collection")).toBe(false);
});

it("offers collection beside published menus or by itself and keeps embedding read-only", async () => {
  const { make, collection, menu } = await collectionApp();
  const live = async () => ({
    venue: { name: "Terrace", address: "Main Street" },
    ordering: { state: "open" },
    now: { readyAt: "2026-12-27T13:20:00Z" },
    languages: ["en", "es"],
    defaultLanguage: "en",
  });
  const app = await make({ ...collection, live });
  const front = async (path: string) => {
    const response = await ask(app, path);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    return response.text();
  };
  const page = await front("/es");
  expect(page).toContain('"language":"es"');
  expect(page).toContain('"address":"lunch"');
  expect(page).toContain("Main Street");
  expect(page).toContain("2026-12-27T13:20:00Z");
  expect((await ask(app, "/menu")).headers.get("location")).toBe("/en/menu/lunch");
  expect((await ask(app, "/en/menu/lunch")).headers.has("content-security-policy")).toBe(false);
  await withTransaction(suite.db, (tx) =>
    saveCustomerMenuOnlineSettings(tx, menu.id, { ...online, enabled: false }),
  );
  expect(await front("/")).toContain('"menus":[]');
  const later = await make({
    ...collection,
    live: async () => ({
      ...(await live()),
      now: null,
      times: [{ at: "2026-12-27T14:00:00Z" }, { at: "2026-12-27T15:00:00Z" }],
    }),
  });
  const before = await (await ask(later, "/")).text();
  expect(before).toContain("2026-12-27T14:00:00Z");
  expect(before).not.toContain("2026-12-27T15:00:00Z");
  expect((await ask(app, "/menu")).status).toBe(404);
  const off = await make();
  const missing = await off.request("/", { method: "HEAD" });
  expect(missing.status).toBe(404);
  expect(missing.headers.get("X-Waitron-Collection")).toBe("0");
});

it("leaves Cloud's collection contact alone on a refused host", async () => {
  const { view } = await fixture();
  const app = createCustomerMenuApp(
    await guestBuild(),
    view,
    async () => false,
    () => {},
  );
  const reply = await ask(app, "/");
  expect(reply.status).toBe(404);
  expect(reply.headers.has("X-Waitron-Collection")).toBe(false);
});

it("keeps a named collection link on its department even when only another remains", async () => {
  const { make, collection } = await collectionApp();
  const counter = (address: string) => ({
    departmentId: crypto.randomUUID(),
    departmentAddress: address,
    departmentName: address.toUpperCase(),
    venue: { name: "Terrace" },
    languages: ["en", "es", "ca-valencia"],
    defaultLanguage: "es",
    ordering: { state: "open" },
  });
  const deli = counter("deli");
  const restaurant = counter("restaurant");
  let live: object = [restaurant, deli];
  const app = await make({ ...collection, live: async () => live });
  const emailed = await ask(app, "/_order/o/" + "a".repeat(22) + "." + "b".repeat(43));
  expect(emailed.headers.has("X-Waitron-Collection")).toBe(false);
  const html = await emailed.text();
  expect(html).toContain("<title>Terrace</title>");
  expect(html).toContain('"venueName":"Terrace"');
  const page = await ask(app, "/pedir/deli");
  expect(page.status).toBe(200);
  const body = await page.text();
  expect(body).toContain(deli.departmentId);
  expect(body).toContain("<title>Terrace</title>");
  expect(body).toContain('"venueName":"Terrace"');
  expect((await ask(app, "/ca-valencia/order/deli")).headers.get("location")).toBe(
    "/ca-valencia/demanar/deli",
  );
  for (const remaining of [{ ...deli, departmentAddress: "snacks" }, restaurant]) {
    live = remaining;
    const stale = await ask(app, "/pedir/deli");
    expect.soft(stale.status).toBe(200);
    const body = await stale.text();
    expect.soft(body).toContain('"collectionOnly":true');
    expect.soft(body).toContain('"departmentName":"' + remaining.departmentName + '"');
    expect.soft(body).toContain('"departmentAddress":"' + remaining.departmentAddress + '"');
  }
  expect(await (await ask(app, "/pedir")).text()).toContain(restaurant.departmentId);
  expect(await (await ask(app, "/_order/collect")).text()).toContain(restaurant.departmentId);
  live = { ...restaurant, ordering: { state: "off" } };
  expect((await ask(app, "/pedir/deli")).headers.get("location")).toBe("/_order/collect");
});
