import { hierarchy, pack } from "d3";
import { describe, expect, it } from "vitest";
import { computeContours } from "./contours";
import { createScene, type SceneNode } from "./graphScene";

const tree: SceneNode = {
  typeNumber: 1,
  graphLevel: 0,
  children: [
    {
      typeNumber: 1,
      graphLevel: 1,
      title: "Hospital",
      collectionLeaf: true,
      children: [
        { typeNumber: 2, value: 10, label: "First" },
        { typeNumber: 3, value: 40, titleInLines: ["Second"] },
      ],
    },
    { typeNumber: 1, graphLevel: 1, title: "Empty", children: [] },
  ],
};

describe("createScene", () => {
  it("places nodes exactly where the SVG graph's pack does", () => {
    const root = hierarchy(tree).sum((d) => (d.value ?? 0) * 10);
    const expected = pack<SceneNode>().size([3840, 2160])(root).descendants();
    const scene = createScene(tree);
    expect(scene.contourPoints.map(({ x, y, r }) => [x, y, r])).toEqual(expected.map((d) => [d.x, d.y, d.r]));
  });

  it("separates collections from items and leaves out the root", () => {
    const { groups, items } = createScene(tree);
    expect(groups.map((g) => g.label)).toEqual(["Hospital", "Empty"]);
    expect(items.map((i) => i.label)).toEqual(["First", "Second"]);
    expect(items[1]!.r).toBeGreaterThan(items[0]!.r);
  });
});

describe("computeContours", () => {
  const settings = { bandwidth: 30, thresholds: 20, step: 10, keyColors: ["#000000", "#808080", "#ffffff"] };

  it("returns coloured bands covering the nodes", () => {
    const contours = computeContours(createScene(tree).contourPoints, settings)!;
    expect(contours.bands.length).toBeGreaterThan(3);
    for (const band of contours.bands) {
      expect(band.path.startsWith("M")).toBe(true);
      expect(band.fill).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("copes with no collections to fill and with no points", () => {
    expect(computeContours([{ x: 0, y: 0, r: 1, fill: false }], settings)).not.toBeNull();
    expect(computeContours([], settings)).toBeNull();
  });
});
