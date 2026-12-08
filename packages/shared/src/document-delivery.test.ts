import { describe, expect, it } from "vitest";
import { parseDeliveryIntent } from "./document-delivery.js";

const id = (n: number) => `aaaaaaaa-bbbb-cccc-dddd-${String(n).padStart(12, "0")}`;
const origin = { applianceId: id(1), nodeId: id(2), recoveryEpoch: id(3) };
const print = () => ({
  medium: "print" as const,
  origin: { ...origin },
  applianceId: id(1),
  saleId: id(4),
  document: "receipt" as const,
  printerId: id(5),
  language: "es",
  context: { surface: "till" as const, deviceId: id(6), profileId: id(7) },
  shownDesignation: "duplicate" as const,
  replacesAttemptId: null,
});
const email = () => ({
  medium: "email" as const,
  origin: { ...origin },
  applianceId: id(1),
  saleId: id(4),
  document: "invoice" as const,
  recipient: "Guest@Example.test",
  language: "es",
  context: { surface: "dashboard" as const, deviceId: null, profileId: null },
  shownDesignation: "original" as const,
  retryAttemptId: null,
});

describe("document routing contracts", () => {
  it("normalizes UUID spelling and recipient whitespace without folding the local part", () => {
    const value = print();
    const uppercase = JSON.parse(
      JSON.stringify(value).replaceAll("aaaaaaaa-bbbb-cccc-dddd", "AAAAAAAA-BBBB-CCCC-DDDD"),
    );
    expect(parseDeliveryIntent(uppercase)).toEqual(value);
    expect(parseDeliveryIntent({ ...email(), recipient: "  Guest@Example.test  " })).toEqual(
      email(),
    );
  });

  const badDelivery: [string, unknown][] = [
    ["body", null],
    ["body", []],
    ["body", "print"],
    ["medium", { ...print(), medium: ["print"] }],
    ["medium", { ...print(), medium: "fax" }],
    ["document", { ...print(), document: "other" }],
    ["document", { ...email(), document: "receipt" }],
    ["shownDesignation", { ...print(), shownDesignation: "copy" }],
    ["language", { ...print(), language: null }],
    ["language", { ...print(), language: " " }],
    ["context", { ...print(), context: null }],
    ["context", { ...print(), context: [] }],
    ["context.surface", { ...print(), context: { ...print().context, surface: ["till"] } }],
    ["context.surface", { ...print(), context: { ...print().context, surface: "queue" } }],
    ["context.deviceId", { ...print(), context: { ...print().context, deviceId: null } }],
    ["context.profileId", { ...print(), context: { ...print().context, profileId: null } }],
    ["origin", { ...print(), origin: null }],
    ["origin", { ...print(), origin: [] }],
    ["recipient", { ...email(), recipient: "not-an-email" }],
    ["recipient", { ...email(), recipient: null }],
    ["replacesAttemptId", { ...print(), replacesAttemptId: "" }],
    ["retryAttemptId", { ...email(), retryAttemptId: "bad" }],
  ];
  for (const field of ["applianceId", "saleId", "printerId"] as const) {
    for (const invalid of [undefined, null, "bad", 1, [], ` ${id(1)}`]) {
      badDelivery.push([field, { ...print(), [field]: invalid }]);
    }
  }
  for (const field of ["applianceId", "nodeId", "recoveryEpoch"] as const) {
    for (const invalid of [undefined, null, "bad", []]) {
      badDelivery.push([
        `origin.${field}`,
        { ...print(), origin: { ...origin, [field]: invalid } },
      ]);
    }
  }
  it.each(badDelivery)("routing bodies reject coercion at %s (%j)", (field, value) => {
    expect(() => parseDeliveryIntent(value)).toThrow(new TypeError(field));
  });

  it("rejects missing nullable facts instead of silently defaulting them", () => {
    const missingReplacement: Record<string, unknown> = print();
    const missingRetry: Record<string, unknown> = email();
    delete missingReplacement.replacesAttemptId;
    delete missingRetry.retryAttemptId;
    expect(() => parseDeliveryIntent(missingReplacement)).toThrow(
      new TypeError("replacesAttemptId"),
    );
    expect(() => parseDeliveryIntent(missingRetry)).toThrow(new TypeError("retryAttemptId"));
    expect(() =>
      parseDeliveryIntent({ ...email(), context: { surface: "dashboard", deviceId: null } }),
    ).toThrow(new TypeError("context.profileId"));
  });

  it("drops extra input rather than keeping credentials in the parsed intent", () => {
    expect(parseDeliveryIntent({ ...print(), token: "secret" })).toEqual(print());
  });
});
