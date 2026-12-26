import { describe, expect, it } from "vitest";
import {
  EdgeKind,
  NodeKind,
  type BranchNodeByD3,
  type EdgeFromServer,
  type GraphNodeType,
  type TreeNode,
} from "./GraphDataModel";
import {
  replaceEdgeIdWithSolidData,
  replaceNodeIdWithSolidData,
} from "./replaceIdWithSolidData";

const node = (id: number) => ({ data: { id } }) as unknown as BranchNodeByD3<unknown, unknown>;
const base: EdgeFromServer = {
  id: 1,
  type: EdgeKind.CUSTOM_CONNECTION,
  connectionType: "X",
  source: 1,
  target: 2,
  value: 1,
  weight: 1,
};

describe("replaceEdgeIdWithSolidData", () => {
  it("keeps app-defined properties on the D3 edge", () => {
    const [edge] = replaceEdgeIdWithSolidData(
      [{ ...base, properties: { createdBy: "u-1" } }],
      [node(1), node(2)],
    );
    expect(edge?.properties).toEqual({ createdBy: "u-1" });
  });

  it("adds no properties key when the server edge has none", () => {
    const [edge] = replaceEdgeIdWithSolidData([base], [node(1), node(2)]);
    expect(edge && "properties" in edge).toBe(false);
  });
});

const solid = (id: number, title: string) =>
  ({ id, title, typeNumber: NodeKind.Item }) as unknown as GraphNodeType<unknown>;
const stub = (id: number, value: number) => ({ id, value, typeNumber: NodeKind.Item });
const collection = (id: number, children: unknown[]) =>
  ({ id, typeNumber: NodeKind.Collection, children }) as unknown as TreeNode<unknown, unknown>;

describe("replaceNodeIdWithSolidData", () => {
  it("fills in the items at every depth, keeping their values", () => {
    const tree = collection(1, [collection(2, [stub(10, 30)]), stub(11, 10)]);
    const result = replaceNodeIdWithSolidData(tree, [
      solid(10, "first"),
      solid(11, "second"),
      solid(10, "repeated id"),
    ]);
    expect(result).toMatchObject({
      children: [
        { id: 2, children: [{ id: 10, title: "first", value: 30 }] },
        { id: 11, title: "second", value: 10 },
      ],
    });
  });
});
