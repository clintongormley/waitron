import type { FiscalBackend } from "@waitron/fiscal";
import { onTestFinished, vi } from "vitest";

export function correctionUnavailable(backend: FiscalBackend) {
  const admission = vi
    .spyOn(backend, "correctionAdmissionFor")
    .mockResolvedValue({ eligible: false, reason: "voided" });
  onTestFinished(() => admission.mockRestore());
}
