import { afterEach, expect, it } from "vitest";
import { currentLocale, setLocale, t } from "../apps/dashboard/src/i18n/t.js";
import { GUIDE_LANGUAGES, guideRoot, readGuide } from "../apps/server/src/guide-catalogue.js";
import { t as rota } from "../packages/staffing/src/dashboard/strings.js";
import { contractText } from "../packages/workforce/src/dashboard/i18n/strings/contract-window.js";
import { contractsText } from "../packages/workforce/src/dashboard/i18n/strings/contracts.js";

const original = currentLocale();
afterEach(() => setLocale(original));

it.each(GUIDE_LANGUAGES)(
  "uses the contract, rota and download labels in the %s staff guide",
  (lang) => {
    const locale = lang === "ca" ? "ca-ES" : lang === "gl" ? "gl-ES" : lang;
    setLocale(locale);
    const guide = readGuide(guideRoot(), lang, "staff")!;
    for (const label of [
      contractText("beforeWaitron"),
      contractText("owedBy"),
      contractsText("applies"),
      rota("staffing.breach.custom"),
      rota("staffing.rota.publish_anyway"),
      t("hours.payroll"),
      t("hours.payroll_open"),
    ]) {
      expect(guide.includes(`**${label}**`), label).toBe(true);
    }
  },
);
