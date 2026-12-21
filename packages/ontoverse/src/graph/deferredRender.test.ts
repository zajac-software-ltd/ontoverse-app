import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cancelDeferredRender, scheduleDeferredRender } from "./deferredRender";

describe("deferredRender", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("runs after the delay", () => {
    const run = vi.fn();
    scheduleDeferredRender("a", run, 5000);
    vi.advanceTimersByTime(4999);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("does not run once cancelled (graph torn down before the timer fires)", () => {
    const run = vi.fn();
    scheduleDeferredRender("a", run, 5000);
    cancelDeferredRender("a");
    vi.advanceTimersByTime(10000);
    expect(run).not.toHaveBeenCalled();
  });

  it("a newer schedule for the same container replaces the older one", () => {
    const first = vi.fn();
    const second = vi.fn();
    scheduleDeferredRender("a", first, 5000);
    scheduleDeferredRender("a", second, 5000);
    vi.advanceTimersByTime(5000);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("containers are independent", () => {
    const a = vi.fn();
    const b = vi.fn();
    scheduleDeferredRender("a", a, 100);
    scheduleDeferredRender("b", b, 100);
    cancelDeferredRender("a");
    vi.advanceTimersByTime(100);
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);
  });

  it("cancelling with nothing pending is harmless", () => {
    expect(() => cancelDeferredRender("none")).not.toThrow();
  });
});
