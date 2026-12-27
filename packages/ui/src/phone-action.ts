/** Only the box Dashboard handles this event. The offline saver needs no dialog code. */
export function divertToPhone(destination?: string): boolean {
  return !document.dispatchEvent(
    new CustomEvent("wt-open-on-phone", { cancelable: true, detail: destination }),
  );
}
