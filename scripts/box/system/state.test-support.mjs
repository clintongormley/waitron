import { expect } from "vitest";

/** A recorded update whose copy is ready, with `change` in it. */
export const systemState = (change) => ({
  state: "ready",
  step: null,
  date: "2026-12-25",
  system: "b",
  reason: null,
  passed: null,
  ...change,
});

/** What `readState` answers for a recorded `state`. */
export const recorded = (state) =>
  state && { ...state, schema: 1, at: expect.stringMatching(/^\d{4}-.*Z$/) };

/** A GRUB note that holds `line`. */
export const grubNote = (line = "") => `# GRUB Environment Block\n${line}`.padEnd(1024, "#");
