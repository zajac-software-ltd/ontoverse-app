import { describe, expect, it } from "vitest";
import { NodeKind, type BranchNodeByD3 } from "@/model/GraphDataModel";
import { useZoomStore } from "@/model/store/zoomStore";
import {
  getCloneRadius,
  isNodeCircleLargeEnough,
  setItemSpotSizes,
} from "./HierarchyUtils";

const item = (r: number) =>
  ({ r, data: { typeNumber: NodeKind.Item } }) as unknown as BranchNodeByD3;

/** The radius on screen at a zoom level. */
const screenRadius = (d: BranchNodeByD3, zoomLevel: number) => {
  useZoomStore.setState({ zoomLevel });
  return getCloneRadius(d) * zoomLevel;
};

describe("item spot size", () => {
  it("is visible when zoomed into a large dataset, keeping proportions", () => {
    const [small, big] = [item(1.2), item(2.4)];
    setItemSpotSizes([small, big]);
    expect(screenRadius(small, 40)).toBeCloseTo(4);
    expect(screenRadius(big, 40)).toBeCloseTo(8);
  });

  it("is no wider than its circle in the layout", () => {
    const small = item(1);
    setItemSpotSizes([small]);
    expect(screenRadius(small, 2)).toBeCloseTo(2);
  });

  it("is left alone where the layout already makes it larger", () => {
    const large = item(40);
    setItemSpotSizes([large]);
    expect(screenRadius(large, 1)).toBeCloseTo(10);
  });

  it("shows no items zoomed out if some are too small for that", () => {
    const [small, big] = [item(1.2), item(40)];
    setItemSpotSizes([small, big]);
    useZoomStore.setState({ zoomLevel: 0.3 });
    expect(isNodeCircleLargeEnough(big)).toBe(false);
  });

  it("shows items zoomed out if all of them are large enough", () => {
    const [medium, big] = [item(12), item(40)];
    setItemSpotSizes([medium, big]);
    useZoomStore.setState({ zoomLevel: 0.3 });
    expect(isNodeCircleLargeEnough(medium)).toBe(true);
    expect(isNodeCircleLargeEnough(big)).toBe(true);
  });

  it("always shows a selected item", () => {
    const small = item(1.2);
    setItemSpotSizes([small]);
    small.selected = true;
    useZoomStore.setState({ zoomLevel: 0.3 });
    expect(isNodeCircleLargeEnough(small)).toBe(true);
  });

  it("does not make hidden items show when zoomed out", () => {
    const small = item(1.2);
    setItemSpotSizes([small]);
    useZoomStore.setState({ zoomLevel: 3 });
    expect(isNodeCircleLargeEnough(small)).toBe(false);
  });
});
