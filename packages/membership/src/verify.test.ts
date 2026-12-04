import { describe, expect, it } from "vitest";
import { generateNodeKeyPair } from "./crypto.js";
import { sampleBody, signDoc } from "./document-fixtures.js";
import { endorseKey } from "./endorsement.js";
import {
  endorsedKeyOf,
  isMembershipDocument,
  signDocumentBody,
  verifyMembershipDocument,
} from "./verify.js";
import type { SignedMembershipDocument, TrustSet } from "./types.js";

describe("verifyMembershipDocument", () => {
  const endorsement = { nodeId: "X", publicKey: "k", endorsedBy: "A", signature: "s" };

  it("accepts a document signed by a directly-trusted primary", () => {
    const a = generateNodeKeyPair();
    const trust: TrustSet = { A: a.publicKey };
    const r = verifyMembershipDocument(signDoc(sampleBody(1), "A", a.privateKey), trust);
    expect(r.valid).toBe(true);
    if (r.valid) expect(r.term).toBe(1);
  });

  it("rejects an unknown signer as untrusted_signer", () => {
    const a = generateNodeKeyPair();
    const r = verifyMembershipDocument(signDoc(sampleBody(1), "A", a.privateKey), {}); // empty trust
    expect(r).toEqual({ valid: false, reason: "untrusted_signer" });
  });

  it("rejects a tampered body as bad_signature", () => {
    const a = generateNodeKeyPair();
    const trust: TrustSet = { A: a.publicKey };
    const doc = signDoc(sampleBody(1), "A", a.privateKey);
    const tampered = { ...doc, body: sampleBody(2) }; // signature no longer matches the body
    expect(verifyMembershipDocument(tampered, trust)).toEqual({
      valid: false,
      reason: "bad_signature",
    });
  });

  it("accepts a document signed by an endorsed key", () => {
    const a = generateNodeKeyPair();
    const b = generateNodeKeyPair();
    const trust: TrustSet = { A: a.publicKey };
    const doc: SignedMembershipDocument = {
      body: sampleBody(2),
      signerNodeId: "B",
      signature: signDocumentBody(sampleBody(2), b.privateKey),
      endorsements: [endorseKey("B", b.publicKey, "A", a.privateKey)],
    };
    expect(verifyMembershipDocument(doc, trust).valid).toBe(true);
  });

  it("rejects an offered-but-unchaining endorsement as endorsement_invalid", () => {
    // A is not in the trust set, so B's endorsement cannot chain back to an anchor.
    const a = generateNodeKeyPair();
    const b = generateNodeKeyPair();
    const doc: SignedMembershipDocument = {
      body: sampleBody(2),
      signerNodeId: "B",
      signature: signDocumentBody(sampleBody(2), b.privateKey),
      endorsements: [endorseKey("B", b.publicKey, "A", a.privateKey)],
    };
    expect(verifyMembershipDocument(doc, {})).toEqual({
      valid: false,
      reason: "endorsement_invalid",
    });
  });

  it("rejects a malformed structure as malformed", () => {
    expect(verifyMembershipDocument({} as unknown as SignedMembershipDocument, {})).toEqual({
      valid: false,
      reason: "malformed",
    });
  });

  it("rejects an honestly-signed document with a field injected into a node after signing", () => {
    const a = generateNodeKeyPair();
    const trust: TrustSet = { A: a.publicKey };
    const doc = signDoc(sampleBody(1), "A", a.privateKey);
    const injected = {
      ...doc,
      body: { ...doc.body, nodes: [{ ...doc.body.nodes[0], rogue: "unsigned" }] },
    } as unknown as SignedMembershipDocument;
    expect(verifyMembershipDocument(injected, trust)).toEqual({
      valid: false,
      reason: "malformed",
    });
  });

  it("rejects a document carrying more than MAX_ENDORSEMENTS (8) endorsements as malformed", () => {
    const doc = {
      ...signDoc(sampleBody(1), "A", generateNodeKeyPair().privateKey),
      endorsements: Array.from({ length: 9 }, () => endorsement),
    };
    expect(isMembershipDocument(doc)).toBe(false);
    expect(verifyMembershipDocument(doc, {})).toEqual({ valid: false, reason: "malformed" });
  });

  it("passes a document carrying exactly MAX_ENDORSEMENTS (8) endorsements through the length gate", () => {
    const doc = {
      ...signDoc(sampleBody(1), "A", generateNodeKeyPair().privateKey),
      endorsements: Array.from({ length: 8 }, () => endorsement),
    };
    expect(isMembershipDocument(doc)).toBe(true);
    const result = verifyMembershipDocument(doc, {});
    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.reason).not.toBe("malformed");
  });

  const bodyWithNodes = (count: number) => ({
    term: 1,
    nodes: Array.from({ length: count }, (_, i) => ({
      nodeId: `N${i}`,
      contactUrl: "https://n",
      standing: "serving-primary" as const,
    })),
  });

  it("rejects a document carrying more than MAX_NODES (8) nodes as malformed", () => {
    const doc = {
      ...signDoc(sampleBody(1), "A", generateNodeKeyPair().privateKey),
      body: bodyWithNodes(9),
    };
    expect(verifyMembershipDocument(doc, {})).toEqual({ valid: false, reason: "malformed" });
  });

  it("passes a document carrying exactly MAX_NODES (8) nodes through the length gate", () => {
    const doc = {
      ...signDoc(sampleBody(1), "A", generateNodeKeyPair().privateKey),
      body: bodyWithNodes(8),
    };
    const result = verifyMembershipDocument(doc, {});
    expect(result.valid).toBe(false);
    if (!result.valid) expect(result.reason).not.toBe("malformed");
  });
});

describe("verifyMembershipDocument with a revoked list", () => {
  const a = generateNodeKeyPair();
  const trust: TrustSet = { A: a.publicKey };
  const withRevoked = (revoked: unknown) =>
    ({ ...sampleBody(1), revoked }) as unknown as ReturnType<typeof sampleBody>;

  it("accepts a signed chart carrying a revoked list", () => {
    const r = verifyMembershipDocument(
      signDoc(withRevoked(["gone-1", "gone-2"]), "A", a.privateKey),
      trust,
    );
    expect(r.valid).toBe(true);
  });

  it("passes a chart carrying exactly MAX_REVOKED (256) revoked ids through the length gate", () => {
    const revoked = Array.from({ length: 256 }, (_, i) => `gone-${i}`);
    const r = verifyMembershipDocument(signDoc(withRevoked(revoked), "A", a.privateKey), trust);
    expect(r.valid).toBe(true);
  });
});

describe("verifyMembershipDocument with the receiver's held chart", () => {
  it("refuses a chart whose signer the held chart lists evicted, even a trust anchor", () => {
    const a = generateNodeKeyPair();
    const held = signDoc(
      { term: 1, nodes: [{ nodeId: "A", contactUrl: "https://a", standing: "evicted" }] },
      "A",
      a.privateKey,
    );
    expect(
      verifyMembershipDocument(signDoc(sampleBody(2), "A", a.privateKey), { A: a.publicKey }, held),
    ).toEqual({ valid: false, reason: "signer_removed" });
  });
});

describe("endorsedKeyOf", () => {
  function chartWith(
    signer: string,
    privateKey: string,
    endorsements: SignedMembershipDocument["endorsements"],
  ): SignedMembershipDocument {
    const body = {
      term: 2,
      nodes: [
        { nodeId: "A", contactUrl: "https://a", standing: "serving-primary" as const },
        { nodeId: "B", contactUrl: "https://b", standing: "serving-secondary" as const },
      ],
    };
    return {
      body,
      signerNodeId: signer,
      signature: signDocumentBody(body, privateKey),
      endorsements,
    };
  }

  it("answers a trusted key, and a key the held chart's trusted endorsement vouches for", () => {
    const a = generateNodeKeyPair();
    const b = generateNodeKeyPair();
    const held = chartWith("A", a.privateKey, [endorseKey("B", b.publicKey, "A", a.privateKey)]);
    const keyOf = endorsedKeyOf(held, { A: a.publicKey });
    expect(keyOf("A")).toBe(a.publicKey);
    expect(keyOf("B")).toBe(b.publicKey);
    expect(keyOf("C")).toBeUndefined();
  });

  it("resolves the held chart's endorsements once, when the lookup is built", () => {
    const a = generateNodeKeyPair();
    const b = generateNodeKeyPair();
    const endorsements = [endorseKey("B", b.publicKey, "A", a.privateKey)];
    const keyOf = endorsedKeyOf(chartWith("A", a.privateKey, endorsements), { A: a.publicKey });
    endorsements.length = 0;
    expect(keyOf("B")).toBe(b.publicKey);
  });

  it("keeps a trusted key over an endorsement of the same id, and skips an unvouched endorsement", () => {
    const a = generateNodeKeyPair();
    const other = generateNodeKeyPair();
    const stranger = generateNodeKeyPair();
    const held = chartWith("A", a.privateKey, [
      endorseKey("A", other.publicKey, "A", a.privateKey),
      endorseKey("C", other.publicKey, "S", stranger.privateKey),
    ]);
    const keyOf = endorsedKeyOf(held, { A: a.publicKey });
    expect(keyOf("A")).toBe(a.publicKey);
    expect(keyOf("C")).toBeUndefined();
  });

  it("reads no endorsement from a held chart the trusted keys did not sign", () => {
    const a = generateNodeKeyPair();
    const b = generateNodeKeyPair();
    const stranger = generateNodeKeyPair();
    const held = chartWith("S", stranger.privateKey, [
      endorseKey("B", b.publicKey, "A", a.privateKey),
    ]);
    const keyOf = endorsedKeyOf(held, { A: a.publicKey });
    expect(keyOf("A")).toBe(a.publicKey);
    expect(keyOf("B")).toBeUndefined();
  });

  it("reads no endorsement from a held chart carrying more endorsements than a chart may", () => {
    const a = generateNodeKeyPair();
    const b = generateNodeKeyPair();
    const one = endorseKey("B", b.publicKey, "A", a.privateKey);
    const keyOf = endorsedKeyOf(
      chartWith(
        "A",
        a.privateKey,
        Array.from({ length: 9 }, () => one),
      ),
      { A: a.publicKey },
    );
    expect(keyOf("B")).toBeUndefined();
  });

  it("a retirement chart signed by the box it evicts still vouches for the boxes that remain", () => {
    const a = generateNodeKeyPair();
    const b = generateNodeKeyPair();
    const r = generateNodeKeyPair();
    const trust: TrustSet = { A: a.publicKey };
    const endorsements = [
      endorseKey("B", b.publicKey, "A", a.privateKey),
      endorseKey("R", r.publicKey, "A", a.privateKey),
    ];
    const standing = (rStanding: "sell-only" | "evicted", term: number) => ({
      term,
      nodes: [
        { nodeId: "A", contactUrl: "https://a", standing: "serving-primary" as const },
        { nodeId: "B", contactUrl: "https://b", standing: "serving-secondary" as const },
        { nodeId: "R", contactUrl: "https://r", standing: rStanding },
      ],
    });
    const previous = { ...signDoc(standing("sell-only", 2), "A", a.privateKey), endorsements };
    const retirement = { ...signDoc(standing("evicted", 3), "R", r.privateKey), endorsements };
    expect(verifyMembershipDocument(retirement, trust, previous).valid).toBe(true);

    const keyOf = endorsedKeyOf(retirement, trust);
    expect(keyOf("B")).toBe(b.publicKey);
    expect(keyOf("A")).toBe(a.publicKey);
    expect(keyOf("R")).toBeUndefined();
  });

  it("a node the held chart has removed has no key, a trusted one included", () => {
    const a = generateNodeKeyPair();
    const p = generateNodeKeyPair();
    const body = {
      term: 2,
      nodes: [{ nodeId: "A", contactUrl: "https://a", standing: "serving-primary" as const }],
      revoked: ["P"],
    };
    const held = signDoc(body, "A", a.privateKey);
    const keyOf = endorsedKeyOf(held, { A: a.publicKey, P: p.publicKey });
    expect(keyOf("A")).toBe(a.publicKey);
    expect(keyOf("P")).toBeUndefined();
  });

  it("with no held chart answers the trusted keys alone, never an inherited property", () => {
    const a = generateNodeKeyPair();
    const keyOf = endorsedKeyOf(null, { A: a.publicKey });
    expect(keyOf("A")).toBe(a.publicKey);
    expect(keyOf("toString")).toBeUndefined();
  });
});
