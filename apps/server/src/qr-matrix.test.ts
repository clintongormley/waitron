import { qrModules } from "@waitron/shared/src/qr.js";
import { buildQrPayload } from "@waitron/verifactu";
import { describe, expect, it } from "vitest";

describe("a receipt QR for a five-symbol installation name", () => {
  // buildQrPayload reads only IDFactura and ImporteTotal; the values are those of the 2026-10-22
  // probe (~/waitron-campaign/a947-plan4a/probes/qr-size.mjs), which printed these sizes.
  const squares = (seriesNumber: string, environment: "preproduction" | "production"): number =>
    qrModules(
      buildQrPayload(
        {
          IDFactura: {
            IDEmisorFactura: "B12345674",
            NumSerieFactura: seriesNumber,
            FechaExpedicionFactura: "23-10-2026",
          },
          ImporteTotal: "123456.78",
        } as Parameters<typeof buildQrPayload>[0],
        environment,
      ),
    ).length;

  it.each([
    ["preproduction", 45],
    ["production", 49],
  ] as const)("is the same size as a four-symbol one in %s: %i squares", (environment, size) => {
    for (const seriesNumber of [
      "A-06XV/1",
      "A-0CZZW/1",
      "A-06XV/99999",
      "A-0CZZW/9999",
      "A-0CZZW/10000",
      "A-06XV/9999999999",
      "A-0CZZW/9999999999",
    ]) {
      expect(squares(seriesNumber, environment), seriesNumber).toBe(size);
    }
  });

  it("grows with a long enough series name (the probe's control)", () => {
    expect(squares("ABCDEFGHIJKLMNOPQRSTU-0CZZW/9999999999", "preproduction")).toBe(49);
  });
});
