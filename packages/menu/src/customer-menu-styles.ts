import { customerMenuStyles, mediaImages, menus, type Transaction } from "@waitron/db";
import {
  AppError,
  isStoredColor,
  type CustomerMenuAppearance,
  type CustomerMenuStyle,
  type CustomerMenuStyleAppearance,
  type CustomerMenuStyleCommand,
} from "@waitron/shared";
import { and, eq, ne, isNotNull, isNull, or } from "drizzle-orm";
import { foldName } from "./name-uniqueness.js";
import { assertMenuWritable } from "./delete.js";
import { refuseSetMenu } from "./set-menus.js";
import "./errors.js";

const isTypeface = (value: unknown) =>
  value === "system" || value === "serif" || value === "noto-sans";

const fields = {
  pageColor: isStoredColor,
  textColor: isStoredColor,
  headingColor: isStoredColor,
  headingFont: isTypeface,
  textFont: isTypeface,
  uppercaseNames: (value) => typeof value === "boolean",
  dishLines: (value) => typeof value === "boolean",
} satisfies Record<keyof CustomerMenuAppearance, (value: unknown) => boolean>;

export function checkedCustomerMenuAppearance(
  value: unknown,
  refuse: (field: string) => never,
): CustomerMenuAppearance {
  if (typeof value !== "object" || value === null || Array.isArray(value)) refuse("appearance");
  for (const [name, field] of Object.entries(value)) {
    if (!Object.hasOwn(fields, name) || !fields[name as keyof CustomerMenuAppearance](field))
      refuse(name);
  }
  return value as CustomerMenuAppearance;
}

const styleColumns = {
  id: customerMenuStyles.id,
  name: customerMenuStyles.name,
  isDefault: customerMenuStyles.isDefault,
  appearance: customerMenuStyles.appearance,
  logoImage: customerMenuStyles.logoImage,
};

function withLogo(
  appearance: CustomerMenuAppearance,
  logoImage: string | null,
): CustomerMenuStyleAppearance {
  return logoImage === null ? appearance : { ...appearance, logoImage };
}

export async function requireCustomerMenuStyle(tx: Transaction, styleId: string) {
  const [style] = await tx
    .select()
    .from(customerMenuStyles)
    .where(eq(customerMenuStyles.id, styleId));
  if (!style) throw new AppError("management.request_invalid", { field: "styleId" });
  return style;
}

async function assertStyleEditable(tx: Transaction, menuId: string): Promise<void> {
  await assertMenuWritable(tx, menuId);
  await refuseSetMenu(tx, menuId);
}

export async function readCustomerMenuStyles(
  tx: Transaction,
  menuId: string,
): Promise<CustomerMenuStyle[]> {
  await assertStyleEditable(tx, menuId);
  const styles = await tx
    .select(styleColumns)
    .from(customerMenuStyles)
    .orderBy(customerMenuStyles.nameKey);
  const defaultStyle = styles.find(({ isDefault }) => isDefault);
  if (!defaultStyle) throw new AppError("menu.reset_required", { menuId });
  const users = await activeStyleUsers(tx);
  const defaultMenus = users
    .filter(({ styleId }) => styleId === null)
    .map(({ id, name }) => ({ id, name }));
  const affected = new Map<string, CustomerMenuStyle["affectedMenus"]>();
  for (const { id, name, styleId } of users) {
    if (id === menuId) continue;
    const effective = styleId ?? defaultStyle.id;
    const inUse = affected.get(effective) ?? [];
    inUse.push({ id, name });
    affected.set(effective, inUse);
  }
  return styles.map(({ logoImage, ...style }) => ({
    ...style,
    appearance: withLogo(style.appearance, logoImage),
    affectedMenus: affected.get(style.id) ?? [],
    ...(style.isDefault ? { defaultMenus } : {}),
  }));
}

export async function writeCustomerMenuStyle(
  tx: Transaction,
  menuId: string,
  styleId: string,
  input: CustomerMenuStyleAppearance,
  copyName?: string,
): Promise<CustomerMenuStyle> {
  const { logoImage, ...appearance } = input;
  const style =
    copyName === undefined
      ? (await readCustomerMenuStyles(tx, menuId)).find(({ id }) => id === styleId)
      : undefined;
  if (copyName === undefined && !style)
    throw new AppError("management.request_invalid", { field: "styleId" });
  if (copyName !== undefined) await assertStyleEditable(tx, menuId);
  if (logoImage != null) {
    const [image] = await tx
      .select({ id: mediaImages.id })
      .from(mediaImages)
      .where(eq(mediaImages.filename, logoImage));
    if (!image) throw new AppError("management.request_invalid", { field: "logoImage" });
  }
  if (style) {
    await tx
      .update(customerMenuStyles)
      .set({ appearance, logoImage, updatedAt: new Date() })
      .where(eq(customerMenuStyles.id, styleId));
    return {
      ...style,
      appearance: withLogo(
        appearance,
        logoImage === undefined ? (style.appearance.logoImage ?? null) : logoImage,
      ),
    };
  }
  const source = await requireCustomerMenuStyle(tx, styleId);
  const name = copyName?.trim();
  if (!name) throw new AppError("management.request_invalid", { field: "name" });
  const nameKey = foldName(name);
  const [created] = await tx
    .insert(customerMenuStyles)
    .values({
      name,
      nameKey,
      appearance,
      logoImage: logoImage === undefined ? source.logoImage : logoImage,
    })
    .onConflictDoNothing({ target: customerMenuStyles.nameKey })
    .returning(styleColumns);
  if (!created) throw new AppError("customer_menu.style_name_taken", { field: "name" });
  await tx.update(menus).set({ customerMenuStyleId: created.id }).where(eq(menus.id, menuId));
  const { logoImage: copiedLogo, ...copy } = created;
  return { ...copy, appearance: withLogo(copy.appearance, copiedLogo), affectedMenus: [] };
}

function activeStyleUsers(tx: Transaction) {
  return (
    tx
      .select({ id: menus.id, name: menus.name, styleId: menus.customerMenuStyleId })
      .from(menus)
      // A set menu follows its outer menu, but an explicit reference still blocks deletion.
      .where(
        and(
          eq(menus.active, true),
          or(eq(menus.kind, "menu"), isNotNull(menus.customerMenuStyleId)),
        ),
      )
      .orderBy(menus.name)
  );
}

export async function manageCustomerMenuStyle(
  tx: Transaction,
  menuId: string,
  styleId: string,
  command: CustomerMenuStyleCommand,
): Promise<CustomerMenuStyle[]> {
  await assertStyleEditable(tx, menuId);
  const style = await requireCustomerMenuStyle(tx, styleId);
  const selected = eq(customerMenuStyles.id, styleId);
  const updatedAt = new Date();
  if (command.action === "rename") {
    const name = command.name.trim();
    if (!name) throw new AppError("management.request_invalid", { field: "name" });
    const nameKey = foldName(name);
    const [duplicate] = await tx
      .select({ id: customerMenuStyles.id })
      .from(customerMenuStyles)
      .where(and(eq(customerMenuStyles.nameKey, nameKey), ne(customerMenuStyles.id, styleId)));
    if (duplicate) throw new AppError("customer_menu.style_name_taken", { field: "name" });
    await tx.update(customerMenuStyles).set({ name, nameKey, updatedAt }).where(selected);
  } else if (command.action === "make-default") {
    if (!style.isDefault) {
      await tx
        .update(customerMenuStyles)
        .set({ isDefault: false, updatedAt })
        .where(eq(customerMenuStyles.isDefault, true));
      await tx.update(customerMenuStyles).set({ isDefault: true, updatedAt }).where(selected);
    }
  } else {
    const users = (await activeStyleUsers(tx))
      .filter((menu) => menu.styleId === styleId || (style.isDefault && menu.styleId === null))
      .map(({ name }) => name);
    if (style.isDefault) throw new AppError("customer_menu.style_is_default", { menus: users });
    if (users.length) throw new AppError("customer_menu.style_in_use", { menus: users });
    await tx
      .update(menus)
      .set({ customerMenuStyleId: null })
      .where(and(eq(menus.active, false), eq(menus.customerMenuStyleId, styleId)));
    await tx.delete(customerMenuStyles).where(selected);
  }
  return readCustomerMenuStyles(tx, menuId);
}

export async function customerMenuAppearanceFor(
  tx: Transaction,
  menuId: string,
): Promise<CustomerMenuStyleAppearance | undefined> {
  const [style] = await tx
    .select({ appearance: customerMenuStyles.appearance, logoImage: customerMenuStyles.logoImage })
    .from(menus)
    .innerJoin(
      customerMenuStyles,
      or(
        eq(menus.customerMenuStyleId, customerMenuStyles.id),
        and(isNull(menus.customerMenuStyleId), eq(customerMenuStyles.isDefault, true)),
      ),
    )
    .where(eq(menus.id, menuId));
  return style && withLogo(style.appearance, style.logoImage);
}
