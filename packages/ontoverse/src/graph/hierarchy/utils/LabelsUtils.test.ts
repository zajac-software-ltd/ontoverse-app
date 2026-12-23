import { describe, expect, it } from "vitest";
import { findCollidingLabels, type LabelBox } from "./LabelsUtils";

const box = (left: number, top: number, width: number, length: number): LabelBox => ({
  left,
  top,
  right: left + width,
  bottom: top + 20,
  length,
});

describe("findCollidingLabels", () => {
  it("hides the longer of two overlapping labels", () => {
    expect(findCollidingLabels([box(0, 0, 50, 9), box(10, 5, 50, 3)])).toEqual([0]);
  });

  it("hides the later of two equally long labels", () => {
    expect(findCollidingLabels([box(0, 0, 50, 3), box(10, 5, 50, 3)])).toEqual([1]);
  });

  it("finds an overlap far along a label wider than a grid cell", () => {
    expect(findCollidingLabels([box(0, 0, 600, 40), box(550, 0, 30, 3)])).toEqual([0]);
  });

  it("leaves no overlaps and hides nothing needlessly", () => {
    let seed = 1;
    const random = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
    const boxes = Array.from({ length: 800 }, () =>
      box(random(1600) - 100, random(900) - 100, 20 + random(300), random(40)),
    );
    const hidden = new Set(findCollidingLabels(boxes));
    const overlap = (a: LabelBox, b: LabelBox) =>
      !(b.left > a.right || b.right < a.left || b.top > a.bottom || b.bottom < a.top);
    const kept = boxes.filter((_, i) => !hidden.has(i));

    expect(kept.some((a, i) => kept.slice(i + 1).some((b) => overlap(a, b)))).toBe(false);
    expect([...hidden].every((i) => kept.some((k) => overlap(k, boxes[i])))).toBe(true);
  });
});
