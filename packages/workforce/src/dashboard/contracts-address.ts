export const contractsHref = "/contracts";
export function ruleProfileHref(profileId: string) {
  return `${contractsHref}/view/profiles/profile/${encodeURIComponent(profileId)}`;
}
export function contractHref(personId: string) {
  return `${contractsHref}/person/${encodeURIComponent(personId)}`;
}
