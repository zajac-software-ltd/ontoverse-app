import { describe, expect, it } from "vitest";
import { previewCssTransform } from "./rasterZoom";

describe("previewCssTransform", () => {
  it("is the identity when nothing has moved", () => {
    const t = { x: 10, y: 20, k: 2 };
    expect(previewCssTransform(t, t)).toBe("translate(0px, 0px) scale(1)");
  });

  it("maps a painted point to where the live transform puts it", () => {
    const drawn = { x: 100, y: 50, k: 2 };
    const live = { x: 40, y: -30, k: 6 };
    // Layout point (5, 7) is painted at (110, 64) and belongs at (70, 12).
    expect(previewCssTransform(drawn, live)).toBe(
      "translate(-260px, -180px) scale(3)",
    );
    expect([-260 + 3 * 110, -180 + 3 * 64]).toEqual([70, 12]);
  });
});
