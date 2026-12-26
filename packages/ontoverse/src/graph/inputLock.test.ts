import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInputLock } from "./inputLock";

describe("createInputLock", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (run: () => void) => setTimeout(run, 16));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("blocks until painted, and drops input made while blocked", () => {
    const lock = createInputLock();
    expect(lock.blocks({ timeStamp: performance.now() })).toBe(false);

    lock.lockUntilPainted();
    const queued = { timeStamp: performance.now() };
    expect(lock.blocks(queued)).toBe(true);

    vi.advanceTimersByTime(50);
    expect(lock.blocks(queued)).toBe(true);
    expect(lock.blocks({ timeStamp: performance.now() })).toBe(false);
  });
});
