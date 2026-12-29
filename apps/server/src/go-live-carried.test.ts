import { expect, it } from "vitest";
import { putCredential } from "@waitron/credentials";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { parseEmailSettings } from "@waitron/provisioning";
import type { GoLiveRequest } from "./go-live-build.js";
import { carriedSettings } from "./go-live-carried.js";
import { saveSmtpSettings } from "./mail-settings.js";
import { ring } from "./testing/full-practice.js";
import { practiceRequest, practiceVenue } from "./testing/practice-export.js";
import { useTestProducer } from "./testing/test-producer.js";

useTestProducer();
const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

const mail = {
  ...{ server: "smtp.example.test", port: 465, encryption: "tls" },
  ...{ user: "till", password: "saved", from: "owner@example.test" },
};
const carried = (typed: Partial<GoLiveRequest> = {}) => {
  const request = { personId: "", sessionId: "", venue: practiceRequest(), ...typed };
  return source.db.withReadTransaction((tx) => carriedSettings(tx, ring, request));
};
const saveMail = (saved: { url: string; from: string }) =>
  withTransaction(source.db, (tx) => saveSmtpSettings(tx, ring, saved, null));

it("a typed mail login wins over the saved one, and a certificate passed beside it does not", async () => {
  await practiceVenue(source);
  await saveMail(parseEmailSettings(mail));
  const value = { pfxBase64: "c2F2ZWQ=", passphrase: "saved", certKind: "sello" };
  const saved = { purpose: "fiscal.aeat", value, personId: null } as const;
  await withTransaction(source.db, (tx) => putCredential(tx, ring, saved));
  expect(await carried()).toEqual({ aeatCert: value, email: mail });
  const aeatCert = { pfxBase64: "dHlwZWQ=", passphrase: "typed" };
  const typed = { aeatCert, email: { ...mail, password: "typed" } };
  expect(await carried(typed)).toEqual({ aeatCert: value, email: typed.email });
});

it.each([
  ["TLS", { ...mail, password: "p@ss:\u00f1/%" }],
  ["STARTTLS", { ...mail, port: 587, encryption: "starttls", user: "a@b:c", password: "\u00f1?#" }],
  ["no user", { ...mail, port: 25, encryption: "starttls", user: "", password: "" }],
])("the saved mail login survives the way there and back: %s", async (_name, typed) => {
  await practiceVenue(source);
  const saved = parseEmailSettings(typed);
  await saveMail(saved);
  const email = (await carried()).email as Record<string, unknown>;
  expect(email).toEqual(typed);
  expect(parseEmailSettings(email)).toEqual(saved);
});

it("a saved mail address that cannot be read is refused without showing it", async () => {
  await practiceVenue(source);
  await saveMail({ url: "typed, not an address", from: mail.from });
  const error = await carried().catch((failure: unknown) => failure);
  const params = { purpose: "email.smtp", field: "url" };
  expect(error).toMatchObject({ code: "credentials.unusable", params });
  for (const shown of ["input", "cause"]) expect(error).not.toHaveProperty(shown);
});
