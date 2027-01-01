// A bare side-effect import: it makes TypeScript augment "@waitron/shared" rather than declare a
// fresh ambient module.
import "@waitron/shared";

export type ScheduleDecision = {
  displayName: string;
  decision: "approved" | "rejected";
};

/**
 * This package's codes in the shared error registry. Clock-in/out failures are `attendance.*`
 * because packages/fiscal owns `clock.*` for the trusted clock.
 */
declare module "@waitron/shared" {
  interface ErrorParams {
    "hours_owed.month_closed": Record<string, never>;
    "hours_owed.changed": Record<string, never>;
    "pay_period.invalid": { reason: string };
    /** A profile's figures or a person's differences; an inner field is dotted (`split.allowed`). */
    "work_rules.invalid": { field: string };
    /** Another save of this person's contracts or limits came first. */
    "contract.changed": Record<string, never>;
    /** Without the pay right, a save would change pay on a day still under contract. `startsOn` is the
     * first such day. */
    "contract.pay_change": { startsOn: string };
    /** A contract, or terms still inside its dates, was left out on or after its first day. */
    "contract.started": Record<string, never>;
    /** A later start would drop a day of the contract that a closed month holds. */
    "contract.start_closed": Record<string, never>;
    "contract.invalid": { field: string };
    "person_limit.invalid": { field: string };
    "rule_profile.name_taken": Record<string, never>;
    "rule_profile.in_use": { people: number };
    "rule_profile.not_found": Record<string, never>;
    "rule_profile.changed": Record<string, never>;
    "contract.overlaps": { startDate: string; endDate: string | null };
    "pay_period.not_due": { closeAt: string };
    /** A clock-in while clocked in, or a break-start while already on break. */
    "attendance.already_open": { personId: string };
    "attendance.invalid": { reason: string };
    /** A returned working-time entry disagrees with one this box holds: same id, other content, or
     * another entry at its position. */
    "attendance.return_entry_clash": Record<string, never>;
    /** A returned working-time batch, or an entry in it, that this box cannot store as sent. */
    "attendance.return_entry_invalid": { reason: string };
    "attendance.state_changed": { reason?: "individual_review" };
    "attendance.not_permitted": { personId: string };
    "attendance.not_pending": { entryId: string };
    "correction.invalid": { reason: string };
    /** A clock-out or break with no open shift, or a break-end with no open break. */
    "attendance.no_open_entry": { personId: string };
    /** `appendToChain` (../chain.ts) exhausted `MAX_APPEND_ATTEMPTS`, each attempt refused by
     * `time_entries_chain_position_uq`. With one write transaction at a time on the venue file,
     * whether anything still reaches this is not established. */
    "attendance.append_contention": { nodeId: string; attempts: number };
    /** A correction or an approval named an entry that does not exist. */
    "correction.target_not_found": { entryId: string };
    "correction.not_permitted": { personId: string };
    "shift.not_found": { shiftId: string };
    "roster.not_published": { rosterVersionId: string };
    "roster.not_found": { rosterVersionId: string };
    /** The version is no longer a `draft`: a roster is published exactly once. */
    "roster.already_published": { rosterVersionId: string };
    /** Another version is already `published` for the same exact period — the
     * `roster_versions_published_period_uq` refusal, translated. */
    "roster.period_already_published": { rosterVersionId: string };
    /** A draft already exists for this week; the unique index covers only published rows. */
    "roster.draft_exists": Record<string, never>;
    /** A shift write named a roster version that is no longer a `draft`. */
    "roster.not_draft": { rosterVersionId: string };
    /** An endpoint is unparseable or falls outside the years 0000–9999 in UTC, or, cut to the whole
     * second, the shift does not end after it starts. `reason` names which invariant failed; on add
     * there is no shift id yet. */
    "shift.invalid": { reason: string };
    /** The target entry already carries an `approved` correction. A request row stays `requested`
     * after approval (approval is a second append), so its own status cannot show this. */
    "correction.not_pending": { correctionId: string };
    "absence.changed": Record<string, never>;
    "absence.shifts_changed": Record<string, never>;
    "absence.not_found": {
      absenceId: string;
      displayName?: string;
      decision?: "approved" | "rejected";
    };
    /** The range overlaps another absence for the same person, inclusive on both ends. */
    "absence.overlaps": { personId: string };
    /** The absence ends before it starts. Shaped like `shift.invalid`: on create there is no id yet. */
    "absence.invalid": { reason: string };
    "swap.not_found": { swapId: string };
    /** The requester does not own `from_shift`, or the acceptor is not `to_person`. */
    "swap.not_permitted": { personId: string };
    /** The return `to_shift` the request names is not `to_person`'s. */
    "swap.return_shift_not_owned": { shiftId: string; personId: string };
    /** Only a `requested` swap may be accepted. */
    "swap.not_acceptable": { swapId: string };
    "swap.started": Record<string, never>;
    "swap.on_leave": Record<string, never>;
    "swap.suspended": Record<string, never>;
    "swap.shift_unavailable": Record<string, never>;
    /** Only an `accepted` swap may be approved or rejected. */
    "swap.not_decidable": {
      swapId: string;
      displayName?: string;
      decision?: "approved" | "rejected";
    };
  }
}
