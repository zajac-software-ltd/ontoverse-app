import { describe, expect, it } from "vitest";
import { createOccupancy, placeLabels, type LabelCandidate, type LabelMemory } from "./labelPlacement";

const item = (id: number, x: number, y: number): LabelCandidate => ({
  id, text: `#${id}`, x, y, r: 4, width: 40, height: 12, fontSize: 10, group: false,
});

const overlaps = (a: { left: number; top: number; width: number; height: number }, b: typeof a) =>
  a.left < b.left + b.width && a.left + a.width > b.left && a.top < b.top + b.height && a.top + a.height > b.top;

describe("placeLabels", () => {
  it("never returns overlapping labels", () => {
    const candidates = Array.from({ length: 500 }, (_, i) => item(i, (i * 37) % 400, (i * 91) % 300));
    const placed = placeLabels(candidates, new Map(), createOccupancy(400, 300));
    expect(placed.length).toBeGreaterThan(10);
    placed.forEach((a, i) => placed.slice(i + 1).forEach((b) => expect(overlaps(a, b)).toBe(false)));
  });

  it("moves a label to another side when its first slot is taken", () => {
    const [first, second] = placeLabels([item(1, 100, 100), item(2, 105, 100)], new Map(), createOccupancy(400, 300));
    expect(first!.top).toBeLessThan(100);
    expect(second!.top).toBeGreaterThan(100);
  });

  it("keeps a previously shown label ahead of a new one", () => {
    const memory: LabelMemory = new Map([[2, 0]]);
    const placed = placeLabels([item(1, 100, 100), item(2, 100, 100)], memory, createOccupancy(400, 300));
    expect(placed[0]!.id).toBe(2);
    expect(memory.get(2)).toBe(0);
  });
});
