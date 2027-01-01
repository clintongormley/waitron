import type { BookingGuests } from "@waitron/module";
import { authenticateBookingKey } from "./booking-public/key.js";
import type { BookingView } from "./booking-public/routes.js";
import {
  cancelBooking,
  changeBooking,
  placeBooking,
  readBooking,
  type GuestBookingDeps,
} from "./booking-public/send.js";
import { guestVenue } from "./booking-public/venue.js";
import { readGuestLanguage } from "./guest-line-names.js";
import { withTransaction } from "@waitron/db";
import { changeGuestDish } from "./guest-dish.js";
import {
  checkTableOrder,
  placeTableOrder,
  tableOrderStatus,
  withdrawTableOrder,
} from "./guest-send.js";
import { checkCollection, placeCollectionOrder } from "./collection-send.js";
import { addressLines } from "./venue-address.js";
import { verifyOrderKey } from "./collection-key.js";
import { collectionOrderView } from "./collection-view.js";
import type { TradingContext } from "./trading-context.js";
import type { KeyRing } from "@waitron/credentials";
import type { FloorAnnotator, TableRemoval } from "@waitron/module";
import { currentGuestMenu } from "./guest-table.js";
import { GuestPaymentRefusal } from "./guest-payment.js";
import { setGuestSplit, type SplitPress } from "./guest-split.js";
import {
  billLink,
  openBillLink,
  openVisit,
  resolveVisit,
  tableSummary,
  type TableOptions,
  verifiedPassBody,
} from "./guest-visit.js";
import { prepareMenuAppearance } from "@waitron/customer-menu/appearance";
import type { CustomerMenuSnapshot } from "@waitron/customer-menu/snapshot";
import {
  menus,
  readDeploymentEnvironment,
  readVenueClock,
  readVenueSettings,
  statementChunks,
  subscribeToChanges,
  type Database,
  type Transaction,
} from "@waitron/db";
import {
  mediaImages,
  parseRendition,
  readImageBytes,
  readPresentationsWithPreview,
  renderRendition,
  RenditionCache,
} from "@waitron/media";
import {
  customerMenuAppearanceFor,
  EACH_UNIT_ID,
  liveVersions,
  nextQueuedMenuActivation,
  readContentLanguages,
  readCustomerMenuFont,
  readLiveDocuments,
  readLiveState,
} from "@waitron/menu";
import {
  AppError,
  publicGuestMenu,
  resolveMenuText,
  settingsChangeType,
  type GuestMember,
  type MenuDocument,
} from "@waitron/shared";
import { and, eq, isNotNull } from "drizzle-orm";
import { collectionDepartments, readCollectionTimes } from "@waitron/venue-service";
import { VENUE_SERVICE } from "./modules.js";
import { SERVER_THEME_DEFAULTS } from "./theme-defaults.js";

export const CUSTOMER_PHOTOS = "/_customer-menu/photos/";
export const CUSTOMER_FONTS = "/_customer-menu/fonts/";
type Photo = NonNullable<ReturnType<typeof parseRendition>>;

export function collectPhotoReferences(members: GuestMember[], references: Set<string>): void {
  for (const member of members) {
    if (member.kind === "section") collectPhotoReferences(member.members, references);
    if (member.kind === "product" && member.image !== null) references.add(member.image);
  }
}

function admitPhoto(url: string, photos: Map<string, Photo>): string | undefined {
  const rendition = url.slice("/media/renditions/".length);
  const [version, source, kind, frame] = rendition.split("/") as [string, string, string, string];
  const recipe = parseRendition(version, source, kind, frame);
  if (recipe === null) return undefined;
  const path = CUSTOMER_PHOTOS + rendition;
  photos.set(path, recipe);
  return path;
}

async function buildView(
  db: Database,
  venueLocale: string,
  order?: { menuId: string; edition: string },
) {
  const online = await db
    .select({ id: menus.id, address: menus.onlineAddress, photos: menus.onlinePhotos })
    .from(menus)
    .where(
      and(
        eq(menus.active, true),
        eq(menus.kind, "menu"),
        order
          ? eq(menus.id, order.menuId)
          : and(eq(menus.onlineEnabled, true), isNotNull(menus.onlineAddress)),
      ),
    )
    .orderBy(menus.onlineAddress);
  const snapshots = new Map<string, Map<string, CustomerMenuSnapshot>>();
  const photos = new Map<string, Photo>();
  const fonts = new Set<string>();
  const previews = new Map<string, { path: string; width: number }>();
  const venue = online.length ? (await readVenueSettings(db)).doc : undefined;
  async function menuStyle(menuId: string | null) {
    const appearance = prepareMenuAppearance(
      SERVER_THEME_DEFAULTS,
      await customerMenuAppearanceFor(db, menuId),
    );
    const fontUrls = Object.fromEntries(
      (appearance?.fontHashes ?? []).map((hash) => {
        if (menuId !== null) fonts.add(hash);
        return [hash, `${CUSTOMER_FONTS}${hash}.woff2`];
      }),
    );
    return { appearance, ...(appearance?.fontHashes && { fontUrls }) };
  }
  const view = {
    frontStyle: order ? undefined : await menuStyle(null),
    menus: snapshots,
    photos,
    fonts,
    previews,
    venueName: venue?.name ?? "",
    venueAddress: venue ? addressLines(venue).join(", ") : null,
  };
  if (online.length === 0) return { view, expiresAt: Infinity };
  const menuIds = online.map(({ id }) => id);
  // An edition can fall due during the rebuild, so read the deadline before the versions.
  const next = await nextQueuedMenuActivation(db, new Date(), menuIds);
  const languages = await readContentLanguages(db, venueLocale);
  const live = await readLiveDocuments(db, menuIds);
  for (const { id, address: publicAddress, photos: size } of online) {
    const edition = live.get(id);
    const address = order ? "" : publicAddress;
    if (!edition || address === null || (order && order.edition !== edition.versionId)) continue;
    const { appearance, fontUrls } = await menuStyle(id);
    const localized = languages.languages.map((language) =>
      publicGuestMenu(
        edition.document,
        languages,
        language,
        EACH_UNIT_ID,
        order ? { edition: order.edition, maxQuantity: 50 } : "shareable",
      ),
    );
    const photoUrls: CustomerMenuSnapshot["photoUrls"] = {};
    const dishes = new Set<string>();
    if (size !== "none") for (const menu of localized) collectPhotoReferences(menu.members, dishes);
    const references = new Set(dishes);
    if (appearance?.logoImage) references.add(appearance.logoImage);
    let logoUrl: string | undefined;
    for (const chunk of statementChunks(mediaImages, [...references])) {
      for (const [ref, presentation] of Object.entries(
        await readPresentationsWithPreview(db, chunk),
      )) {
        const preview = admitPhoto(presentation.preview, photos);
        if (preview) previews.set(ref, { path: preview, width: presentation.storedWidth });
        if (ref === appearance?.logoImage) logoUrl = admitPhoto(presentation.display, photos);
        if (dishes.has(ref)) {
          const list = admitPhoto(presentation.square, photos);
          const detail = admitPhoto(presentation.till, photos);
          if (list && detail) photoUrls[ref] = { list, detail };
        }
      }
    }
    snapshots.set(
      address,
      new Map(
        localized.map((menu) => [
          menu.language,
          {
            address,
            defaultLanguage: languages.defaultLanguage,
            photos: size,
            menu,
            photoUrls,
            logoUrl,
            ...(appearance?.fontHashes && { fontUrls }),
            appearance,
          },
        ]),
      ),
    );
  }
  return { view, expiresAt: next?.getTime() ?? Infinity };
}

const VIEW_CHANGES = new Set([
  "menus",
  "menu_releases",
  "customer_menu_styles",
  "media_images",
  settingsChangeType("venue"),
]);

interface OrderingArea {
  payment?: TableOptions["payment"];
  collection?: { ring: KeyRing };
  tables?: {
    removals?: readonly TableRemoval[];
    ring: KeyRing;
    annotators: readonly FloorAnnotator[];
  };
  visitor?: { code: string; label: string };
  zoneId: string;
  now: () => Date;
}

function readAvailability(db: Database, venueLocale: string, area: OrderingArea) {
  return db.withReadTransaction(async (tx) => {
    const at = area.now();
    const { running, current, state } = await currentGuestMenu(tx, area.zoneId, at);
    const { departmentId } = await VENUE_SERVICE.resolveZoneContext(tx, area.zoneId);
    const open = state === "open";
    const next = open
      ? null
      : await VENUE_SERVICE.resolveNextDepartmentMenu(
          tx,
          departmentId,
          at,
          area.zoneId,
          new Set((await liveVersions(tx, undefined, "metadata")).keys()),
        );
    const menuId = current ? running : next?.menuId;
    const edition =
      current || (menuId ? (await readLiveDocuments(tx, [menuId])).get(menuId) : undefined);
    return {
      menuId,
      live: {
        ...(await readLiveBasics(tx, venueLocale, at, departmentId, edition ? [edition] : [])),
        ordering:
          open && edition
            ? { state: "open" }
            : { state: "closed", opensAt: edition ? (next?.opensAt ?? null) : null },
        menuVersionId: edition?.versionId ?? null,
        now: null,
        times: [],
      },
    };
  });
}

async function readLiveBasics(
  tx: Transaction,
  venueLocale: string,
  at: Date,
  departmentId: string | null,
  editions: { versionId: string; document: MenuDocument }[],
  collection = false,
) {
  const receipt =
    departmentId &&
    (await VENUE_SERVICE.readDepartmentReceipt(tx, { receiptLanguages: [] }, departmentId));
  const { doc } = await readVenueSettings(tx);
  const { timeZone } = await readVenueClock(tx);
  const config = await readContentLanguages(tx, venueLocale);
  const { languages, defaultLanguage } = config;
  const documents = editions.map(({ document }) => document);
  return {
    version: 1,
    at: at.toISOString(),
    timeZone,
    currency: "EUR",
    venue: {
      name: doc.name,
      address: collection ? addressLines(doc).join(", ") || null : doc.addressLine1,
      phone: (receipt && receipt.phone) || null,
    },
    languages,
    defaultLanguage,
    menus: editions.map(({ versionId, document }) => ({
      menuVersionId: versionId,
      names: collection
        ? Object.fromEntries(
            languages.map((language) => [
              language,
              resolveMenuText(
                document.menuNames,
                document.menuName,
                { kind: "customer", language },
                config,
              ).text,
            ]),
          )
        : document.menuNames,
    })),
    soldOut: documents.length
      ? (await readLiveState(tx, documents, true)).unavailable
      : { products: [], optionLabels: [] },
  };
}

function collectionEditions(day: Awaited<ReturnType<typeof readCollectionTimes>>) {
  const { menu, times } = day;
  const editionOf = (id: string) => day.menus.find(({ menuId }) => menuId === id)!;
  const named = [...(menu ? [menu] : []), ...times.map(({ menuId }) => editionOf(menuId))];
  const editions = [...new Map(named.map((menu) => [menu.versionId, menu])).values()];
  return { editionOf, editions };
}

async function liveDays(tx: Transaction, at: Date) {
  const choices = await collectionDepartments(tx);
  if (!choices.length) {
    const day = await readCollectionTimes(tx, at, { live: true });
    const departmentId =
      day.zoneId && (await VENUE_SERVICE.resolveZoneContext(tx, day.zoneId)).departmentId;
    return [{ departmentId, day, departmentName: undefined, departmentAddress: undefined }];
  }
  const days = [];
  for (const { departmentId, departmentName, departmentAddress } of choices)
    days.push({
      departmentId,
      departmentName,
      departmentAddress,
      day: await readCollectionTimes(tx, at, { live: true, departmentId }),
    });
  return days;
}

function readCollectionLive(db: Database, venueLocale: string, at: Date) {
  return db.withReadTransaction(async (tx) => {
    const days = await liveDays(tx, at);
    const answers = [];
    for (const { day, departmentId, departmentName, departmentAddress } of days) {
      const { enabled, times, menu, reopensAt } = day;
      const { editionOf, editions } = collectionEditions(day);

      const now = times.find((time) => time.now);
      answers.push({
        ...(enabled ? { departmentId, departmentName, departmentAddress } : {}),
        ...(await readLiveBasics(tx, venueLocale, at, departmentId, editions, true)),
        ordering:
          day.pause ??
          (times.length
            ? { state: "open" }
            : { state: enabled ? "closed" : "off", opensAt: reopensAt }),
        menuVersionId: menu?.versionId ?? null,
        now: now ? { readyAt: now.wantedAt, menuVersionId: editionOf(now.menuId).versionId } : null,
        times: times
          .filter((time) => !time.now)
          .map(({ wantedAt, menuId }) => ({
            at: wantedAt,
            menuVersionId: editionOf(menuId).versionId,
          })),
      });
    }
    return answers.length === 1 ? answers[0]! : answers;
  });
}

/** One read at a time, shared by every phone that asks while it runs. */
export function sharedRead<T>(read: () => Promise<T>) {
  let pending: Promise<T> | undefined;
  return () => (pending ??= read().finally(() => (pending = undefined)));
}

export function collectionLive(db: Database, venueLocale: string, now: () => Date) {
  return sharedRead(() => readCollectionLive(db, venueLocale, now()));
}

export function createPublicMenuView(
  db: Database,
  venueLocale: string,
  area?: OrderingArea,
  cfg?: TradingContext,
  guests?: Omit<GuestBookingDeps, "db" | "offer" | "serving"> & {
    reader: BookingGuests;
    /** The box may serve and its time is confirmed. */
    ready: () => boolean;
  },
) {
  const booking = area?.tables?.annotators.find((a) => a.seating)?.seating?.read;
  const renditions = new RenditionCache({ maxPending: 7 });
  let revision = 0;
  let ready: Awaited<ReturnType<typeof buildView>> | undefined;
  let ordered: { edition: string; view: NonNullable<typeof ready>["view"] } | undefined;
  const collected = new Map<string, NonNullable<typeof ready>["view"]>();
  let pending: Promise<void> | undefined;
  const close = subscribeToChanges(({ resources }) => {
    if (resources.some(({ type }) => VIEW_CHANGES.has(type))) {
      revision++;
      ready = undefined;
      ordered = undefined;
      collected.clear();
    }
  });

  async function read() {
    while (ready === undefined || ready.expiresAt <= Date.now()) {
      if (pending === undefined) {
        const building = revision;
        pending = buildView(db, venueLocale)
          .then((view) => {
            if (building === revision) ready = view;
          })
          .finally(() => {
            pending = undefined;
          });
      }
      await pending;
    }
    return ready.view;
  }

  async function orderView(requested?: string) {
    if (!area) return;
    for (;;) {
      const building = revision;
      const { menuId, live } = await readAvailability(db, venueLocale, area);
      const edition = live.menuVersionId;
      if (!menuId || !edition || (requested && requested !== edition)) return;
      if (ordered?.edition !== edition) {
        const { view } = await buildView(db, venueLocale, { menuId, edition });
        if (building !== revision) continue;
        ordered = { edition, view };
      }
      return { view: ordered.view, language: live.defaultLanguage };
    }
  }

  async function collectionMenu(requested?: string, language?: string, departmentId?: string) {
    if (!area?.collection || !cfg) return;
    for (;;) {
      const building = revision;
      const days = await db.withReadTransaction((tx) => liveDays(tx, area.now()));
      const editions = days.flatMap(({ day }) => collectionEditions(day).editions);
      for (const id of collected.keys()) {
        if (!editions.some((item) => item.versionId === id)) collected.delete(id);
      }
      const current = departmentId
        ? days.find((item) => item.departmentId === departmentId)
        : days.length === 1
          ? days[0]
          : undefined;
      const selected = requested
        ? editions.find((item) => item.versionId === requested)
        : current
          ? (current.day.menu ?? collectionEditions(current.day).editions[0])
          : undefined;
      if (!selected) {
        if (requested) return;
        // An existing order still needs its status page after the counter closes.
        const { defaultLanguage, languages } = await readContentLanguages(db, venueLocale);
        return {
          address: "",
          defaultLanguage,
          photos: "none",
          photoUrls: {},
          menu: {
            name: (await readVenueSettings(db)).doc.name,
            language: language && languages.includes(language) ? language : defaultLanguage,
            languages: [...languages],
            members: [],
            ordering: { edition: "", maxQuantity: 0 },
          },
        } satisfies CustomerMenuSnapshot;
      }
      const { menuId, versionId: edition } = selected;
      const view =
        collected.get(edition) ?? (await buildView(db, venueLocale, { menuId, edition })).view;
      if (building !== revision) continue;
      collected.set(edition, view);
      const menus = view.menus.get("");
      return language
        ? menus?.get(language)
        : menus?.get(menus.values().next().value?.defaultLanguage ?? "");
    }
  }

  async function collectionAsset<T>(
    lookup: (view: NonNullable<typeof ready>["view"]) => T | undefined,
  ) {
    if (!area?.collection || !cfg) return;
    for (const view of collected.values()) {
      const match = lookup(view);
      if (match) return match;
    }
    const days = await db.withReadTransaction((tx) => liveDays(tx, area.now()));
    for (const { versionId } of days.flatMap(({ day }) => collectionEditions(day).editions)) {
      if (collected.has(versionId)) continue;
      await collectionMenu(versionId);
      const view = collected.get(versionId);
      const match = view && lookup(view);
      if (match) return match;
    }
  }

  const assets = async () => ordered?.view ?? (await orderView())?.view;
  async function hasFont(hash: string) {
    const view = await read();
    if (view.fonts.has(hash)) return true;
    if (view.frontStyle?.appearance?.fontHashes?.includes(hash)) {
      if (view.menus.size > 1) return true;
      if (
        area?.collection &&
        cfg &&
        (await db.withReadTransaction(collectionDepartments)).length > 0
      )
        return true;
    }
    return (
      (await collectionAsset((menu) => menu.fonts.has(hash))) || (await assets())?.fonts.has(hash)
    );
  }
  const photoFor = async (path: string) =>
    (await collectionAsset((view) => view.photos.get(path))) ??
    (await assets())?.photos.get(path) ??
    (await read()).photos.get(path);

  const saving = guests && {
    ...guests,
    db,
    offer: guests.saves.checkOffer,
    serving: guests.ready,
  };
  const guestView: BookingView | undefined = saving && {
    ready: saving.ready,
    book: placeBooking.bind(null, saving),
    open: readBooking.bind(null, saving),
    change: changeBooking.bind(null, saving),
    cancel: cancelBooking.bind(null, saving),
    read: async ({ key, ...ask }) => {
      const result = await db.withReadTransaction(async (tx) => {
        const { ring, saves, room, reader } = saving;
        const now = saving.now();
        const opened =
          key === undefined ? undefined : await authenticateBookingKey(tx, ring, saves, key, now);
        if (opened && "error" in opened) return opened.error;
        const { languages: content } = await readGuestLanguage(tx, undefined);
        const { defaultLanguage, languages } = content;
        const query = { ...ask, changing: opened?.bookingId };
        const answer = await reader(tx, room, now, query, content);
        if (!answer || !("departments" in answer)) return answer;
        const { doc } = await readVenueSettings(tx);
        return {
          ...answer,
          venue: await guestVenue(tx, answer.departmentId),
          languages: [defaultLanguage, ...languages.filter((l) => l !== defaultLanguage)],
          privacyNoticeUrl: doc.privacyNoticeUrl ?? undefined,
          otherOffers: !!(area?.collection && cfg && (await collectionDepartments(tx)).length),
        };
      }, "guest");
      if (result && typeof result === "object" && "venue" in result && !result.otherOffers)
        return { ...result, otherOffers: (await read()).menus.size > 0 };
      return result;
    },
  };
  return {
    read,
    booking: guestView,
    ...(area && {
      ordering: {
        zoneId: area.zoneId,
        visitor: area.visitor,
        environment: () => readDeploymentEnvironment(db),
        collection:
          area.collection && cfg
            ? collectionRoutes(db, venueLocale, cfg, area.now, area.collection.ring)
            : undefined,
        signedVisit:
          area.tables &&
          ((token: string) =>
            db.withReadTransaction((tx) =>
              verifiedPassBody(tx, area.tables!.ring, "table-visit", token),
            )),
        visitOrder:
          area.tables && cfg
            ? (pass: string, id: string, withdraw: boolean, approved?: boolean) =>
                (withdraw ? withdrawTableOrder : tableOrderStatus)(
                  { db, cfg, now: area.now, ring: area.tables!.ring, booking },
                  pass,
                  id,
                  approved,
                )
            : undefined,
        tableOrder:
          area.tables && cfg
            ? (
                pass: string,
                body: unknown,
                serving?: () => boolean,
                language?: string,
                lineId?: string,
              ) => {
                const deps = {
                  db,
                  cfg,
                  now: area.now,
                  ring: area.tables!.ring,
                  removals: area.tables!.removals,
                  booking,
                  payment: area.payment,
                };
                if (!serving) return checkTableOrder(deps, pass, body);
                return lineId
                  ? changeGuestDish({ ...deps, serving }, pass, lineId, body, language)
                  : placeTableOrder({ ...deps, serving }, pass, body, language);
              }
            : undefined,
        ...(area.tables &&
          tableReads(db, area.now, area.tables.ring, { booking, payment: area.payment })),
        read: async () => (await readAvailability(db, venueLocale, area)).live,
        async menu(edition?: string, language?: string, collect = false, departmentId?: string) {
          if (collect) return collectionMenu(edition, language, departmentId);
          if (edition && area.collection && cfg) {
            const menu = await collectionMenu(edition, language);
            if (menu || !area.visitor) return menu;
          }
          const result = await orderView(edition);
          return result?.view.menus.get("")?.get(language ?? result.language);
        },
      },
    }),
    async readFont(hash: string) {
      if (!(await hasFont(hash))) return null;
      const bytes = await readCustomerMenuFont(db, hash);
      return (await hasFont(hash)) ? (bytes ?? null) : null;
    },
    async readPhoto(path: string) {
      const recipe = await photoFor(path);
      if (!recipe) return null;
      const bytes = await renditions.get(path, async () => {
        const source = await readImageBytes(db, recipe.source);
        if (!source) throw new Error("Customer menu photo source missing");
        return renderRendition(source.bytes, recipe.shape, recipe.framing);
      });
      return (await photoFor(path)) ? bytes : null;
    },
    close,
  };
}

function collectionRoutes(
  db: Database,
  venueLocale: string,
  cfg: TradingContext,
  now: () => Date,
  ring: KeyRing,
) {
  const deps = { db, cfg, now, ring };
  return {
    live: collectionLive(db, venueLocale, now),
    order: (key: string, language?: string) =>
      db.withReadTransaction(async (tx) => {
        const at = now();
        const proof = await verifyOrderKey(tx, ring, key, at.getTime());
        if ("error" in proof) return proof;
        return {
          order: await collectionOrderView(tx, proof.workingOrderId, {
            now: at,
            payment: null,
            language,
          }),
        };
      }),
    check: (body: unknown) => checkCollection(deps, body),
    async send(body: unknown, serving: () => boolean, language: string | undefined) {
      const sent = await placeCollectionOrder({ ...deps, serving }, body);
      if ("error" in sent) return sent;
      const { orderKey, workingOrderId } = sent;
      const order = await db.withReadTransaction((tx) =>
        collectionOrderView(tx, workingOrderId, { now: now(), payment: null, language }),
      );
      return { orderKey, order };
    },
  };
}

function splitRefusal(error: unknown): {
  status: 400 | 401 | 409 | 410;
  error: string;
  field?: string;
  billId?: string;
} {
  if (error instanceof GuestPaymentRefusal)
    return { status: error.status, error: error.code, ...error.params };
  if (
    error instanceof AppError &&
    (error.code === "copied_bill.unanswered" || error.code === "submission.id_reused")
  )
    return { status: 409, error: error.code };
  throw error;
}

function tableReads(db: Database, now: () => Date, ring: KeyRing, options: TableOptions) {
  const summary = tableSummary(ring, options, db);
  // Only here: an order's and a dish's reply are saved, and a saved link would still work.
  const read = async (...args: Parameters<typeof summary>) => {
    const result = await summary(...args);
    if (result.error !== undefined) return result;
    const { replaced, table } = result;
    const { bill } = table;
    const paid = table.bills.some((b) => b.billId === bill?.billId && b.paid);
    // With a bill, `menu_only` means the area's table ordering is Off, not that the area is closed.
    if (!bill || replaced || paid || table.ordering.state === "menu_only") return { table };
    const [tx, pass, at] = args;
    const link = await billLink(tx, ring, pass, bill.billId, at.getTime());
    return { table: { ...table, bill: { ...bill, ...(typeof link === "string" && { link }) } } };
  };
  return {
    visit: (code: string) =>
      db.withReadTransaction(async (tx) => {
        const at = now();
        const scan = await openVisit(tx, ring, code, at.getTime());
        if ("error" in scan) return null;
        const result = await summary(tx, scan.pass, at);
        if ("error" in result) return null;
        return { pass: scan.pass, endsAt: scan.endsAt, table: result.table };
      }),
    openBill: (link: string, language?: string) =>
      db.withReadTransaction(async (tx) => {
        const at = now();
        const opened = await openBillLink(tx, ring, link, at.getTime());
        if ("error" in opened) return null;
        const { pass, endsAt, billId } = opened;
        const result = await read(tx, pass, at, billId, language);
        if ("error" in result || !result.table.bill || !("link" in result.table.bill)) return null;
        return { pass, endsAt, table: result.table };
      }),
    call: (pass: string, what: "waiter" | "bill", billId?: string, language?: string) =>
      withTransaction(db, (tx) => read(tx, pass, now(), billId, language, what)),
    split: (pass: string, press: SplitPress, language?: string) =>
      withTransaction(db, async (tx) => {
        const at = now();
        const { billId } = press;
        const visit = await resolveVisit(tx, ring, pass, at.getTime(), billId);
        if (visit.error !== undefined) return visit;
        if (visit.billId !== billId) return { status: 409, error: "bill.closed", billId } as const;
        await setGuestSplit(tx, press, pass, at, visit.tableId, options.payment);
        return read(tx, pass, at, billId, language);
      }).catch(splitRefusal),
    table: (pass: string, billId?: string, language?: string) =>
      db.withReadTransaction((tx) => read(tx, pass, now(), billId, language)),
  };
}
