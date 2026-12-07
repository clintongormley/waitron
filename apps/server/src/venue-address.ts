import type { CountryPack } from "@waitron/country";
import { addressPlaceParts, joinRegisteredAddress } from "@waitron/country-packs";
import { readVenue, type Transaction } from "@waitron/db";
import type { ReceiptConfig } from "@waitron/layouts";

export interface VenueAddress {
  addressLine1: string | null;
  addressLine2: string | null;
  postalCode: string | null;
  city: string | null;
  province: string | null;
}

/**
 * The address as a receipt prints it, in at most two lines: the street lines joined, then the postal
 * code and city with the province unless it names the city. Blank parts are left out.
 */
export function addressLines(address: VenueAddress, pack?: CountryPack): string[] {
  const part = (value: string | null) => value?.trim() ?? "";
  return [
    [part(address.addressLine1), part(address.addressLine2)],
    addressPlaceParts(
      {
        postalCode: part(address.postalCode),
        city: part(address.city),
        province: part(address.province),
      },
      pack,
    ),
  ]
    .map((parts) => parts.filter(Boolean).join(", "))
    .filter(Boolean);
}

/** The address on one line, always with its province, so a registered address that repeats the
 *  city as its province still prints once. */
export function venueAddressLine(address: VenueAddress): string {
  const street = joinRegisteredAddress({
    street: address.addressLine1 ?? "",
    line2: address.addressLine2 ?? "",
    postalCode: address.postalCode ?? "",
    city: address.city ?? "",
    province: "",
  });
  return [street, address.province?.trim() ?? ""].filter(Boolean).join(", ");
}

/** The address lines a receipt prints: none when its `printAddress` is `false` or there is no address. */
export function receiptAddressLines(
  receipt: Pick<ReceiptConfig, "printAddress">,
  address: VenueAddress | undefined,
  pack?: CountryPack,
): string[] {
  return receipt.printAddress === false || address === undefined ? [] : addressLines(address, pack);
}

// `pack` is the taxpayer's country's. Callers pass it because many already hold the taxpayer row,
// so these readers never read it again.

export async function readReceiptAddress(
  tx: Transaction,
  receipt: Pick<ReceiptConfig, "printAddress">,
  pack: CountryPack | undefined,
): Promise<string[]> {
  return receiptAddressLines(receipt, await readVenue(tx), pack);
}

/** `readVenueAddress`'s lines and the venue's `venueAddressLine`, from one read. */
export async function readVenueAddressAndLine(
  tx: Transaction,
  pack: CountryPack | undefined,
): Promise<{ venueAddress: string[]; venueAddressLine: string }> {
  const address = await readVenue(tx);
  return { venueAddress: addressLines(address, pack), venueAddressLine: venueAddressLine(address) };
}

export async function readVenueAddress(
  tx: Transaction,
  pack: CountryPack | undefined,
): Promise<string[]> {
  return addressLines(await readVenue(tx), pack);
}
