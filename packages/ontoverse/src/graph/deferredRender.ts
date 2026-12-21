/**
 * One pending deferred render per graph container (e.g. the contour overlay).
 *
 * A timer scheduled while building a graph can fire after the graph was torn
 * down (view switch, unmount), when its SVG groups no longer exist. Scheduling
 * replaces any earlier timer for the container, and teardown cancels it.
 */
const pending = new Map<string, ReturnType<typeof setTimeout>>();

export function scheduleDeferredRender(
  containerId: string,
  run: () => void,
  delayMs: number,
): void {
  cancelDeferredRender(containerId);
  pending.set(
    containerId,
    setTimeout(() => {
      pending.delete(containerId);
      run();
    }, delayMs),
  );
}

export function cancelDeferredRender(containerId: string): void {
  const timer = pending.get(containerId);
  if (timer !== undefined) clearTimeout(timer);
  pending.delete(containerId);
}
