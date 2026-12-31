import { vi, type Mock } from "vitest";
import type { DashboardApi, Product, ProductEditorValue } from "../api/client.js";
import { menuReadFixture } from "../widgets/test-helpers.js";

export const menuProductUnit = {
  id: "each",
  staffName: "Each",
  staffAbbreviation: "ea",
  name: { es: "Unidad" },
  abbreviation: { es: "ud" },
  precision: 0,
};

export const menuProduct: Product = {
  id: "p-burger",
  name: "Burger",
  customerName: { en: "House burger" },
  kitchenName: "GRILL BURGER",
  description: null,
  unitId: "each",
  unit: menuProductUnit,
  pricingUnit: "each",
  unitPrice: "8.50",
  active: true,
  available: true,
  ordering: "public",
  takeawayVatRate: "10.00",
  modifiers: [],
  allergens: null,
  diet: { vegan: "unknown", vegetarian: "unknown", contains: [] },
  dietaryDeclarations: [],
  dietOverride: null,
  categoryId: null,
  courseId: null,
  image: null,
  color: null,
  variants: [],
};

export const menuProductEditorValue: ProductEditorValue & { declarationMenus: [] } = {
  declarationMenus: [],
  ...menuProduct,
  parentId: null,
  inherited: null,
  takeawayVatRateWas: menuProduct.takeawayVatRate,
  takeawayVatChanges: [],
  allergens: {},
  variants: [],
};

export const menuProductVariant: Product["variants"][number] = {
  id: "half",
  name: "Half portion",
  customerName: { en: "Half burger" },
  kitchenName: "HALF BURGER",
  image: null,
  unitPrice: null,
  available: true,
  active: true,
  allergensInherited: true,
  ownTakeawayVatRate: false,
  effective: menuProduct,
  courseId: null,
};

type MenuProductApi = Partial<DashboardApi> & {
  getProductEditor: Mock<DashboardApi["getProductEditor"]>;
};

export function menuProductApi(product: Product = menuProduct): MenuProductApi {
  const structure: Awaited<ReturnType<DashboardApi["getMenuStructure"]>> = {
    rootSectionId: "root",
    root: { id: "root", internalName: "Lunch", names: {}, image: null, color: null, members: [] },
    nodes: [{ memberId: "m-burger", ref: { kind: "product", productId: product.id } }],
    placeableSetMenus: [],
    includable: [],
    includedBy: [],
  };
  return {
    listMenus: async () => [
      { id: "menu-one", name: "Lunch", active: true, kind: "menu", setPrice: null },
    ],
    listLibraryProducts: async () => [product],
    listCategories: async () => [],
    listUnits: async () => [menuProductUnit],
    listCourses: async () => [],
    listExtraLists: async () => [],
    listOptionLists: async () => [],
    getContentLanguages: async () => ({ defaultLanguage: "en", languages: ["en", "es"] }),
    getMenuSettings: async () => ({
      defaultColor: null,
      defaultTakeawayVatRate: "10.00",
      dineInVatRate: "10.00",
      takeawayVat: true,
      vatRates: ["10.00", "21.00"],
      takeawayVatToday: "2026-01-01",
    }),
    getMenuStatus: async () => ({ state: "unpublished", clashes: 0 }),
    getMenuStatuses: async () => ({}),
    getMenuStructure: async () => structure,
    getMenuRead(id, parts) {
      return menuReadFixture(this as DashboardApi, id, parts);
    },
    getProductEditor: vi.fn<DashboardApi["getProductEditor"]>().mockResolvedValue({
      ...menuProductEditorValue,
      image: product.image,
      variants: product.variants,
    }),
  } satisfies Partial<DashboardApi>;
}
