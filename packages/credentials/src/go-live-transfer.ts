import type { Purpose } from "./purposes.js";

const naming = (purposes: readonly Purpose[]) =>
  `purpose in (${purposes.map((purpose) => `'${purpose}'`).join(", ")})`;
const COMING = ["email.smtp", "ordering.table", "backup.stream", "backup.archive"] as const;
const FOR_ANY_TAXPAYER = naming(COMING);
const FOR_THE_SAME_TAXPAYER = naming([...COMING, "payments.sumup"]);

/** The saved logins, still sealed, that going live copies inside one box. Any other stays behind. */
export const CREDENTIALS_BOX_TRANSFER = {
  tables: [
    {
      name: "venue_credentials",
      onlyWhere: ({ sameTaxpayer }: { readonly sameTaxpayer: boolean }) =>
        sameTaxpayer ? FOR_THE_SAME_TAXPAYER : FOR_ANY_TAXPAYER,
    },
  ],
} as const;
