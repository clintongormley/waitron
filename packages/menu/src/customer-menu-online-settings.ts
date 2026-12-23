import { menus, refusalOn, UNIQUE_VIOLATION, type Transaction } from "@waitron/db";
import {
  AppError,
  SET_MENU_PRINT_LAYOUTS,
  isCustomerMenuAddress,
  type CustomerMenuOnlineSettings,
  type CustomerMenuPrintPreferences,
  type CustomerMenuSettings,
} from "@waitron/shared";
import { and, eq } from "drizzle-orm";
import { requireCustomerMenuStyle } from "./customer-menu-styles.js";
import { assertMenuWritable } from "./delete.js";
import { liveVersions } from "./menu-publication.js";
import "./errors.js";

const selection = {
  enabled: menus.onlineEnabled,
  address: menus.onlineAddress,
  photos: menus.onlinePhotos,
  styleId: menus.customerMenuStyleId,
  print: menus.customerPrintPreferences,
};

async function readCustomerMenu(tx: Transaction, menuId: string) {
  const [settings] = await tx.select(selection).from(menus).where(eq(menus.id, menuId));
  return settings!;
}

async function updateCustomerMenu(
  tx: Transaction,
  menuId: string,
  settings: CustomerMenuOnlineSettings,
  print?: CustomerMenuPrintPreferences,
) {
  const kind = await assertMenuWritable(tx, menuId);
  const { enabled, address, photos, styleId } = settings;
  if (kind === "set_menu") {
    if (!print || enabled || address !== null)
      throw new AppError("set_menu.wrong_place", { menuId });
    if (!SET_MENU_PRINT_LAYOUTS.some((layout) => layout === print.layout))
      throw new AppError("management.request_invalid", { field: "print" });
  } else {
    if (address === null ? enabled : !isCustomerMenuAddress(address))
      throw new AppError("customer_menu.address_invalid", { field: "address" });
    if (enabled && !(await liveVersions(tx, [menuId], "format")).has(menuId))
      throw new AppError("customer_menu.not_published", { menuId });
  }
  if (styleId !== null) await requireCustomerMenuStyle(tx, styleId);
  try {
    const [saved] = await tx
      .update(menus)
      .set({
        ...(kind === "menu" && {
          onlineEnabled: enabled,
          onlineAddress: address,
          onlinePhotos: photos,
        }),
        customerMenuStyleId: styleId,
        customerPrintPreferences: print,
      })
      .where(eq(menus.id, menuId))
      .returning(selection);
    return saved!;
  } catch (error) {
    if (refusalOn(error, UNIQUE_VIOLATION, { table: "menus", columns: ["online_address"] }))
      throw new AppError("customer_menu.address_taken", { field: "address" });
    throw error;
  }
}

export async function hasOnlineMenu(tx: Transaction): Promise<boolean> {
  const online = and(eq(menus.active, true), eq(menus.onlineEnabled, true));
  return (await tx.select({ id: menus.id }).from(menus).where(online).limit(1)).length > 0;
}

export async function readCustomerMenuOnlineSettings(
  tx: Transaction,
  menuId: string,
): Promise<CustomerMenuOnlineSettings> {
  if ((await assertMenuWritable(tx, menuId)) === "set_menu")
    throw new AppError("set_menu.wrong_place", { menuId });
  const { enabled, address, photos, styleId } = await readCustomerMenu(tx, menuId);
  return { enabled, address, photos, styleId };
}

export async function saveCustomerMenuOnlineSettings(
  tx: Transaction,
  menuId: string,
  value: CustomerMenuOnlineSettings,
): Promise<CustomerMenuOnlineSettings> {
  const { enabled, address, photos, styleId } = await updateCustomerMenu(tx, menuId, value);
  return { enabled, address, photos, styleId };
}

export async function readCustomerMenuSettings(
  tx: Transaction,
  menuId: string,
): Promise<CustomerMenuSettings> {
  await assertMenuWritable(tx, menuId);
  const { styleId, print, ...online } = await readCustomerMenu(tx, menuId);
  return { styleId, online, print };
}

export async function saveCustomerMenuSettings(
  tx: Transaction,
  menuId: string,
  value: CustomerMenuSettings,
): Promise<CustomerMenuSettings> {
  const { styleId, print, ...online } = await updateCustomerMenu(
    tx,
    menuId,
    { ...value.online, styleId: value.styleId },
    value.print,
  );
  return { styleId, online, print };
}
