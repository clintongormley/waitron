// The quantity ceiling a menu write refuses. Imports nothing, so the dashboard can apply exactly
// the same check in the browser and report a bad value beside its own field rather than as a
// failed save.

/** Sanity ceiling shared by the dashboard fields and the server's extras contract. */
export const MAX_MODIFIER_INTEGER = 2147483647;
