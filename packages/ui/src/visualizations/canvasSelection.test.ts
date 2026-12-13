import { describe, expect, it } from "vitest";
import { fitTransform, focusBox, hitTest, selectionMarks, type CanvasSelection } from "./canvasSelection";
import { createScene, type SceneNode } from "./graphScene";

// Item 7 sits in both collections.
const tree: SceneNode = {
  id: 1,
  typeNumber: 1,
  children: [
    { id: 2, typeNumber: 1, children: [{ id: 10, typeNumber: 2, value: 10, props: { itemID: 7 } }] },
    {
      id: 3,
      typeNumber: 1,
      children: [
        { id: 11, typeNumber: 2, value: 10, props: { itemID: 7 } },
        { id: 12, typeNumber: 2, value: 10 },
      ],
    },
  ],
};
const scene = createScene(tree);
const select = (patch: Partial<CanvasSelection>): CanvasSelection => ({
  itemIds: [],
  collectionIds: [],
  selectionSource: "graph",
  ...patch,
});

describe("hitTest", () => {
  const item = scene.items[2]!;
  const group = scene.groups.find((g) => g.nodeId === 3)!;

  it("finds an item by its on-screen dot, then the collection around it", () => {
    expect(hitTest(scene, item.x, item.y, 1)).toBe(item);
    expect(hitTest(scene, item.x + item.r * 0.9, item.y, 1)).toBe(group);
  });

  it("finds nothing outside every circle, or a hidden item when collections are off", () => {
    expect(hitTest(scene, -100, -100, 1)).toBeUndefined();
    expect(hitTest(scene, item.x, item.y, 1, { minItemRadiusPx: 1e9, groups: false })).toBeUndefined();
  });
});

describe("selection", () => {
  it("outlines every copy of a selected item", () => {
    expect(selectionMarks(scene, select({ itemIds: [7] })).map((m) => m.circle.nodeId)).toEqual([10, 11]);
  });

  it("moves the camera for list picks but not for graph clicks", () => {
    const picked = { itemIds: [7], lastSelected: { kind: "item", itemId: 7 } };
    expect(focusBox(scene, select(picked))).toBeNull();
    expect(focusBox(scene, select({ ...picked, selectionSource: "filter" }))).not.toBeNull();
  });

  it("frames a selected collection clear of the sidebar", () => {
    const box = focusBox(scene, select({ lastSelected: { kind: "collection", collectionId: 2 } }))!;
    const { k, x } = fitTransform(box, 1440, 864);
    expect(k * box.x0 + x).toBeGreaterThanOrEqual(0);
    expect(k * box.x1 + x).toBeLessThanOrEqual(1000 + 1e-6);
  });
});
