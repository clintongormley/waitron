import { afterEach, describe, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import "./cancel-credit-dialog.js";
import type { CancelCreditRefusal, TillCancelCreditDialog } from "./cancel-credit-dialog.js";

afterEach(cleanupWidgets);

interface State {
  refusal: CancelCreditRefusal | null;
  busy: boolean;
  creditedElsewhere: boolean;
}

const states: [string, State][] = [
  ["empty", { refusal: null, busy: false, creditedElsewhere: false }],
  [
    "refused",
    {
      refusal: { code: "series.no_corrective_for_node" },
      busy: false,
      creditedElsewhere: false,
    },
  ],
  ["sending", { refusal: null, busy: true, creditedElsewhere: false }],
  [
    "already cancelled elsewhere",
    {
      refusal: null,
      busy: false,
      creditedElsewhere: true,
    },
  ],
];

describe.each(["light", "dark"] as const)("till-cancel-credit-dialog a11y (%s theme)", (theme) => {
  it.each(states)("%s has no violations", async (_, state) => {
    const { host } = await mountWidget<TillCancelCreditDialog>(
      "till-cancel-credit-dialog",
      {
        invoiceNumber: "A/12",
        refusal: state.refusal,
        busy: state.busy,
        creditedElsewhere: state.creditedElsewhere,
      },
      theme,
    );
    await expectNoA11yViolations(host);
  });
});

describe.each(["light", "dark"] as const)(
  "till-cancel-credit-dialog split a11y (%s theme)",
  (theme) => {
    it.each([
      ["split", null, false],
      [
        "split refused for unserved dishes",
        [
          { lineId: "l-1", dishName: "Steak", quantity: "1", released: true },
          { lineId: "l-2", dishName: "Tarta", quantity: "2", released: false },
        ],
        false,
      ],
      [
        "split refused for unserved dishes it can stop",
        [{ lineId: "l-1", dishName: "Steak", quantity: "1", released: true }],
        true,
      ],
    ] as const)("%s has no violations", async (_, unserved, canStop) => {
      const { host } = await mountWidget<TillCancelCreditDialog>(
        "till-cancel-credit-dialog",
        {
          invoiceNumber: "A/12",
          refusal:
            unserved === null ? null : { code: "bill.unserved_dishes", dishes: unserved, canStop },
          canMarkServed: true,
        },
        theme,
      );
      await expectNoA11yViolations(host);
    });
  },
);
