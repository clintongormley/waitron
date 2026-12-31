export type DeleteTarget = {
  id: string;
  name: string;
  deleted?: boolean;
  booking?: { date: string; time: string };
};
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
