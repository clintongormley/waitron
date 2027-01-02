import { beforeEach, describe, expect, it } from "vitest";
import { withTransaction, type Transaction } from "@waitron/db";
import { seedTaxpayer, seedVenueSettings } from "@waitron/db/testing/seed.js";
import {
  plantStoredProduct,
  racePair,
  seedLegacySellingUnits,
  useMenuDb,
} from "../test/fixtures.js";
import { createCategory } from "./categories.js";
import { customItemProduct } from "./custom-item-products.js";
import { createProduct, updateProduct } from "./operations.js";
import { readProductEditor, saveProductEditor, type ProductEditorInput } from "./product-editor.js";
import { listProductVariants, setProductVariants, type VariantWrite } from "./variants.js";

const suite = useMenuDb();
const app = <T>(action: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, action);
const taken = (field: string, name: string) => ({
  code: "product.name_taken",
  params: { field, name },
});

let food: string, drinks: string, cola: string;
beforeEach(async () => {
  await seedTaxpayer(suite.db);
  await seedVenueSettings(suite.db);
  await seedLegacySellingUnits(suite.db);
  await app(async (tx) => {
    food = (await createCategory(tx, { name: "Food" })).id;
    drinks = (await createCategory(tx, { name: "Drinks" })).id;
  });
  cola = await make("Cola", { categoryId: drinks });
});

async function make(name: string, { categoryId = food, active = true } = {}): Promise<string> {
  const created = await app((tx) =>
    createProduct(tx, {
      categoryId,
      name,
      pricingUnit: "each",
      unitPrice: "2",
      active,
    }),
  );
  return created.id;
}

const variant = (name: string, extra: Partial<VariantWrite> = {}): VariantWrite => ({
  name,
  customerName: null,
  kitchenName: null,
  image: null,
  unitPrice: null,
  available: true,
  ...extra,
});
const variants = (productId: string, inputs: VariantWrite[]) =>
  app((tx) => setProductVariants(tx, productId, inputs, "en"));

describe("the hidden products behind a custom item", () => {
  it("leave their name free for a manager's product", async () => {
    await app((tx) => customItemProduct(tx, 2100));
    await app((tx) => customItemProduct(tx, null));
    const made = await make("Custom item");
    expect((await app((tx) => readProductEditor(tx, made))).name).toBe("Custom item");
    await expect(
      app((tx) => updateProduct(tx, cola, { name: "custom item" })),
    ).rejects.toMatchObject(taken("name", "custom item"));
  });

  it("are made where a manager's product already has their name", async () => {
    await make("Custom item");
    const rated = await app((tx) => customItemProduct(tx, 2100));
    const unchosen = await app((tx) => customItemProduct(tx, null));
    expect(unchosen).not.toBe(rated);
  });
});

describe("relative variant names", () => {
  it("saves Single and Double under both Seagrams Gin and London Gin", async () => {
    const seagrams = await make("Seagrams Gin");
    const london = await make("London Gin");
    await variants(seagrams, [variant("Single"), variant("Double")]);
    await variants(london, [variant("Single"), variant("Double")]);
    expect((await app((tx) => listProductVariants(tx, seagrams))).map((v) => v.name)).toEqual([
      "Single",
      "Double",
    ]);
    expect((await app((tx) => listProductVariants(tx, london))).map((v) => v.name)).toEqual([
      "Single",
      "Double",
    ]);
  });
  it("still refuses two Single variants under Seagrams Gin", async () => {
    const seagrams = await make("Seagrams Gin");
    await expect(
      variants(seagrams, [variant("Single"), variant(" single ")]),
    ).rejects.toMatchObject(taken("variants.1.name", "single"));
  });
  it("allows an active product named Single beside a variant named Single", async () => {
    const seagrams = await make("Seagrams Gin");
    await variants(seagrams, [variant("Single")]);
    const single = await make("Single");
    expect((await app((tx) => readProductEditor(tx, single))).name).toBe("Single");
  });
  it("refuses a single-row variant rename onto a sibling's name", async () => {
    const seagrams = await make("Seagrams Gin");
    const [, double] = await variants(seagrams, [variant("Single"), variant("Double")]);
    await expect(
      app((tx) => updateProduct(tx, double!.id, { name: "SINGLE" })),
    ).rejects.toMatchObject(taken("name", "SINGLE"));
  });
});

describe("create", () => {
  it.each(["Cola", "cola", "  COLA\t"])(
    "refuses an Active product named %j in another menu and category",
    async (name) => {
      await expect(make(name)).rejects.toMatchObject(taken("name", name.trim()));
    },
  );
  it("allows an Inactive duplicate", async () => {
    await make("Cola", { active: false });
  });
  it("allows an Active product whose name only an Inactive one holds", async () => {
    await make("Tonic", { active: false });
    await make("Tonic");
  });
});

describe("update", () => {
  it("refuses a rename onto another Active product's name", async () => {
    const water = await make("Water");
    await expect(app((tx) => updateProduct(tx, water, { name: "COLA" }))).rejects.toMatchObject(
      taken("name", "COLA"),
    );
  });
  it("allows a rename to another casing of its own name", async () => {
    await app((tx) => updateProduct(tx, cola, { name: "COLA" }));
  });
  it("allows saving a product unchanged", async () => {
    await app((tx) => updateProduct(tx, cola, { name: "Cola", active: true, unitPrice: "3" }));
  });
  it("does not refuse a save that keeps a name two Active products already shared", async () => {
    const twin = await plantStoredProduct(suite.db, "cola");
    await app((tx) => updateProduct(tx, twin, { name: "cola", unitPrice: "3" }));
  });
  it("does not refuse a new variant of a product whose name two Active products already shared", async () => {
    await plantStoredProduct(suite.db, "cola");
    await variants(cola, [variant("Small")]);
  });
  it("refuses reactivating a product whose name became taken while it was Inactive", async () => {
    await app((tx) => updateProduct(tx, cola, { active: false }));
    await make("Cola");
    await expect(app((tx) => updateProduct(tx, cola, { active: true }))).rejects.toMatchObject({
      code: "product.deleted",
      params: { productId: cola },
    });
    expect((await app((tx) => readProductEditor(tx, cola))).active).toBe(false);
  });
  it("refuses new duplicate-named variants and restoration of an archived product", async () => {
    const lemonade = await make("Lemonade", { active: false });
    await expect(variants(lemonade, [variant("Small"), variant(" small ")])).rejects.toMatchObject({
      code: "product.deleted",
      params: { productId: lemonade },
    });
    expect(await app((tx) => listProductVariants(tx, lemonade))).toEqual([]);
    await expect(app((tx) => updateProduct(tx, lemonade, { active: true }))).rejects.toMatchObject({
      code: "product.deleted",
      params: { productId: lemonade },
    });
  });
  it("refuses reactivating a variant whose sibling took its name while it was inactive", async () => {
    const lemonade = await make("Lemonade");
    const [small] = await variants(lemonade, [
      variant("Small", { active: false }),
      variant("small"),
    ]);
    await expect(app((tx) => updateProduct(tx, small!.id, { active: true }))).rejects.toMatchObject(
      { code: "product.deleted", params: { productId: small!.id } },
    );
  });
  it("allows a variant renamed onto its own parent's name", async () => {
    const lemonade = await make("Lemonade");
    const [small] = await variants(lemonade, [variant("Small")]);
    await app((tx) => updateProduct(tx, small!.id, { name: "lemonade" }));
    expect((await app((tx) => readProductEditor(tx, small!.id))).name).toBe("lemonade");
  });
});

describe("rows the rule leaves to the write", () => {
  it("refuses renaming a variant of an archived product even onto a taken name", async () => {
    const lemonade = await make("Lemonade");
    const [small] = await variants(lemonade, [variant("Small")]);
    await app((tx) => updateProduct(tx, lemonade, { active: false }));
    await expect(app((tx) => updateProduct(tx, small!.id, { name: "Cola" }))).rejects.toMatchObject(
      { code: "product.deleted", params: { productId: small!.id } },
    );
    expect((await app((tx) => readProductEditor(tx, small!.id))).name).toBe("Small");
  });
  it("leaves an id that names no row to the write", async () => {
    await app((tx) => updateProduct(tx, crypto.randomUUID(), { name: "Cola" }));
  });
  it("keeps a variant sent by id without its Active switch as it was", async () => {
    const lemonade = await make("Lemonade");
    const [inactive] = await variants(lemonade, [variant("Cola", { active: false })]);
    await variants(lemonade, [variant("Cola", { id: inactive!.id })]);
    expect((await app((tx) => listProductVariants(tx, lemonade)))[0]!.active).toBe(false);
  });
});

describe("variant save", () => {
  it("allows a new variant named like another product", async () => {
    const lemonade = await make("Lemonade");
    await variants(lemonade, [variant("cola")]);
    expect((await app((tx) => listProductVariants(tx, lemonade))).map((v) => v.name)).toEqual([
      "cola",
    ]);
  });
  it("allows a variant named like its own parent", async () => {
    const lemonade = await make("Lemonade");
    await variants(lemonade, [variant("Small"), variant(" LEMONADE ")]);
    expect((await app((tx) => listProductVariants(tx, lemonade))).map((v) => v.name)).toEqual([
      "Small",
      " LEMONADE ",
    ]);
  });
  it("refuses two variants in one save sharing a name, naming the later", async () => {
    const lemonade = await make("Lemonade");
    await expect(variants(lemonade, [variant("Small"), variant("small")])).rejects.toMatchObject(
      taken("variants.1.name", "small"),
    );
  });
  it("allows a renamed variant onto another product's name", async () => {
    const lemonade = await make("Lemonade");
    const [small] = await variants(lemonade, [variant("Small")]);
    await variants(lemonade, [variant("Cola", { id: small!.id })]);
    expect((await app((tx) => listProductVariants(tx, lemonade))).map((v) => v.name)).toEqual([
      "Cola",
    ]);
  });
  it("allows an Inactive variant to keep a duplicate", async () => {
    const lemonade = await make("Lemonade");
    await variants(lemonade, [variant("Cola", { active: false })]);
  });
  it("refuses new variants of an archived product without reserving their names", async () => {
    const lemonade = await make("Lemonade", { active: false });
    await expect(variants(lemonade, [variant("Cola"), variant("Half")])).rejects.toMatchObject({
      code: "product.deleted",
      params: { productId: lemonade },
    });
    expect(await app((tx) => listProductVariants(tx, lemonade))).toEqual([]);
    const half = await make("Half");
    expect((await app((tx) => readProductEditor(tx, half))).active).toBe(true);
  });
  it("allows two variants to swap names", async () => {
    const lemonade = await make("Lemonade");
    const [small, large] = await variants(lemonade, [variant("Small"), variant("Large")]);
    await variants(lemonade, [
      variant("Large", { id: small!.id }),
      variant("Small", { id: large!.id }),
    ]);
    const names = (await app((tx) => listProductVariants(tx, lemonade))).map((v) => v.name);
    expect(names).toEqual(["Large", "Small"]);
  });
  it("allows a new variant to take the name of one the save removes", async () => {
    const lemonade = await make("Lemonade");
    const [old] = await variants(lemonade, [variant("Small")]);
    await variants(lemonade, [variant("Small"), { ...old!, active: false }]);
    const listed = await app((tx) => listProductVariants(tx, lemonade));
    expect(listed.map((v) => [v.name, v.active])).toEqual([
      ["Small", true],
      ["Small", false],
    ]);
  });
});

describe("product editor save", () => {
  const editorVariant = (name: string, id?: string) => ({
    ...(id === undefined ? {} : { id }),
    name,
    customerName: null,
    kitchenName: null,
    image: null,
    unitPrice: null,
    available: true,
    active: true,
  });
  const body = (name: string, named: ReturnType<typeof editorVariant>[] = []) =>
    ({
      name,
      customerName: null,
      ordering: "public",
      description: null,
      kitchenName: null,
      unitId: null,
      unitPrice: "4.00",
      active: true,
      available: true,
      takeawayVatRate: "21.00",
      image: null,
      variants: named,
      categoryId: null,
      modifiers: [],
      allergens: null,
      dietaryDeclarations: [],
      color: null,
    }) satisfies ProductEditorInput;
  const save = (productId: string | null, input: ProductEditorInput) =>
    app((tx) => saveProductEditor(tx, productId, input, "en"));

  it("refuses a new product named like another, beside its Name", async () => {
    await expect(save(null, body("cola"))).rejects.toMatchObject(taken("name", "cola"));
  });
  it("saves an editor variant named like another product", async () => {
    const saved = await save(
      null,
      body("Lemonade", [editorVariant("Small"), editorVariant("Cola")]),
    );
    expect(
      (await app((tx) => readProductEditor(tx, saved.id))).variants.map((v) => v.name),
    ).toEqual(["Small", "Cola"]);
  });
  it("saves an editor variant named like its own product", async () => {
    const saved = await save(null, body("Lemonade", [editorVariant("lemonade")]));
    expect(
      (await app((tx) => readProductEditor(tx, saved.id))).variants.map((v) => v.name),
    ).toEqual(["lemonade"]);
  });
  it("refuses two variants sharing a name, naming the later", async () => {
    await expect(
      save(null, body("Lemonade", [editorVariant("Small"), editorVariant("SMALL")])),
    ).rejects.toMatchObject(taken("variants.1.name", "SMALL"));
  });
  it("refuses a rename onto another product's name and writes nothing", async () => {
    const saved = await save(null, body("Lemonade", [editorVariant("Small")]));
    await expect(
      save(saved.id, body("Cola", [editorVariant("Small", saved.variants[0]!.id)])),
    ).rejects.toMatchObject(taken("name", "Cola"));
    expect((await app((tx) => readProductEditor(tx, saved.id))).name).toBe("Lemonade");
  });
  it("saves a product unchanged", async () => {
    const saved = await save(null, body("Lemonade", [editorVariant("Small")]));
    await save(saved.id, body("Lemonade", [editorVariant("Small", saved.variants[0]!.id)]));
  });
  it("lets two variants swap names", async () => {
    const saved = await save(null, body("Lemonade", [editorVariant("S"), editorVariant("L")]));
    const [s, l] = saved.variants;
    const after = await save(
      saved.id,
      body("Lemonade", [editorVariant("L", s!.id), editorVariant("S", l!.id)]),
    );
    expect(after.variants.map((v) => [v.id, v.name])).toEqual([
      [s!.id, "L"],
      [l!.id, "S"],
    ]);
  });
  it("lets the product take the name its own variant gives up", async () => {
    const saved = await save(null, body("Lemonade", [editorVariant("Pink lemonade")]));
    const after = await save(
      saved.id,
      body("Pink lemonade", [editorVariant("Pink", saved.variants[0]!.id)]),
    );
    expect([after.name, after.variants[0]!.name]).toEqual(["Pink lemonade", "Pink"]);
  });
  it("lets the product and its variant swap names", async () => {
    const saved = await save(null, body("Lemonade", [editorVariant("Pink lemonade")]));
    const after = await save(
      saved.id,
      body("Pink lemonade", [editorVariant("Lemonade", saved.variants[0]!.id)]),
    );
    expect([after.name, after.variants[0]!.name]).toEqual(["Pink lemonade", "Lemonade"]);
  });
  it("lets a new variant take the name of one the save removes", async () => {
    const saved = await save(null, body("Lemonade", [editorVariant("Small")]));
    const after = await save(
      saved.id,
      body("Lemonade", [
        editorVariant("Small"),
        { ...editorVariant("Small", saved.variants[0]!.id), active: false },
      ]),
    );
    expect(after.variants.map((v) => [v.name, v.active])).toEqual([["Small", true]]);
    const stored = await app((tx) => listProductVariants(tx, saved.id));
    expect(stored.map((v) => [v.name, v.active])).toEqual([
      ["Small", true],
      ["Small", false],
    ]);
  });
  it("saves a variant's own editor onto another product's name", async () => {
    const saved = await save(null, body("Lemonade", [editorVariant("Small")]));
    const small = saved.variants[0]!.id;
    const own = await app((tx) => readProductEditor(tx, small));
    await app((tx) =>
      saveProductEditor(
        tx,
        small,
        {
          name: "cola",
          customerName: own.customerName,
          ordering: own.ordering,
          description: own.description,
          kitchenName: own.kitchenName,
          unitId: null,
          unitPrice: null,
          active: true,
          available: true,
          takeawayVatRate: null,
          image: null,
          variants: [],
          categoryId: null,
          modifiers: [],
          allergens: null,
          dietaryDeclarations: null,
        },
        "en",
      ),
    );
    expect((await app((tx) => readProductEditor(tx, small))).name).toBe("cola");
  });
});

describe("two writes started together", () => {
  it("refuses the second of two sibling renames to Single", async () => {
    const seagrams = await make("Seagrams Gin");
    const [firstVariant, secondVariant] = await variants(seagrams, [
      variant("One"),
      variant("Two"),
    ]);
    const [first, second] = await racePair(
      suite.db,
      (tx) => updateProduct(tx, firstVariant!.id, { name: "Single" }),
      (tx) => updateProduct(tx, secondVariant!.id, { name: "single" }),
    );
    expect(first.status).toBe("fulfilled");
    expect(second).toMatchObject({ status: "rejected", reason: taken("name", "single") });
    expect((await app((tx) => listProductVariants(tx, seagrams))).map((v) => v.name)).toEqual([
      "Single",
      "Two",
    ]);
  });
  it("saves concurrent Single renames under distinct parents", async () => {
    const seagrams = await make("Seagrams Gin");
    const london = await make("London Gin");
    const [s] = await variants(seagrams, [variant("One")]);
    const [l] = await variants(london, [variant("One")]);
    const [first, second] = await racePair(
      suite.db,
      (tx) => updateProduct(tx, s!.id, { name: "Single" }),
      (tx) => updateProduct(tx, l!.id, { name: "Single" }),
    );
    expect([first.status, second.status]).toEqual(["fulfilled", "fulfilled"]);
    expect((await app((tx) => readProductEditor(tx, s!.id))).name).toBe("Single");
    expect((await app((tx) => readProductEditor(tx, l!.id))).name).toBe("Single");
  });

  it("lets one of two creates of one staff name through, and refuses the other", async () => {
    const create = (name: string) => (tx: Transaction) =>
      createProduct(tx, {
        categoryId: null,
        name,
        pricingUnit: "each",
        unitPrice: "2",
      });
    const [first, second] = await racePair(suite.db, create("Tonic"), create("tonic"));
    expect(first.status).toBe("fulfilled");
    expect(second).toMatchObject({ status: "rejected", reason: taken("name", "tonic") });
  });
});
