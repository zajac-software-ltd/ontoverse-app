import { EdgeKind } from "@ontoverse/core";
import { describe, expect, it } from "vitest";
import {
  cloneLinks,
  isSelectedConnection,
  lineEnds,
  resolveEdges,
  visibleConnections,
  type ConnectionFilter,
} from "./canvasConnections";
import { createScene, type SceneNode } from "./graphScene";

const item = (id: number, itemID?: number) => ({ id, typeNumber: 2, value: 10, props: { itemID } });
const scene = createScene({
  id: 1,
  typeNumber: 1,
  children: [
    { id: 2, typeNumber: 1, children: [item(10, 7), item(11, 7), item(12, 7), item(13)] },
  ],
});
const custom = (source: number, target: number) => ({
  type: EdgeKind.CUSTOM_CONNECTION,
  connectionType: "LINK",
  source,
  target,
});
const filter: ConnectionFilter = {
  showAll: true,
  connectedNodeIds: new Set(),
  connectionTypes: [],
  edgePredicate: null,
};

describe("connections", () => {
  it("resolves ids and node objects, dropping edges with a missing end", () => {
    const edges = resolveEdges(scene, [
      custom(10, 13),
      { ...custom(0, 0), source: { data: { id: 11 } }, target: { data: { id: 13 } } },
      custom(10, 99),
    ]);
    expect(edges.map((e) => [e.source.data.id, e.target.data.id])).toEqual([[10, 13], [11, 13]]);
  });

  it("draws a two-way pair once and lets either direction select it", () => {
    const [line, ...rest] = visibleConnections(resolveEdges(scene, [custom(10, 13), custom(13, 10)]), filter);
    expect(rest).toHaveLength(0);
    expect(line!.bidirectional).toBe(true);
    expect(isSelectedConnection(line!, { connectionType: "LINK", sourceId: 13, targetId: 10 })).toBe(true);
  });

  it("hides connections whose type is filtered out", () => {
    const edges = resolveEdges(scene, [custom(10, 13)]);
    expect(visibleConnections(edges, { ...filter, connectionTypes: ["OTHER"] })).toHaveLength(0);
  });

  it("links copies from the clicked one, or all pairs for a list pick", () => {
    const selection = {
      itemIds: [7],
      collectionIds: [],
      lastSelected: { kind: "item", itemId: 7, originNodeId: 11 },
      selectionSource: "graph",
    };
    expect(cloneLinks(scene, selection).map((e) => e.target.data.id)).toEqual([11, 11]);
    expect(cloneLinks(scene, { ...selection, selectionSource: "filter" })).toHaveLength(3);
  });

  it("ends lines on the drawn outline of each item", () => {
    const [edge] = resolveEdges(scene, [custom(10, 13)]);
    const { x1, y1 } = lineEnds(edge!, 2, true);
    const from = edge!.source.circle;
    expect(Math.hypot(x1 - from.x, y1 - from.y)).toBeCloseTo((from.r * 0.25) / 2);
  });
});
