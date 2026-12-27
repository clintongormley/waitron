// Display choices only. A browser can claim any name.
export function isBoxBrowser(): boolean {
  return navigator.userAgent === "WaitronBox";
}
