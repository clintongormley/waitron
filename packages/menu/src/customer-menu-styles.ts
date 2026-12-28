import { customerMenuStyles, mediaFonts, mediaImages, menus, type Transaction } from "@waitron/db";
import {
  AppError,
  isStoredColor,
  type CustomerMenuAppearance,
  type CustomerMenuFontReference,
  type CustomerMenuStyle,
  type CustomerMenuStyleAppearance,
  type CustomerMenuStyleCommand,
} from "@waitron/shared";
import { and, eq, ne, isNull, or } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  removeUnusedCustomerMenuFonts,
  saveCustomerMenuFont,
  type PreparedCustomerMenuFont,
} from "./customer-menu-fonts.js";
import { foldName } from "./name-uniqueness.js";
import { assertMenuWritable } from "./delete.js";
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

const headingFont = alias(mediaFonts, "heading_font");
const textFont = alias(mediaFonts, "text_font");
const fontColumns = {
  headingFontHash: customerMenuStyles.headingFontHash,
  headingFontName: headingFont.name,
  textFontHash: customerMenuStyles.textFontHash,
  textFontName: textFont.name,
};

function fontRef(hash: string | null, name: string | null): CustomerMenuFontReference | null {
  return hash === null || name === null ? null : { hash, name };
}

function withResources(
  appearance: CustomerMenuAppearance,
  logoImage: string | null,
  heading: CustomerMenuFontReference | null,
  text: CustomerMenuFontReference | null,
): CustomerMenuStyleAppearance {
  return {
    ...appearance,
    ...(logoImage === null ? {} : { logoImage }),
    ...(heading === null ? {} : { headingFontFile: heading }),
    ...(text === null ? {} : { textFontFile: text }),
  };
}

function selectStyles(tx: Transaction) {
  return tx
    .select({ ...styleColumns, ...fontColumns })
    .from(customerMenuStyles)
    .leftJoin(headingFont, eq(customerMenuStyles.headingFontHash, headingFont.hash))
    .leftJoin(textFont, eq(customerMenuStyles.textFontHash, textFont.hash));
}

export async function requireCustomerMenuStyle(tx: Transaction, styleId: string) {
  const [style] = await selectStyles(tx).where(eq(customerMenuStyles.id, styleId));
  if (!style) throw new AppError("management.request_invalid", { field: "styleId" });
  return style;
}

export async function readCustomerMenuStyles(
  tx: Transaction,
  menuId: string,
): Promise<CustomerMenuStyle[]> {
  await assertMenuWritable(tx, menuId);
  const styles = await selectStyles(tx).orderBy(customerMenuStyles.nameKey);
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
  return styles.map(
    ({ logoImage, headingFontHash, headingFontName, textFontHash, textFontName, ...style }) => ({
      ...style,
      appearance: withResources(
        style.appearance,
        logoImage,
        fontRef(headingFontHash, headingFontName),
        fontRef(textFontHash, textFontName),
      ),
      affectedMenus: affected.get(style.id) ?? [],
      ...(style.isDefault ? { defaultMenus } : {}),
    }),
  );
}

export async function writeCustomerMenuStyle(
  tx: Transaction,
  menuId: string,
  styleId: string,
  input: CustomerMenuAppearance & {
    logoImage?: string | null;
    headingFontFile?: PreparedCustomerMenuFont | null;
    textFontFile?: PreparedCustomerMenuFont | null;
  },
  copyName?: string,
): Promise<CustomerMenuStyle> {
  const { logoImage, headingFontFile, textFontFile, ...appearance } = input;
  const style =
    copyName === undefined
      ? (await readCustomerMenuStyles(tx, menuId)).find(({ id }) => id === styleId)
      : undefined;
  if (copyName === undefined && !style)
    throw new AppError("management.request_invalid", { field: "styleId" });
  if (copyName !== undefined) await assertMenuWritable(tx, menuId);
  if (logoImage != null) {
    const [image] = await tx
      .select({ id: mediaImages.id })
      .from(mediaImages)
      .where(eq(mediaImages.filename, logoImage));
    if (!image) throw new AppError("management.request_invalid", { field: "logoImage" });
  }
  const source = await requireCustomerMenuStyle(tx, styleId);
  const heading =
    headingFontFile === undefined
      ? fontRef(source.headingFontHash, source.headingFontName)
      : headingFontFile && (await saveCustomerMenuFont(tx, headingFontFile));
  const text =
    textFontFile === undefined
      ? fontRef(source.textFontHash, source.textFontName)
      : textFontFile && (await saveCustomerMenuFont(tx, textFontFile));
  const fields = {
    appearance,
    logoImage: logoImage === undefined ? source.logoImage : logoImage,
    headingFontHash: heading?.hash ?? null,
    textFontHash: text?.hash ?? null,
  };
  const prepared = withResources(appearance, fields.logoImage, heading, text);
  if (style) {
    await tx
      .update(customerMenuStyles)
      .set({ ...fields, updatedAt: new Date() })
      .where(eq(customerMenuStyles.id, styleId));
    await removeUnusedCustomerMenuFonts(tx, [
      source.headingFontHash === fields.headingFontHash ? null : source.headingFontHash,
      source.textFontHash === fields.textFontHash ? null : source.textFontHash,
    ]);
    return { ...style, appearance: prepared };
  }
  const name = copyName?.trim();
  if (!name) throw new AppError("management.request_invalid", { field: "name" });
  const nameKey = foldName(name);
  const [created] = await tx
    .insert(customerMenuStyles)
    .values({
      name,
      nameKey,
      ...fields,
    })
    .onConflictDoNothing({ target: customerMenuStyles.nameKey })
    .returning(styleColumns);
  if (!created) throw new AppError("customer_menu.style_name_taken", { field: "name" });
  await tx.update(menus).set({ customerMenuStyleId: created.id }).where(eq(menus.id, menuId));
  return {
    id: created.id,
    name: created.name,
    isDefault: created.isDefault,
    appearance: prepared,
    affectedMenus: [],
  };
}

function activeStyleUsers(tx: Transaction) {
  return tx
    .select({ id: menus.id, name: menus.name, styleId: menus.customerMenuStyleId })
    .from(menus)
    .where(eq(menus.active, true))
    .orderBy(menus.name);
}

export async function manageCustomerMenuStyle(
  tx: Transaction,
  menuId: string,
  styleId: string,
  command: CustomerMenuStyleCommand,
): Promise<CustomerMenuStyle[]> {
  await assertMenuWritable(tx, menuId);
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
    await removeUnusedCustomerMenuFonts(tx, [style.headingFontHash, style.textFontHash]);
  }
  return readCustomerMenuStyles(tx, menuId);
}

export async function customerMenuAppearanceFor(
  tx: Transaction,
  menuId: string | null,
): Promise<CustomerMenuStyleAppearance | undefined> {
  const [style] =
    menuId === null
      ? await selectStyles(tx).where(eq(customerMenuStyles.isDefault, true))
      : await tx
          .select({
            appearance: customerMenuStyles.appearance,
            logoImage: customerMenuStyles.logoImage,
            ...fontColumns,
          })
          .from(menus)
          .innerJoin(
            customerMenuStyles,
            or(
              eq(menus.customerMenuStyleId, customerMenuStyles.id),
              and(isNull(menus.customerMenuStyleId), eq(customerMenuStyles.isDefault, true)),
            ),
          )
          .leftJoin(headingFont, eq(customerMenuStyles.headingFontHash, headingFont.hash))
          .leftJoin(textFont, eq(customerMenuStyles.textFontHash, textFont.hash))
          .where(eq(menus.id, menuId));
  return (
    style &&
    withResources(
      style.appearance,
      style.logoImage,
      fontRef(style.headingFontHash, style.headingFontName),
      fontRef(style.textFontHash, style.textFontName),
    )
  );
}
