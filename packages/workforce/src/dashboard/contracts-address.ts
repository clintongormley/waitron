export const contractsHref = "/contracts";
export function ruleProfileHref(profileId: string) {
  return `${contractsHref}/view/profiles/profile/${encodeURIComponent(profileId)}`;
}
