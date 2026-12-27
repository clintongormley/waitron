export const stagedLocaleLabels: ReadonlyMap<string, { name: string; short: string }> = new Map([
  ["ca-ES", { name: "Català", short: "CA" }],
  ["ca-ES-valencia", { name: "Valencià", short: "VA" }],
  ["gl-ES", { name: "Galego", short: "GL" }],
  ["eu-ES", { name: "Euskara", short: "EU" }],
]);

export function shortLanguageCode(code: string): string {
  return stagedLocaleLabels.get(code)?.short ?? code.split("-")[0]!.toUpperCase();
}
