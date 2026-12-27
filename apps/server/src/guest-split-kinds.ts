// Apart from `guest-split.ts` because a restore uses `GUEST_SPLIT`: a restore program importing that
// file loads the `@waitron/ui-core` style files as it starts, and exits where it cannot find them.

/** The service command holding a bill's split. The highest `no` counts, never the latest time: the
 * box's clock can be set back. */
export const GUEST_SPLIT = "guest.split";
/** The service command holding how many `people` a phone's payment covers, under the payment's own
 * submission id. */
export const GUEST_SHARE = "guest.share";
