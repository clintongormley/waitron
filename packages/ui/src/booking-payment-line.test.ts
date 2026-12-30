import { render } from "lit";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import {
  waitingForDrawer,
  alsoBooked,
  paymentLines,
  pendingCardLine,
  type BookingPaymentFacts,
} from "./booking-payment-line.js";
import { bookingPaymentWords } from "./i18n/booking-payment-strings.js";

const advance: BookingPaymentFacts = {
  kind: "ticket",
  invoiceNumber: "S/4",
  total: "40.00",
  issuedOn: "2026-12-07",
  outcome: null,
  place: "outside_waitron" as const,
  usedOn: null,
};
const drawn = document.createElement("div");
afterEach(() => render(null, drawn));
const lines = (
  payment: BookingPaymentFacts,
  locale: string,
  href?: (payment: BookingPaymentFacts) => string,
) => {
  render(paymentLines([payment], locale, href), drawn);
  return [...drawn.querySelectorAll('[part="booking-payment-line"]')].map((line) =>
    line.textContent!.replace(/\s+/g, " "),
  );
};

it("keeps payment and refund notes out of the till booking unless explicitly requested", () => {
  const payment: BookingPaymentFacts = {
    ...advance,
    note: "Transfer 34",
    outcome: { kind: "given_back", on: "2026-12-14", place: "outside_waitron", note: "Return 35" },
  };
  render(paymentLines([payment], "en-GB"), drawn);
  expect(drawn.textContent).not.toMatch(/Transfer 34|Return 35/);
  render(paymentLines([payment], "en-GB", undefined, true), drawn);
  expect(drawn.textContent).toMatch(
    /Note: Transfer 34.*Refunded outside Waitron.*Note: Return 35/s,
  );
});

it("words a booking's payment, with no link", () => {
  expect(lines(advance, "en-GB")).toEqual([
    "Advance payment: Receipt S/4 · €40.00 · outside Waitron · 7 Dec 2026",
  ]);
  expect(drawn.querySelector("a")).toBeNull();
  expect(
    [...drawn.querySelectorAll('[part="booking-payment-word"]')].map((e) => e.textContent),
  ).toContain("outside Waitron");
});

it.each([
  ["es-ES", "es"],
  ["ca-ES", "ca"],
  ["ca-ES-valencia", "ca"],
  ["gl-ES", "gl"],
  ["eu-ES", "eu"],
  ["fr-FR", "en"],
] as const)("words it in %s with its %s words", (locale, language) => {
  const said = bookingPaymentWords[language];
  expect(lines(advance, locale)[0]).toContain(
    `${said["payment.purpose_advance"]}: ${said["payment.receipt"]} S/4 · `,
  );
});

it("links the document's number where its page is given", () => {
  lines(advance, "en-GB", ({ issuedOn }) => `/invoices/${issuedOn}`);
  const link = drawn.querySelector("a")!;
  expect(link.getAttribute("href")).toBe("/invoices/2026-12-07");
  expect(link.textContent).toBe("S/4");
});

it.each<[Partial<BookingPaymentFacts>, string]>([
  [{ outcome: { kind: "kept", on: "2026-12-14" } }, "Kept by the restaurant"],
  [
    {
      outcome: {
        kind: "given_back",
        on: "2026-12-14",
        place: { name: "Bar", opening: "done" as const },
      },
    },
    "Refunded from Bar drawer · 14 Dec 2026",
  ],
  [{ usedOn: { table: "Terrace 3" } }, "Used on Terrace 3's bill"],
  [{ usedOn: { table: null } }, "Used on a bill"],
  [
    { usedOn: { table: "Terrace 3", refunded: "8.00" } },
    "Used on Terrace 3's bill · €8.00 refunded in cash",
  ],
  [
    { usedOn: { table: "Terrace 3", refunded: "3.00", refundedOutside: "5.00" } },
    "Used on Terrace 3's bill · €3.00 refunded in cash · €5.00 refunded outside Waitron",
  ],
  [
    { usedOn: { table: null, refundedOutside: "40.00" } },
    "Used on a bill · €40.00 refunded outside Waitron",
  ],
])("says what became of the payment: %o", (patch, state) => {
  expect(lines({ ...advance, ...patch, kind: "full" }, "en-GB")).toEqual([
    "Advance payment: Full invoice S/4 · €40.00 · outside Waitron · 7 Dec 2026",
    state,
  ]);
});

it("identifies an advance in the Basque booking preview", () => {
  expect(lines(advance, "eu-ES")[0]).toContain("Aurrerakina: Tiketa S/4");
});

it("retries a failed table read and clears the old party when the table changes", async () => {
  document.body.append(drawn);
  onTestFinished(() => drawn.remove());
  const read = vi
    .fn()
    .mockRejectedValueOnce(new Error())
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
  let finish!: (rows: unknown) => void;
  const draw = (table = "room") =>
    render(
      alsoBooked(["2027-01-09", table, "a"], "en", read, () => "1 guest", "Failed"),
      drawn,
    );
  draw();
  const retry = () => drawn.querySelector<HTMLElement>("[data-first-read-retry]");
  await vi.waitFor(() => expect(retry()).not.toBeNull());
  const button = retry()!;
  button.click();
  await vi.waitFor(() => expect(button.hasAttribute("loading")).toBe(true));
  expect(retry()).toBe(button);
  finish([{ time: "16:00", guestName: "Ron", partySize: 1 }]);
  await vi.waitFor(() => expect(drawn.textContent).toContain("16:00 Ron, 1 guest"));
  draw("");
  expect(drawn.textContent).not.toContain("Ron");
  expect(read).toHaveBeenCalledTimes(2);
});

it("keeps the refund date together", () => {
  lines(
    {
      ...advance,
      outcome: {
        kind: "given_back",
        on: "2026-12-14",
        place: { name: "Bar", opening: "done" as const },
      },
    },
    "en-GB",
  );
  const refund = drawn.querySelectorAll('[part="booking-payment-line"]')[1]!;
  expect(refund.querySelector('[part="booking-payment-word"]')?.textContent).toBe("14 Dec 2026");
});

it.each(["waiting", "unknown", "done", "failed"] as const)(
  "tracks a %s payment drawer separately from the refund",
  (opening) => {
    const payment: BookingPaymentFacts = {
      ...advance,
      place: { id: "p", name: "Bar", opening },
      outcome: { kind: "given_back", on: "2026-12-14", place: "outside_waitron" },
    };
    expect(waitingForDrawer(payment)).toBe(opening === "waiting");
    expect(lines(payment, "en-GB")).toEqual([
      "Advance payment: Receipt S/4 · €40.00 · Bar drawer · 7 Dec 2026",
      "Refunded outside Waitron · 14 Dec 2026",
    ]);
    if (opening === "failed")
      expect(
        drawn.querySelector('[part="booking-drawer-failed"]')?.previousElementSibling?.textContent,
      ).toContain("Bar drawer");
    expect(drawn.textContent!.includes("Drawer didn’t open")).toBe(opening === "failed");
  },
);

it("puts a failed refund opening below the refund", () => {
  lines(
    {
      ...advance,
      outcome: { kind: "given_back", on: "2026-12-14", place: { name: "Side", opening: "failed" } },
    },
    "en-GB",
  );
  expect(
    drawn.querySelector('[part="booking-drawer-failed"]')?.previousElementSibling?.textContent,
  ).toContain("Refunded from Side drawer");
});

it("shows the card on the advance and its refund before or after use", () => {
  const card = { ...advance, place: "card" as const };
  expect
    .soft(
      lines(
        {
          ...card,
          outcome: { kind: "given_back", on: "2026-12-14", place: "card" },
        },
        "en-GB",
      ),
    )
    .toEqual([
      "Advance payment: Receipt S/4 · €40.00 · card · 7 Dec 2026",
      "Refunded to the card · 14 Dec 2026",
    ]);
  expect(lines({ ...card, usedOn: { table: null, refundedCard: "4.00" } }, "en-GB")[1]).toBe(
    "Used on a bill · €4.00 refunded to the card",
  );
});

it("keeps the unanswered amount and local date whole without naming a receipt", () => {
  render(pendingCardLine("10.00", "2026-12-26T23:10:00Z", "en-GB", "Europe/Madrid"), drawn);
  expect(
    [...drawn.querySelectorAll('[part="booking-payment-word"]')].map((e) => e.textContent),
  ).toEqual(["€10.00", "27 Dec 2026"]);
  expect(drawn.textContent!.replace(/\s+/g, " ")).toBe(
    "Advance payment: €10.00 · card · 27 Dec 2026",
  );
});

it("lists the amount already back on the card separately from the balance kept or refunded", () => {
  const payment = {
    ...advance,
    cardReturns: [{ amount: "10.00", on: "2026-12-13" }],
    place: "card" as const,
  };
  expect(lines(payment, "en-GB").slice(1)).toEqual(["Refunded to the card · 13 Dec 2026 · €10.00"]);
  expect(
    lines(
      { ...payment, outcomeAmount: "30.00", outcome: { kind: "kept", on: "2026-12-14" } },
      "en-GB",
    ).slice(1),
  ).toEqual(["Refunded to the card · 13 Dec 2026 · €10.00", "Kept by the restaurant · €30.00"]);
  expect(
    lines(
      {
        ...payment,
        outcomeAmount: "30.00",
        outcome: { kind: "given_back", on: "2026-12-14", place: "outside_waitron" },
      },
      "en-GB",
    ).slice(1),
  ).toEqual([
    "Refunded to the card · 13 Dec 2026 · €10.00",
    "Refunded outside Waitron · 14 Dec 2026 · €30.00",
  ]);
});
