import { describe, expect, it } from "vitest";
import {
  createWheelGate,
  getZoomSnapLevels,
  nextZoomLevel,
  type ZoomNode,
} from "./zoomSnap";

describe("nextZoomLevel", () => {
  const levels = [0.25, 40];

  it("jumps to the other level", () => {
    expect(nextZoomLevel(levels, 0.25, 1)).toBe(40);
    expect(nextZoomLevel(levels, 40, -1)).toBe(0.25);
  });

  it("has nowhere to go past the last level", () => {
    expect(nextZoomLevel(levels, 40, 1)).toBeUndefined();
    expect(nextZoomLevel(levels, 0.25, -1)).toBeUndefined();
    expect(nextZoomLevel(levels, 39.9, 1)).toBeUndefined();
  });

  it("works from a scale between levels", () => {
    expect(nextZoomLevel(levels, 1.7, 1)).toBe(40);
    expect(nextZoomLevel(levels, 1.7, -1)).toBe(0.25);
  });

  it("takes the nearest of several levels", () => {
    expect(nextZoomLevel([1, 2, 4, 8], 2, 1)).toBe(4);
    expect(nextZoomLevel([1, 2, 4, 8], 4, -1)).toBe(2);
  });
});

describe("getZoomSnapLevels", () => {
  /** A circle of this radius fills the view at this scale. */
  const fitRadius = (r: number) => 500 / r;
  const collection = (depth: number, r: number, weight = 1): ZoomNode => ({
    depth,
    r,
    isCollection: true,
    hasChildren: true,
    weight,
  });
  const item = (r: number): ZoomNode => ({
    depth: 9,
    r,
    isCollection: false,
    hasChildren: false,
    weight: 1,
  });
  const levelsOf = (
    nodes: ZoomNode[],
    limits: [number, number] = [0.25, 40],
    fitScale = 0.5,
  ) => getZoomSnapLevels(nodes, fitScale, fitRadius, limits);
  const close = (levels: number[]) =>
    levels.map((level) => expect.closeTo(level, 1));

  it("has a level for the whole graph, each depth and the items", () => {
    const nodes = [
      collection(0, 1000),
      collection(1, 500),
      collection(2, 100),
      item(5),
    ];
    // The step from 1 to 5 is wide, so it is split.
    expect(levelsOf(nodes)).toEqual(close([0.5, 1, 2.24, 5, 10]));
  });

  it("frames the typical collection of a depth", () => {
    const nodes = [1000, 100, 100, 100, 1].map((r) => collection(1, r));
    expect(levelsOf(nodes)).toEqual(close([0.5, 1.58, 5]));
  });

  it("is not led by many collections that hold little", () => {
    const nodes = [collection(1, 100, 900)];
    for (let i = 0; i < 50; i++) nodes.push(collection(1, 5, 1));
    expect(levelsOf(nodes)).toEqual(close([0.5, 1.58, 5]));
  });

  it("splits wide steps", () => {
    const nodes = [collection(1, 250), collection(2, 12.5)];
    // 0.5, 2, 40: the 20 times step is split into three equal ones.
    expect(levelsOf(nodes)).toEqual(close([0.5, 2, 5.43, 14.74, 40]));
  });

  it("keeps a level that is beyond the zoom limit at the limit", () => {
    expect(levelsOf([collection(1, 5)], [0.25, 40], 10)).toEqual([10, 40]);
  });

  it("merges levels that are close together, keeping the deeper", () => {
    const nodes = [collection(1, 100), collection(2, 80), item(100)];
    expect(levelsOf(nodes)).toEqual(close([0.5, 1.77, 6.25]));
    // Hardly closer than the whole graph: no step of its own.
    expect(levelsOf([collection(1, 900), collection(2, 100)])).toEqual(
      close([0.5, 1.58, 5]),
    );
  });

  it("has as many levels as the data calls for", () => {
    const nodes = Array.from({ length: 8 }, (_, i) =>
      collection(i + 1, 500 / 2 ** i),
    );
    expect(levelsOf(nodes, [0.25, 400])).toEqual([
      0.5, 1, 2, 4, 8, 16, 32, 64, 128,
    ]);
  });

  it("stays within the zoom limits", () => {
    const levels = levelsOf([collection(1, 100), collection(2, 1)]);
    expect(levels[levels.length - 1]).toBe(40);
    expect(levelsOf([collection(1, 100)], [1, 40])[0]).toBe(1);
  });

  it("can always be zoomed", () => {
    expect(levelsOf([item(500)])).toEqual([0.5, 1.5]);
  });
});

describe("createWheelGate", () => {
  it("lets one event through per scroll movement", () => {
    const gate = createWheelGate(200);
    expect(gate(1, 0)).toBe(true);
    expect(gate(1, 100)).toBe(false);
    expect(gate(1, 250)).toBe(false);
    expect(gate(1, 500)).toBe(true);
  });

  it("lets a change of direction through at once", () => {
    const gate = createWheelGate(200);
    expect(gate(1, 0)).toBe(true);
    expect(gate(-1, 50)).toBe(true);
  });
});
