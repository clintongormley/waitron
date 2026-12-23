import { describe, it, expect, vi } from "vitest";
import { createRequest } from "./request.js";
import { makeRecoveryPack } from "./recovery-pack.js";
describe("the recovery pack calls", () => {
  function packResponse(body: BodyInit, headers: Record<string, string>): Response {
    return new Response(body, { status: 200, headers });
  }

  /** A tiny PDF: its header, one object, its trailer and end mark, with no cross-reference table. */
  const MINIMAL_PDF =
    "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n";

  /** The current master key, as typed for a copy of the pack. */
  const KEY = "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5";

  it.each([
    [
      "a master key without its name",
      { "X-Waitron-Master-Key": "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5" },
    ],
    [
      "a name without its master key",
      { "X-Waitron-Master-Key-Name": "2026-11-23%20%C2%B7%20QZJV" },
    ],
    [
      "a name that does not decode",
      {
        "X-Waitron-Master-Key": "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5",
        "X-Waitron-Master-Key-Name": "%E0%A4%A",
      },
    ],
  ])("refuses %s as recovery.pack_invalid", async (_label, extra) => {
    const fetchImpl = vi.fn().mockResolvedValue(
      packResponse(MINIMAL_PDF, {
        "Content-Type": "application/pdf",
        "X-Waitron-Recovery-Pack": "4",
        "X-Waitron-Recovery-Pack-Made-At": "2026-10-30T23:30:00.000Z",
        ...extra,
      }),
    );
    await expect(
      makeRecoveryPack(createRequest({ fetchImpl }), { locale: "en", newMasterKey: true }),
    ).rejects.toEqual({ code: "recovery.pack_invalid" });
  });

  it.each([
    ["a body that is not a PDF", "<html></html>", "text/html", "4"],
    ["an empty PDF", "", "application/pdf", "4"],
    ["a missing pack number", MINIMAL_PDF, "application/pdf", null],
    ["a pack number that is not a whole number", MINIMAL_PDF, "application/pdf", "4a"],
    ["a PDF-typed body that is not a PDF", "this is not a PDF", "application/pdf", "4"],
    ["a PDF cut off before its end mark", "%PDF-1.7\nTRUNCATED", "application/pdf", "4"],
    [
      "a body that ends like a PDF but does not start like one",
      "trailer\n%%EOF\n",
      "application/pdf",
      "4",
    ],
  ])("refuses %s as recovery.pack_invalid", async (_label, body, type, number) => {
    const headers: Record<string, string> = { "Content-Type": type };
    if (number !== null) headers["X-Waitron-Recovery-Pack"] = number;
    headers["X-Waitron-Recovery-Pack-Made-At"] = "2026-10-30T23:30:00.000Z";
    const request = createRequest({
      fetchImpl: vi.fn().mockResolvedValue(packResponse(body, headers)),
    });

    await expect(makeRecoveryPack(request, { locale: "en", masterKey: KEY })).rejects.toEqual({
      code: "recovery.pack_invalid",
    });
  });

  it.each([
    ["a missing made-at time", null],
    ["a made-at time that is not a timestamp", "yesterday"],
    ["a made-at time on no real day", "2026-13-45T25:00:00.000Z"],
  ])("refuses %s as recovery.pack_invalid", async (_label, madeAt) => {
    const headers: Record<string, string> = {
      "Content-Type": "application/pdf",
      "X-Waitron-Recovery-Pack": "4",
    };
    if (madeAt !== null) headers["X-Waitron-Recovery-Pack-Made-At"] = madeAt;
    const request = createRequest({
      fetchImpl: vi.fn().mockResolvedValue(packResponse(MINIMAL_PDF, headers)),
    });

    await expect(makeRecoveryPack(request, { locale: "en", masterKey: KEY })).rejects.toEqual({
      code: "recovery.pack_invalid",
    });
  });

  it("refuses a pack over 8 MiB as recovery.pack_invalid", async () => {
    const request = createRequest({
      fetchImpl: vi.fn().mockResolvedValue(
        packResponse(new Uint8Array(8 * 1024 * 1024 + 1), {
          "Content-Type": "application/pdf",
          "X-Waitron-Recovery-Pack": "1",
          "X-Waitron-Recovery-Pack-Made-At": "2026-10-30T23:30:00.000Z",
        }),
      ),
    });

    await expect(makeRecoveryPack(request, { locale: "en", masterKey: KEY })).rejects.toEqual({
      code: "recovery.pack_invalid",
    });
  });

  it.each([
    ["with no line end", MINIMAL_PDF.trimEnd()],
    ["with CR LF", `${MINIMAL_PDF.trimEnd()}\r\n`],
  ])(
    "accepts a PDF whose end mark is followed by nothing or by line ends (%s)",
    async (_how, body) => {
      const request = createRequest({
        fetchImpl: vi.fn().mockResolvedValue(
          packResponse(body, {
            "Content-Disposition":
              'attachment; filename="waitron-recovery-pack-Preparaci%C3%B3n-2026-11-23-QZJV-4.pdf"',
            "Content-Type": "application/pdf",
            "X-Waitron-Recovery-Pack": "4",
            "X-Waitron-Recovery-Pack-Made-At": "2026-10-30T23:30:00.000Z",
          }),
        ),
      });

      const made = await makeRecoveryPack(request, {
        locale: "en",
        masterKey: KEY,
      });

      expect(made.number).toBe(4);
      expect(made.fileName).toBe("waitron-recovery-pack-Preparaci\u00f3n-2026-11-23-QZJV-4.pdf");
    },
  );
});
