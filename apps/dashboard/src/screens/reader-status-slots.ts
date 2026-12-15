// Two status reads can wait on the card provider; keep other browser connections
// available, including in browsers without Web Locks.
let statusSlotsFree = 2;
const statusSlotWaiters: (() => void)[] = [];

async function takeLocalStatusSlot(): Promise<void> {
  if (statusSlotsFree > 0) {
    statusSlotsFree--;
    return;
  }
  await new Promise<void>((resolve) => statusSlotWaiters.push(resolve));
}

function releaseLocalStatusSlot(): void {
  const next = statusSlotWaiters.shift();
  if (next) next();
  else statusSlotsFree++;
}

// Each lock is one place. A document that closes releases its held Web Lock even if its read hangs.
export async function takeStatusSlot(): Promise<() => void> {
  await takeLocalStatusSlot();
  if (!navigator.locks) return releaseLocalStatusSlot;

  try {
    const releaseWebSlot = await new Promise<() => void>((resolve, reject) => {
      const controllers = [new AbortController(), new AbortController()];
      let acquired = false;
      controllers.forEach((controller, index) => {
        void navigator.locks
          .request(`waitron.reader-status.${index}`, { signal: controller.signal }, async () => {
            if (acquired) return;
            acquired = true;
            for (const other of controllers) if (other !== controller) other.abort();
            await new Promise<void>((release) => resolve(release));
          })
          .catch((error: unknown) => {
            if (controller.signal.aborted || acquired) return;
            acquired = true;
            for (const other of controllers) if (other !== controller) other.abort();
            reject(error);
          });
      });
    });
    return () => {
      releaseWebSlot();
      releaseLocalStatusSlot();
    };
  } catch {
    return releaseLocalStatusSlot;
  }
}
