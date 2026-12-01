import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { devices } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { staleBefore } from "@waitron/identity";
import { addProducts, createProduct, requireMenuRoot } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { listZoneOffers } from "@waitron/venue-service";
import {
  inTx,
  provisionBillVenue,
  seatedWith,
  send,
  type BillVenue,
} from "./testing/bill-venue.js";
import { holdDiscount } from "./testing/bill-discounts.js";
import { observedDraftCommandBody } from "./testing/draft-command-fixture.js";
import { setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";
import { tableSnapshot } from "./testing/table-snapshot.js";

let venue: BillVenue;
useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
  },
});

type SavedLine = Record<string, unknown> & { id: string };
interface Saved {
  partyId: string;
  tabId: string;
  draft: { id: string; revision: number; lines: SavedLine[] };
}

async function request(method: string, path: string, body: unknown) {
  return send(
    venue.app,
    venue.cookie,
    method,
    path,
    await observedDraftCommandBody(venue.db, method, path, body),
  );
}

const previewPath = ({ partyId, tabId }: { partyId: string; tabId: string }) =>
  `/api/parties/${partyId}/bills/${tabId}/draft-preview`;

const quoteLines = (saved: { partyId: string; tabId: string }, lines: unknown) =>
  request("POST", previewPath(saved), { lines });

async function draft(lines: unknown[]): Promise<Saved> {
  const { partyId, tabId } = await seatedWith(venue);
  const saved = await request("PUT", `/api/parties/${partyId}/drafts`, {
    billId: tabId,
    draftId: null,
    revision: 0,
    lines,
  });
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  return { partyId, tabId, draft: saved.json.draft as Saved["draft"] };
}

async function save(saved: Saved, lines: unknown[]) {
  const answer = await request("PUT", `/api/parties/${saved.partyId}/drafts`, {
    billId: saved.tabId,
    draftId: saved.draft.id,
    revision: saved.draft.revision,
    lines,
  });
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
}

/** What a quote of given lines and a quote of the same lines saved compute the same way. */
function comparable(json: Record<string, unknown>) {
  const menus = json.menus as { key: string }[];
  const position = new Map(menus.map(({ key }, index) => [key, index]));
  return {
    total: json.total,
    exact: json.exact,
    discounts: json.discounts,
    menus: menus.map((menu) =>
      Object.fromEntries(Object.entries(menu).filter(([name]) => name !== "key")),
    ),
    lines: (json.lines as { setMenu: { key: string; place: number } | null }[]).map((line) => ({
      ...line,
      setMenu:
        line.setMenu === null ? null : { ...line.setMenu, key: position.get(line.setMenu.key) },
    })),
  };
}

async function expectSameAsSave(saved: Saved, given: unknown[]) {
  const quoted = await quoteLines(saved, given);
  expect(quoted.status, JSON.stringify(quoted.json)).toBe(200);
  await save(saved, given);
  const stored = await request("GET", previewPath(saved), undefined);
  expect(stored.status, JSON.stringify(stored.json)).toBe(200);
  expect(comparable(quoted.json)).toEqual(comparable(stored.json));
  return quoted.json;
}

it("quotes given lines under a held whole-bill discount as the same lines saved", async () => {
  const saved = await draft([
    { menuItemId: venue.offerFor("Small beer"), quantity: "2" },
    { menuItemId: venue.offerFor("Croquettes"), quantity: "1" },
    { menuItemId: venue.offerFor("Octopus"), quantity: "1" },
  ]);
  await inTx(venue, async (tx) => {
    const [reason] = await listAdjustmentReasons(tx);
    await holdDiscount(
      tx,
      { reasonId: { complaint: reason!.id }, staffId: venue.operatorId },
      { workingOrderId: saved.tabId },
    );
  });
  const [beer, croquettes] = saved.draft.lines;
  const quoted = await expectSameAsSave(saved, [{ ...beer, quantity: "3" }, croquettes]);
  expect(quoted).toMatchObject({ total: "17.10", discounts: [{ deduction: "1.90" }] });
});

let hakeMenu: Promise<{
  copy: { menuId: string; versionId: string; menuItemId: string };
  menuItemId: string;
}>;
/** A Hake set menu on the full menu, made once for the file. */
function hake() {
  hakeMenu ??= inTx(venue, async (tx) => {
    const offer = await listZoneOffers(tx, venue.zoneId);
    const fullMenuId = offer.menus.find(({ isDefault }) => isDefault)!.id;
    const { id } = await createProduct(tx, {
      name: "Hake",
      categoryId: null,
      pricingUnit: "each",
      unitPrice: "20.00",
    });
    await addProducts(tx, await requireMenuRoot(tx, fullMenuId), [id]);
    const copy = await setMenuOnFullMenu(tx, fullMenuId, id, "Hake menu");
    const { offers } = await listZoneOffers(tx, venue.zoneId);
    return {
      copy,
      menuItemId: offers.find((o) => o.productId === id && o.menuId === fullMenuId)!.id,
    };
  });
  return hakeMenu;
}

it("quotes given lines holding a set menu as the same lines saved", async () => {
  const { copy, menuItemId } = await hake();
  const portion = { menuItemId, menuVersionId: copy.versionId, quantity: "1" };
  const saved = await draft([
    portion,
    { ...portion, slot: 1 },
    { menuItemId: venue.offerFor("Small beer"), quantity: "1" },
  ]);
  const [first, , beer] = saved.draft.lines;
  const quoted = await expectSameAsSave(saved, [first, beer]);
  expect(quoted).toMatchObject({ menus: [{ setMenuId: copy.menuId }] });
});

it("writes nothing to quote given lines, where saving them writes the draft", async () => {
  const saved = await draft([
    { menuItemId: venue.offerFor("Small beer"), quantity: "1" },
    { menuItemId: venue.offerFor("Croquettes"), quantity: "1" },
  ]);
  // Seen two throttle intervals ago, the device is due a last-seen time on any request that is not
  // passive, so the snapshot below would catch the quote recording one.
  const longAgo = staleBefore(staleBefore(new Date().toISOString()));
  await inTx(venue, (tx) =>
    tx.update(devices).set({ lastSeenAt: longAgo }).where(eq(devices.id, venue.deviceId)),
  );
  const before = await tableSnapshot(venue.db);
  const quoted = await quoteLines(saved, [saved.draft.lines[0]]);
  expect(quoted).toMatchObject({ status: 200, json: { total: "3.00" } });
  expect(await tableSnapshot(venue.db)).toEqual(before);

  await save(saved, [saved.draft.lines[0]]);
  const after = await tableSnapshot(venue.db);
  const changed = Object.keys(after).filter(
    (name) => JSON.stringify(after[name]) !== JSON.stringify(before[name]),
  );
  expect(changed).toEqual(expect.arrayContaining(["order_drafts", "order_draft_lines"]));
});

it.each([
  ["a line with no id", (lines: SavedLine[]) => [{ ...lines[0], id: undefined }], "lines.0.id"],
  [
    "an id the draft does not hold",
    (lines: SavedLine[]) => [{ ...lines[0], id: randomUUID() }],
    "lines.0.id",
  ],
  ["an id named twice", (lines: SavedLine[]) => [lines[0], lines[0]], "lines.1.id"],
  [
    "a changed menu item",
    (lines: SavedLine[]) => [{ ...lines[0], menuItemId: venue.offerFor("Octopus") }],
    "lines.0.menuItemId",
  ],
] as const)("refuses %s", async (_name, given, field) => {
  const saved = await draft([{ menuItemId: venue.offerFor("Small beer"), quantity: "1" }]);
  expect(await quoteLines(saved, given(saved.draft.lines))).toMatchObject({
    status: 400,
    json: { code: "management.request_invalid", params: { field } },
  });
});

it("refuses to quote lines for a bill of a different party", async () => {
  const first = await draft([{ menuItemId: venue.offerFor("Small beer"), quantity: "1" }]);
  const other = await draft([{ menuItemId: venue.offerFor("Small beer"), quantity: "1" }]);
  const answer = await quoteLines(
    { partyId: first.partyId, tabId: other.tabId },
    other.draft.lines,
  );
  expect(answer).toMatchObject({ status: 409, json: { code: "bill.other_party" } });
});

it("refuses a quote that names no lines, and quotes an empty list as nothing", async () => {
  const saved = await draft([{ menuItemId: venue.offerFor("Small beer"), quantity: "1" }]);
  expect(await request("POST", previewPath(saved), {})).toMatchObject({
    status: 400,
    json: { code: "management.request_invalid", params: { field: "lines" } },
  });
  expect(await quoteLines(saved, [])).toMatchObject({ status: 200, json: { total: "0.00" } });
});

it("answers 400 for a course the body names that does not exist", async () => {
  const saved = await draft([{ menuItemId: venue.offerFor("Small beer"), quantity: "1" }]);
  const course = randomUUID();
  expect(await quoteLines(saved, [{ ...saved.draft.lines[0], courseId: course }])).toMatchObject({
    status: 400,
    json: { code: "course.not_found" },
  });
});

it("refuses to quote a set menu's line at more than one portion, as the save does", async () => {
  const { copy } = await hake();
  const saved = await draft([
    {
      menuItemId: copy.menuItemId,
      menuVersionId: copy.versionId,
      setMenuId: copy.menuId,
      quantity: "1",
    },
  ]);
  const given = [{ ...saved.draft.lines[0], quantity: "2" }];
  const refusal = {
    status: 400,
    json: { code: "management.request_invalid", params: { field: "quantity" } },
  };
  expect(await quoteLines(saved, given)).toMatchObject(refusal);
  expect(
    await request("PUT", `/api/parties/${saved.partyId}/drafts`, {
      billId: saved.tabId,
      draftId: saved.draft.id,
      revision: saved.draft.revision,
      lines: given,
    }),
  ).toMatchObject(refusal);
});
