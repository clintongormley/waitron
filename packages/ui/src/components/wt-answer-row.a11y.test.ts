import { afterEach, describe, test } from "vitest";
import { cleanup, host } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import "./wt-answer-row.js";

afterEach(cleanup);

const STATES = {
  "label only": 'label="Entry error"',
  "description and amount": 'label="Started" description="Charge it" amount="€7.80"',
  mark: 'label="Manager special" description="Anything" mark="Manager"',
  current: 'label="Kitchen" description="Making it now" current',
  busy: 'label="Kitchen" amount="€7.80" busy',
  disabled: 'label="Kitchen" description="Making it now" disabled',
  danger: 'label="Cancel" description="Nothing was made" tone="danger"',
  chevron: 'label="Complaint" description="Free or a percentage" chevron',
  opens: 'label="Full invoice F/3" description="Booking for 14 Dec 2026" amount="€1,000.00" opens',
};

describe.each(["light", "dark"] as const)("wt-answer-row a11y (%s theme)", (theme) => {
  test.each(Object.entries(STATES))("%s", async (_, attributes) => {
    await mountThemed(`<wt-answer-row ${attributes}></wt-answer-row>`, theme);
    await expectNoA11yViolations(host);
  });
});
