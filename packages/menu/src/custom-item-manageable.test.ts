import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  CORE_MIGRATIONS,
  extraListItems,
  menuItems,
  products,
  productTakeawayVatRates,
  sectionMembers,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { seedTaxpayer, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { setMainReportingCategory } from "./categories.js";
import { customItemProduct } from "./custom-item-products.js";
import { correctMenuDeclarations } from "./declaration-correction.js";
import { deleteProducts } from "./delete.js";
import { createExtraList } from "./extras.js";
import { saveMenuHome } from "./menu-home.js";
import {
  addProductToMenu,
  createMenu,
  createProduct,
  deactivateProduct,
  updateProduct,
} from "./operations.js";
import {
  followParentTakeawayVatRate,
  insertFirstTakeawayVatRate,
  readTakeawayVatRows,
  setTakeawayVatRateFrom,
} from "./takeaway-vat-rates.js";
import { setProductVariants } from "./variants.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const app = <T>(action: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, action);

async function fixture() {
  await seedTaxpayer(suite.db);
  await seedVenueSettings(suite.db, { fiscalTerritory: "ES-common" });
  return app(async (tx) => {
    const hidden = await customItemProduct(tx, 2100);
    const soup = await createProduct(tx, {
      name: "Soup",
      categoryId: null,
      pricingUnit: "each",
      unitPrice: "4.00",
    });
    const menu = await createMenu(tx, { name: "Lunch" });
    const home = await createMenu(tx, { name: "Dinner" });
    await addProductToMenu(tx, { menuId: home.id, productId: soup.id });
    return { hidden, soup: soup.id, menus: { menu: menu.id, home: home.id } };
  });
}

/** Everything a write could change about product `id`. */
const footprint = (id: string) =>
  app(async (tx) => ({
    row: await tx.select().from(products).where(eq(products.id, id)),
    variants: await tx.select().from(products).where(eq(products.parentId, id)),
    rates: await tx
      .select()
      .from(productTakeawayVatRates)
      .where(eq(productTakeawayVatRates.productId, id)),
    menuItems: await tx.select().from(menuItems).where(eq(menuItems.productId, id)),
    members: await tx.select().from(sectionMembers).where(eq(sectionMembers.productId, id)),
    extras: await tx.select().from(extraListItems).where(eq(extraListItems.productId, id)),
  }));

async function outcome(action: () => Promise<unknown>): Promise<unknown> {
  try {
    await action();
    return "done";
  } catch (error) {
    const { code, params } = error as { code?: unknown; params?: unknown };
    if (code === undefined) throw error;
    return { code, params };
  }
}

type Menus = { menu: string; home: string };
type Write = (tx: Transaction, productId: string, menus: Menus) => Promise<unknown>;
/** The ordinary product a row's write is shown to work on, when it is not the soup itself. */
type Control = (tx: Transaction, soup: string) => Promise<string>;

const small = {
  name: "Small",
  customerName: null,
  kitchenName: null,
  image: null,
  unitPrice: "3",
  available: true,
};

/** A variant of the soup holding its own copy of the soup's rate, so it has rows to give up. */
const soupVariant: Control = async (tx, soup) => {
  const [variant] = await setProductVariants(tx, soup, [small], "en");
  const { own } = await readTakeawayVatRows(tx, soup, null);
  await insertFirstTakeawayVatRate(tx, variant!.id, own[0]!.rate);
  return variant!.id;
};

const writes: [string, Write, boolean?, Control?][] = [
  ["renames it", (tx, id) => updateProduct(tx, id, { name: "Renamed" })],
  ["changes its price", (tx, id) => updateProduct(tx, id, { unitPrice: "9.00" })],
  [
    "sets its takeaway VAT rate from a day",
    (tx, id) => setTakeawayVatRateFrom(tx, id, "2026-11-29", "4.00"),
  ],
  [
    "makes it follow its parent's takeaway VAT rate",
    (tx, id) => followParentTakeawayVatRate(tx, id, "2026-11-29"),
    true,
    soupVariant,
  ],
  ["sets its main reporting category", (tx, id) => setMainReportingCategory(tx, id, null)],
  [
    "gives it variants",
    (tx, id) =>
      setProductVariants(
        tx,
        id,
        [
          {
            name: "Small",
            customerName: null,
            kitchenName: null,
            image: null,
            unitPrice: "3",
            available: true,
          },
        ],
        "en",
      ),
  ],
  [
    "places it on a menu",
    (tx, id, { menu }) => addProductToMenu(tx, { menuId: menu, productId: id }),
  ],
  [
    "places it in an extra list",
    (tx, id) => createExtraList(tx, { name: "Sides", items: [{ productId: id }] }, "en"),
  ],
  [
    "places it on a menu's home page",
    (tx, id, { home }) =>
      saveMenuHome(tx, home, {
        order: "home_first",
        shortcuts: [{ memberId: crypto.randomUUID(), ref: { kind: "product", productId: id } }],
      }),
  ],
  // On no menu, an ordinary product's correction has nothing to change.
  [
    "corrects its menu declarations",
    (tx, id) => correctMenuDeclarations(tx, id, "person-1"),
    false,
  ],
  ["deletes it", (tx, id) => deleteProducts(tx, [id])],
  ["deactivates it", (tx, id) => deactivateProduct(tx, id)],
];

describe("a write naming a hidden product by id", () => {
  it.each(writes)(
    "answers as an unknown id and writes nothing when it %s",
    async (_, write, writes, control) => {
      const f = await fixture();
      const before = await footprint(f.hidden);
      const hidden = await outcome(() => app((tx) => write(tx, f.hidden, f.menus)));
      const unknownId = crypto.randomUUID();
      const unknown = await outcome(() => app((tx) => write(tx, unknownId, f.menus)));
      expect(hidden).toEqual(JSON.parse(JSON.stringify(unknown).replaceAll(unknownId, f.hidden)));
      expect(await footprint(f.hidden)).toEqual(before);
      const target = control === undefined ? f.soup : await app((tx) => control(tx, f.soup));
      const ordinary = await footprint(target);
      expect(await outcome(() => app((tx) => write(tx, target, f.menus)))).toBe("done");
      if (writes !== false) expect(await footprint(target)).not.toEqual(ordinary);
    },
  );

  it("still lets Waitron find its own hidden product", async () => {
    const f = await fixture();
    expect(await app((tx) => customItemProduct(tx, 2100))).toBe(f.hidden);
  });
});
