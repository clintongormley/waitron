// Side-effect only: registers this package's error codes (./errors.ts).
import "./errors.js";
import { eq } from "drizzle-orm";
import { recipientIdentifierResult } from "@waitron/country-packs";
import { sales, type Transaction } from "@waitron/db";
import type { Counterparty, FiscalBackend } from "@waitron/fiscal";
import { AppError } from "@waitron/shared";
import type { SaleId } from "@waitron/shared";

/** The columns of a sale that name its customer, the postal address included. */
export const customerColumns = {
  counterpartyTaxId: sales.counterpartyTaxId,
  counterpartyLegalName: sales.counterpartyLegalName,
  counterpartyCountryCode: sales.counterpartyCountryCode,
  counterpartyIdentifierType: sales.counterpartyIdentifierType,
  counterpartyIdentifierCountryCode: sales.counterpartyIdentifierCountryCode,
  counterpartyAddress: sales.counterpartyAddress,
};

/** A sale's {@link customerColumns}, as stored. */
export type StoredCustomer = {
  [K in keyof typeof customerColumns]: (typeof sales.$inferSelect)[K];
};

/** The {@link customerColumns} of `saleId`, which exists. */
export async function customerOfVersion(tx: Transaction, saleId: SaleId): Promise<StoredCustomer> {
  const [row] = await tx.select(customerColumns).from(sales).where(eq(sales.id, saleId));
  return row!;
}

/** Whether `a` and `b` store the same value in every one of {@link customerColumns}. */
export function sameStoredCustomer(a: StoredCustomer, b: StoredCustomer): boolean {
  return (Object.keys(customerColumns) as (keyof StoredCustomer)[]).every(
    (column) => a[column] === b[column],
  );
}

/** The {@link customerColumns} a sale naming `counterparty`, already checked, at `address` stores. */
export function storedCustomerOf(counterparty: Counterparty, address: string): StoredCustomer {
  return {
    counterpartyTaxId: counterparty.taxId,
    counterpartyLegalName: counterparty.legalName,
    counterpartyCountryCode: counterparty.countryCode,
    counterpartyIdentifierType: counterparty.identifierType ?? null,
    counterpartyIdentifierCountryCode: counterparty.identifierCountryCode ?? null,
    counterpartyAddress: address,
  };
}

export function checkedCounterparty(
  backend: FiscalBackend,
  counterparty: Counterparty,
): Counterparty {
  if (counterparty.legalName.trim() === "") {
    throw new AppError("counterparty.invalid", { field: "legalName" });
  }
  const checked = recipientIdentifierResult(counterparty);
  if (!checked.valid) {
    throw new AppError("counterparty.invalid", { field: checked.field });
  }
  const cap = backend.recipientNameMaxLength;
  if (cap !== null && Array.from(counterparty.legalName).length > cap) {
    throw new AppError("counterparty.invalid", { field: "legalName" });
  }
  return {
    legalName: counterparty.legalName,
    countryCode: counterparty.countryCode,
    ...checked.value,
  };
}

export function requireRecipientAddress(address: string | null | undefined): void {
  if (!address?.trim()) {
    throw new AppError("counterparty.invalid", { field: "address" });
  }
}

/** `counterparty` at `address`, checked (`checkedCounterparty`, `requireRecipientAddress`): as the
 * regime takes them, and as a sale naming them stores them. */
export function checkedCustomer(
  backend: FiscalBackend,
  counterparty: Counterparty,
  address: string | null | undefined,
): { counterparty: Counterparty; customer: StoredCustomer } {
  const checked = checkedCounterparty(backend, counterparty);
  requireRecipientAddress(address);
  return { counterparty: checked, customer: storedCustomerOf(checked, address!) };
}

/** A sale row's stored recipient, as the `Counterparty` it was recorded with; null when it names
 * none. Throws when the row names a tax number without the customer's name, country or address. */
export function storedCounterparty(row: StoredCustomer): Counterparty | null {
  if (row.counterpartyTaxId === null) return null;
  const { counterpartyLegalName: legalName, counterpartyCountryCode: countryCode } = row;
  if (legalName === null || countryCode === null || row.counterpartyAddress === null) {
    throw new Error("A sale names a customer's tax number without their name, country or address");
  }
  return {
    taxId: row.counterpartyTaxId,
    legalName,
    countryCode,
    ...(row.counterpartyIdentifierType !== null && {
      identifierType: row.counterpartyIdentifierType as NonNullable<Counterparty["identifierType"]>,
      identifierCountryCode: row.counterpartyIdentifierCountryCode!,
    }),
  };
}
