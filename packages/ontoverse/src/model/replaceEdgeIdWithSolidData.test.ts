import { describe, expect, it } from "vitest";
import { EdgeKind, type BranchNodeByD3, type EdgeFromServer } from "./GraphDataModel";
import { replaceEdgeIdWithSolidData } from "./replaceIdWithSolidData";

const nodes = () => [1, 2].map((id) => ({ data: { id } }) as unknown as BranchNodeByD3);
const edges: EdgeFromServer[] = [
  { id: 5, type: EdgeKind.CUSTOM_CONNECTION, source: 1, target: 2, value: 1, weight: 1 },
];

describe("replaceEdgeIdWithSolidData", () => {
  // The graph writes the result back onto graphData, so a rebuild feeds it its own output.
  it("re-attaches already resolved edges to the new graph's nodes", () => {
    const first = replaceEdgeIdWithSolidData(edges, nodes());
    const rebuilt = nodes();
    const second = replaceEdgeIdWithSolidData(first as unknown as EdgeFromServer[], rebuilt);
    expect(second).toHaveLength(1);
    expect(second[0]!.source).toBe(rebuilt[0]);
    expect(second[0]!.target).toBe(rebuilt[1]);
  });
});
