/**
 * Every write route a read-only box (a mirror, or a box its held chart fences) lets through the
 * read-only gate. Exempting a write is a security decision: each row says how the route
 * authenticates its caller, and a new row is a deliberate edit pinned by
 * `read-only-exemptions.test.ts`. GET routes need no row; the gate never refuses them.
 */
export type ReadOnlyBox = "mirror" | "fenced";

export interface ReadOnlyExemption {
  readonly method: "POST";
  /**
   * Matched exactly, except that a segment spelled `:operationId` takes any one non-empty segment
   * holding no `%`.
   */
  readonly path: string;
  /** The read-only boxes on which the route passes the gate. */
  readonly boxes: readonly ReadOnlyBox[];
  readonly authenticates: string;
}

export const READ_ONLY_EXEMPTIONS: readonly ReadOnlyExemption[] = [
  {
    method: "POST",
    path: "/api/box/retire",
    boxes: ["fenced"],
    authenticates: "a management session whose person holds `system.manage`",
  },
  {
    method: "POST",
    path: "/api/box/restart",
    boxes: ["fenced"],
    authenticates: "a management session whose person holds `system.manage`",
  },
  {
    method: "POST",
    path: "/management-api/session/me/fresh-sign-in",
    boxes: ["fenced"],
    authenticates:
      "the existing management session, its password or passkey, and authenticator or recovery code when enrolled; the own-page check still applies",
  },
  {
    method: "POST",
    path: "/management-api/session/me/fresh-sign-in/passkey-options",
    boxes: ["fenced"],
    authenticates:
      "the existing management session and own-page check; issues a challenge for that person only",
  },
  {
    method: "POST",
    path: "/api/node/peer-status",
    boxes: ["mirror", "fenced"],
    authenticates:
      "a `query` envelope signed by a key this box stores for that node or the held chart vouches for, from a node the held chart neither evicts nor clears (`peerKeyOf`); answers signed status or confirms Cloud handover after the restricted source records a hold for the promoted successor",
  },
  {
    method: "POST",
    path: "/api/node/membership",
    boxes: ["mirror", "fenced"],
    authenticates:
      "none needed from the caller: the body is a signed chart, accepted only through `acceptMembershipDocument` against the stored trust set; the answer is one boolean",
  },
  {
    method: "POST",
    path: "/api/node/handover/offer",
    boxes: ["mirror"],
    authenticates:
      "a `stepdown` envelope signed by a key this box stores for that node or the held chart vouches for (`peerKeyOf`), whose binding names its signer as the source and this box as the destination; a new operation also needs the held chart to name that source `serving-primary`; answers only signed status",
  },
  {
    method: "POST",
    path: "/api/node/handover/:operationId/preparation",
    boxes: ["mirror"],
    authenticates:
      "HTTPS, a stored operation ready to promote, a promote module operation naming that operation, its source and this box, and the sign-in of a person holding `node.manage`, by email, or for an emergency by passkey or this box's switch proof (`handover-preparation.ts`)",
  },
  {
    method: "POST",
    path: "/api/node/handover/:operationId/activate",
    boxes: ["mirror"],
    authenticates:
      "HTTPS, a stored operation ready to promote, a promote module operation naming that operation, its source and this box, and the sign-in of a person holding `node.manage`, by email, or for an emergency by passkey or this box's switch proof (`handover-activation.ts`); an operation already activated answers only that",
  },
  {
    method: "POST",
    path: "/api/node/handover/emergency/declare",
    boxes: ["mirror"],
    authenticates:
      "own-origin HTTPS, a `node.manage` sign-in by fresh password and authenticator code when enrolled, or by passkey or this box's switch proof (`handover-switch-proof.ts`), three shutdown and uncertainty statements, checked copy and transport silence (`handover-emergency-api.ts`)",
  },
  {
    method: "POST",
    path: "/api/node/handover/emergency/preview",
    boxes: ["mirror"],
    authenticates:
      "HTTPS and the sign-in of a person holding `node.manage`, by email, password and authenticator code when enrolled, or by passkey or this box's switch proof; answers the checked copy and saved declaration without writing one (`handover-emergency-api.ts`)",
  },
  {
    method: "POST",
    path: "/api/node/backup-settings",
    boxes: ["mirror"],
    authenticates:
      "a `backup-settings` envelope signed by the box the held chart names `serving-primary`, under a key this box stores for it or the held chart vouches for (`peerKeyOf`), naming this box; answers only the digest of what it then holds",
  },
  {
    method: "POST",
    path: "/api/node/disk-root",
    boxes: ["mirror"],
    authenticates:
      "HTTPS and a `disk-root` envelope from the held chart's serving primary, naming this spare and the streamed current master key; answers its key ID after writing the root",
  },
  {
    method: "POST",
    path: "/api/node/enrol-self",
    boxes: ["mirror"],
    authenticates:
      "a request from this box without Origin or Sec-Fetch-Site (otherwise `node.enrol_not_local`, before reading the body); it writes nothing here, and is signed onward with this box's key as an `agent-enrol` envelope to the main box its held chart names, whose token it passes back (`node-enrol-api.ts`)",
  },
  {
    method: "POST",
    path: "/api/node/handover/emergency/backup",
    boxes: ["mirror"],
    authenticates:
      "own-origin HTTPS, fresh node.manage sign-in or switch proof, no open handover, source silence and a checked archive admitting this mirror under its held main box (handover-emergency-api.ts)",
  },
  {
    method: "POST",
    path: "/api/node/handover/emergency/drives",
    boxes: ["mirror"],
    authenticates:
      "own-origin HTTPS and a fresh node.manage sign-in or switch proof, checked before the box's host is asked to mount the USB drives (handover-emergency-api.ts)",
  },
  {
    method: "POST",
    path: "/api/node/handover/emergency/followed",
    boxes: ["mirror"],
    authenticates:
      "own-origin HTTPS, no open handover, source silence, wrong sign-ins counted in node.db, then a checked followed copy admitting this mirror under its held main box and a fresh node.manage sign-in, password or passkey, against that copy, or this box's switch proof checked there (handover-emergency-api.ts)",
  },
  {
    method: "POST",
    path: "/api/node/handover/emergency/passkey-challenge",
    boxes: ["mirror"],
    authenticates:
      "own-origin HTTPS only: it writes nothing, and keeps the challenge it answers in this process's memory for two minutes (`handover-switch-proof.ts`)",
  },
];

export function pathMatches(rowPath: string, requestPath: string): boolean {
  const rowSegments = rowPath.split("/");
  const requestSegments = requestPath.split("/");
  return (
    rowSegments.length === requestSegments.length &&
    rowSegments.every((segment, index) =>
      segment === ":operationId"
        ? // The path keeps `%2F` undecoded, so `a%2Fb` is one segment here and `a/b` to the route.
          requestSegments[index] !== "" && !requestSegments[index]!.includes("%")
        : segment === requestSegments[index],
    )
  );
}

export function isReadOnlyExempt(
  request: { readonly method: string; readonly path: string },
  box: { readonly mirror: boolean; readonly fenced: boolean },
): boolean {
  return READ_ONLY_EXEMPTIONS.some(
    (row) =>
      row.method === request.method &&
      pathMatches(row.path, request.path) &&
      row.boxes.some((kind) => box[kind]),
  );
}
