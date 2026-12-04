import { describe, expect, it } from "vitest";
import { isMembershipDocument } from "./membership-document.js";

// Each case is well-formed except for one field, so it exercises exactly one guard branch.
describe("membership chart shape", () => {
  const validNode = { nodeId: "A", contactUrl: "https://a", standing: "serving-primary" };
  const validBody = { term: 1, nodes: [validNode] };
  const valid = { signerNodeId: "A", signature: "sig", endorsements: [], body: validBody };

  const malformed: ReadonlyArray<readonly [string, unknown]> = [
    // whole-document shape
    ["null document", null],
    ["non-object document", 42],
    ["missing signerNodeId", { ...valid, signerNodeId: 1 }],
    ["missing signature", { ...valid, signature: 1 }],
    ["endorsements not an array", { ...valid, endorsements: "x" }],
    ["body undefined", { signerNodeId: "A", signature: "sig", endorsements: [] }],
    ["body null", { ...valid, body: null }],
    ["body non-object", { ...valid, body: 5 }],
    ["term not a number", { ...valid, body: { ...validBody, term: "1" } }],
    ["term not an integer", { ...valid, body: { ...validBody, term: 1.5 } }],
    ["term negative", { ...valid, body: { ...validBody, term: -1 } }],
    ["nodes not an array", { ...valid, body: { ...validBody, nodes: "x" } }],
    // per-node guard (isNode)
    ["node null", { ...valid, body: { ...validBody, nodes: [null] } }],
    ["node non-object", { ...valid, body: { ...validBody, nodes: [5] } }],
    [
      "node nodeId not a string",
      { ...valid, body: { ...validBody, nodes: [{ ...validNode, nodeId: 1 }] } },
    ],
    [
      "node contactUrl not a string",
      { ...valid, body: { ...validBody, nodes: [{ ...validNode, contactUrl: 1 }] } },
    ],
    [
      "node standing not a string",
      { ...valid, body: { ...validBody, nodes: [{ ...validNode, standing: 1 }] } },
    ],
    [
      "node standing unknown value",
      { ...valid, body: { ...validBody, nodes: [{ ...validNode, standing: "bogus" }] } },
    ],
    // per-endorsement guard (isEndorsement)
    ["endorsement null", { ...valid, endorsements: [null] }],
    ["endorsement non-object", { ...valid, endorsements: [5] }],
    [
      "endorsement nodeId not a string",
      { ...valid, endorsements: [{ publicKey: "k", endorsedBy: "A", signature: "s" }] },
    ],
    [
      "endorsement publicKey not a string",
      { ...valid, endorsements: [{ nodeId: "B", endorsedBy: "A", signature: "s" }] },
    ],
    [
      "endorsement endorsedBy not a string",
      { ...valid, endorsements: [{ nodeId: "B", publicKey: "k", signature: "s" }] },
    ],
    [
      "endorsement signature not a string",
      { ...valid, endorsements: [{ nodeId: "B", publicKey: "k", endorsedBy: "A" }] },
    ],
    // strict shape: an extra key at any level
    [
      "node with an extra field",
      { ...valid, body: { ...validBody, nodes: [{ ...validNode, extra: 1 }] } },
    ],
    [
      "endorsement with an extra field",
      {
        ...valid,
        endorsements: [{ nodeId: "B", publicKey: "k", endorsedBy: "A", signature: "s", extra: 1 }],
      },
    ],
    ["body with an extra field", { ...valid, body: { ...validBody, extra: 1 } }],
    ["document with an extra top-level field", { ...valid, extra: 1 }],
  ];

  it.each(malformed)("rejects %s as malformed", (_label, doc) => {
    expect(isMembershipDocument(doc)).toBe(false);
  });

  const nodeWithId = (i: number) => ({ ...validNode, nodeId: String(i) });
  const endorsement = { nodeId: "B", publicKey: "k", endorsedBy: "A", signature: "s" };

  it("recognizes the largest lists and rejects the next entry", () => {
    const nodes = Array.from({ length: 8 }, (_, i) => nodeWithId(i));
    const endorsements = Array.from({ length: 8 }, () => endorsement);
    const revoked = Array.from({ length: 256 }, (_, i) => `gone-${i}`);
    const chart = { ...valid, endorsements, body: { ...validBody, nodes, revoked } };
    expect(isMembershipDocument(chart)).toBe(true);
    expect(isMembershipDocument({ ...chart, endorsements: [...endorsements, endorsement] })).toBe(
      false,
    );
    expect(
      isMembershipDocument({ ...chart, body: { ...chart.body, nodes: [...nodes, nodeWithId(8)] } }),
    ).toBe(false);
    expect(
      isMembershipDocument({ ...chart, body: { ...chart.body, revoked: [...revoked, "next"] } }),
    ).toBe(false);
  });

  it.each([[[]], ["gone"], [["gone", 7]], [["gone", "gone"]], [["A"]]])(
    "refuses an invalid revoked list %j",
    (revoked) => {
      expect(isMembershipDocument({ ...valid, body: { ...validBody, revoked } })).toBe(false);
    },
  );

  it("refuses extra fields when revoked is present", () => {
    expect(
      isMembershipDocument({ ...valid, body: { ...validBody, revoked: ["gone"], extra: 1 } }),
    ).toBe(false);
  });
});
