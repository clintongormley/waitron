import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import { mountGuidePages } from "./guide-pages.js";

it.each(["en", "es", "ca", "ca-ES-valencia", "gl"])(
  "serves the certificate's one Validate section and the waiting-records link in %s",
  async (language) => {
    const app = new Hono();
    mountGuidePages(app, {}, vi.fn());
    const response = await app.request(`/help/${language}/aeat-certificate`);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('<section id="validate" aria-labelledby="validate-heading">');
    expect(html).toContain('href="box-status#retry-now"');
    expect(html).not.toMatch(/id="diagnosis/);
  },
);
