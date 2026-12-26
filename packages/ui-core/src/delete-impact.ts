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
