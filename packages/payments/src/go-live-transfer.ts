import type { BoxTransfer } from "@waitron/module";
import { quoteLiteral } from "@waitron/shared";

/** The card readers going live copies inside one box: none for another tax ID, and none of
 * `stayingProvider`, whose login stays behind. */
export const paymentsBoxTransfer = (stayingProvider: string) =>
  ({
    tables: [
      {
        name: "card_readers",
        clears: { held_by_device_id: ["held_by_device_id"] },
        onlyWhere: ({ sameTaxpayer }) =>
          sameTaxpayer ? `provider <> ${quoteLiteral(stayingProvider)}` : "false",
      },
    ],
  }) as const satisfies BoxTransfer;
