import { expect, it } from "vitest";
import { qrPngDataUrl } from "@waitron/shared/src/qr.js";
import "./dashboard-app.js";

it("shares the current department's booking address in both the link and the code", async () => {
  const share = document.createElement("booking-page-share");
  document.body.append(share);
  try {
    for (const address of ["garden", "bar"]) {
      const url = "https://venue.example/book/" + address;
      share.setAttribute("url", url);
      const png = await qrPngDataUrl(url, 512);
      await expect.poll(() => share.shadowRoot?.querySelector("img")?.src).toBe(png);
      expect(share.shadowRoot?.querySelector("a")?.href).toBe(url);
    }
    share.removeAttribute("url");
    await expect.poll(() => share.shadowRoot?.querySelector("a, img")).toBeNull();
  } finally {
    share.remove();
  }
});
