/** A recorded update whose copy is ready, with `change` in it. */
export const systemState = (change) => ({
  schema: 1,
  state: "ready",
  step: null,
  date: "2026-12-25",
  system: "b",
  reason: null,
  passed: null,
  at: "2026-12-26T10:00:00.000Z",
  ...change,
});

/** A GRUB note that holds `line`. */
export const grubNote = (line = "") => `# GRUB Environment Block\n${line}`.padEnd(1024, "#");
