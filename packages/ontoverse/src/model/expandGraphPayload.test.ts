import { describe, expect, it } from "vitest";
import { expandGraphPayload } from "./expandGraphPayload";
import { NodeKind } from "./GraphDataModel";

const node = (id: number, typeNumber: NodeKind) => ({ id, typeNumber }) as never;

describe("expandGraphPayload", () => {
  const nodes = [
    node(1, NodeKind.Collection),
    node(2, NodeKind.Collection),
    node(10, NodeKind.Item),
    node(11, NodeKind.Item),
    node(20, NodeKind.Clone),
  ];
  const edges = [{ id: 5, type: 0, source: 10, target: 1, value: 1, weight: 1 }] as never[];

  it("rebuilds the derived arrays from nodes/edges, preserving order", () => {
    const out = expandGraphPayload({ treeNode: undefined, nodes, edges });
    expect(out.collectionNodes.map((n) => n.id)).toEqual([1, 2]);
    expect(out.itemNodes.map((n) => n.id)).toEqual([10, 11]);
    expect(out.cloneNodes.map((n) => n.id)).toEqual([20]);
    expect(out.edgesToSend).toEqual(edges);
  });

  it("gives edgesToSend its own copies of the edges", () => {
    const out = expandGraphPayload({ treeNode: undefined, nodes, edges });
    expect(out.edgesToSend[0]).not.toBe(edges[0]);
    (out.edges[0] as unknown as { source: unknown }).source = { replaced: true };
    expect((out.edgesToSend[0] as unknown as { source: unknown }).source).toBe(10);
  });

  it("keeps arrays that the server already sent (full payloads pass through)", () => {
    const sentItems = [node(99, NodeKind.Item)];
    const out = expandGraphPayload({
      treeNode: undefined,
      nodes,
      edges,
      itemNodes: sentItems,
      edgesToSend: [],
    });
    expect(out.itemNodes).toBe(sentItems);
    expect(out.edgesToSend).toEqual([]);
    expect(out.collectionNodes.map((n) => n.id)).toEqual([1, 2]); // still derived
  });

  it("tolerates missing nodes/edges", () => {
    const out = expandGraphPayload({ treeNode: undefined } as never);
    expect(out.nodes).toEqual([]);
    expect(out.edgesToSend).toEqual([]);
  });
});
