import type { BoxTransfer } from "@waitron/module";
import { SHIFT_LOCAL_DATE } from "./shift-local-date.js";

/** The shifts from today on, in a rota that comes. */
const coming = (today: string) =>
  `${SHIFT_LOCAL_DATE} >= '${today}'
   and roster_version_id in (select id from roster_versions where period_end >= '${today}')`;

// `shifts_one_area_ck` allows a whole place or none.
const PLACE = ["station_id", "department_id", "staff_role_id"] as const;

/** The rota, leave and open swaps from today on, which going live copies inside one box. */
export const WORKFORCE_BOX_TRANSFER = {
  tables: [
    { name: "roster_versions", onlyWhere: ({ today }) => `period_end >= '${today}'` },
    {
      name: "shifts",
      onlyWhere: ({ today }) => coming(today),
      clears: { station_id: PLACE, department_id: PLACE },
    },
    { name: "absences", onlyWhere: ({ today }) => `ends_on >= '${today}'` },
    {
      name: "shift_swaps",
      references: [
        "from_shift_id",
        "to_shift_id",
        "requested_by_person_id",
        "to_person_id",
        "decided_by_person_id",
      ],
      // A shift its own condition keeps out does not take the swaps naming it with it.
      onlyWhere: ({ today }) =>
        `status in ('requested', 'accepted')
         and from_shift_id in (select id from shifts where ${coming(today)})
         and (to_shift_id is null
           or to_shift_id in (select id from shifts where ${coming(today)}))`,
    },
  ],
} as const satisfies BoxTransfer;
