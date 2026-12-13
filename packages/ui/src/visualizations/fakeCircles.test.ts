import { describe, expect, it } from "vitest";
import { createFakeScene, WORLD_SIZE } from "./fakeCircles";

describe("createFakeScene", () => {
  it("creates exactly the requested number of items inside the world", () => {
    const { items } = createFakeScene(1000);
    expect(items).toHaveLength(1000);
    for (const { x, y, r } of items) {
      expect(x - r).toBeGreaterThanOrEqual(0);
      expect(y + r).toBeLessThanOrEqual(WORLD_SIZE);
    }
  });

  it("is deterministic", () => {
    expect(createFakeScene(200)).toEqual(createFakeScene(200));
  });
});
