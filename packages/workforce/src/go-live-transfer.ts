import type { BoxTransfer } from "@waitron/module";
import { SHIFT_LOCAL_DATE } from "./shift-local-date.js";

/** The shifts from today on, in a rota that comes. */
const coming = (today: string) =>
  `${SHIFT_LOCAL_DATE} >= '${today}'
   and roster_version_id in (select id from roster_versions where period_end >= '${today}')`;

// `shifts_one_area_ck` allows a whole place or none.
const PLACE = ["station_id", "department_id", "staff_role_id"] as const;

/** What going live copies inside one box beyond `WORKFORCE_CONFIGURATION_TRANSFER`: the rota, leave
 * and open swaps from today on, who recorded each profile version, contract term, Before Waitron row
 * and personal limit, and the save count of each person's contracts and limits, so that a window
 * left open cannot save over a newer change. */
export const WORKFORCE_BOX_TRANSFER = {
  tables: [
    { name: "roster_versions", onlyWhere: ({ today }) => `period_end >= '${today}'` },
    {
      name: "shifts",
      onlyWhere: ({ today }) => coming(today),
      clears: { station_id: PLACE, department_id: PLACE },
    },
    {
      name: "absences",
      jsonReferences: [{ column: "changes", paths: [["*", "changedByPersonId"]] }],
      onlyWhere: ({ today }) => `ends_on >= '${today}'`,
    },
    {
      name: "shift_swaps",
      references: [
        "request_id",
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
    { name: "contract_revisions" },
  ],
  columns: {
    rule_profile_versions: { columns: ["created_by_person_id"] },
    employment_terms: { columns: ["created_by_person_id"] },
    before_waitron: { columns: ["created_by_person_id"] },
    person_limits: { columns: ["created_by_person_id"] },
  },
} as const satisfies BoxTransfer;
