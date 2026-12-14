import axe from "axe-core";
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { LitElement } from "lit";
import { applyTokens } from "@waitron/ui";
import { FISCAL_SETUP } from "./first-fiscal-screen.js";
import { observation, observationKey } from "../testing/recovery-hour-fixtures.js";

const secondKey = 'waitron.invoiceEvidence.v1:["B12345674","production","FF-0CNNY"]';
const hosts: HTMLElement[] = [];
afterEach(() => {
  localStorage.removeItem(observationKey);
  localStorage.removeItem(secondKey);
  hosts.splice(0).forEach((host) => host.remove());
  document.body.style.background = "";
  document.documentElement.style.background = "";
});
for (const theme of ["light", "dark"] as const)
  for (const locale of ["en", "es"] as const)
    it(`${locale} ${theme} invoices seen on this device fit and remain accessible`, async () => {
      const original = [window.innerWidth, window.innerHeight];
      localStorage.setItem(observationKey, JSON.stringify(observation));
      localStorage.setItem(
        secondKey,
        JSON.stringify({ ...observation, series: "FF-0CNNY", invoiceNumber: "FF-0CNNY/12" }),
      );
      try {
        for (const width of [390, 1280]) {
          await page.viewport(width, 1200);
          const host = document.createElement("main");
          hosts.push(host);
          document.body.append(host);
          applyTokens(host);
          host.dataset.theme = theme;
          host.lang = locale;
          host.style.cssText =
            "background:var(--wt-color-surface-raised);padding:var(--wt-space-4)";
          const bg = getComputedStyle(host).backgroundColor;
          document.body.style.background = bg;
          document.documentElement.style.background = bg;
          const el = FISCAL_SETUP.createRecoveryEvidence!({
            locale,
            taxId: "B12345674",
            environment: "production",
          }) as LitElement;
          host.append(el);
          await el.updateComplete;
          expect(el.shadowRoot!.querySelectorAll("dt")).toHaveLength(2);
          const result = await axe.run(host);
          expect(
            result.violations.map((entry) => ({
              id: entry.id,
              nodes: entry.nodes.map((node) => node.target),
            })),
          ).toEqual([]);
          expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
          host.remove();
        }
      } finally {
        await page.viewport(original[0]!, original[1]!);
      }
    });
