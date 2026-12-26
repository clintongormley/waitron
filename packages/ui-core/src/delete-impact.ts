/** `DeleteImpact` as `@waitron/shared` declares it, written again because the published package's
 * declarations cannot name a workspace package. `delete-impact.test.ts` keeps the two alike. */
export type DeleteTarget = { id: string; name: string; deleted?: boolean };
export type DeleteImpactItem = { key: string; count: number; targets: DeleteTarget[] };
export type DeleteImpactRefusal = {
  code: string;
  params: Record<string, string | number>;
  targets: DeleteTarget[];
};
export type DeleteImpact = {
  target: DeleteTarget;
  refusals: DeleteImpactRefusal[];
  ends: DeleteImpactItem[];
  removes: DeleteImpactItem[];
};
