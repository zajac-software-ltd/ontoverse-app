/**
 * Ignores zoom and pan input while the graph is being redrawn.
 *
 * The redraw blocks the main thread, so input made meanwhile is not lost: it
 * queues up and arrives afterwards. It is recognised by its timestamp and
 * dropped, so the view does not jump once the redraw is done.
 */
export function createInputLock() {
  let latest = 0;
  let locked = false;
  let releasedAt = 0;

  return {
    /** Lock now; unlock once the next frame has been painted. */
    lockUntilPainted(): void {
      const mine = ++latest;
      locked = true;
      // rAF runs before the paint, the timeout after it.
      requestAnimationFrame(() =>
        setTimeout(() => {
          if (mine !== latest) return;
          locked = false;
          releasedAt = performance.now();
        }),
      );
    },
    blocks(event: { timeStamp: number }): boolean {
      return locked || event.timeStamp < releasedAt;
    },
  };
}
