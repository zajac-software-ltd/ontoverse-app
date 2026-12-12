import { describe, expect, it, vi } from "vitest";
import { replaceNodeIdWithSolidData } from "./replaceIdWithSolidData";
import { NodeKind } from "./GraphDataModel";

// Minimal shapes: the function only reads id / typeNumber / value / children.
const item = (id: number, extra: object = {}) =>
  ({ id, typeNumber: NodeKind.Item, title: `item ${id}`, ...extra }) as never;

describe("replaceNodeIdWithSolidData", () => {
  it("swaps item stubs for the full node data, at any depth, keeping value and typeNumber", () => {
    const tree = {
      id: 1,
      typeNumber: NodeKind.Collection,
      children: [
        {
          id: 2,
          typeNumber: NodeKind.Collection,
          children: [{ id: 10, typeNumber: NodeKind.Item, value: 30 }],
        },
        { id: 11, typeNumber: NodeKind.Clone, value: 10 },
      ],
    } as never;
    const solid = [item(10, { abstract: "A" }), item(11, { abstract: "B" })];

    const out = replaceNodeIdWithSolidData(tree, solid) as any;

    expect(out.children[0].children[0]).toMatchObject({
      id: 10,
      title: "item 10",
      abstract: "A",
      value: 30,
      typeNumber: NodeKind.Item,
    });
    expect(out.children[1]).toMatchObject({
      id: 11,
      abstract: "B",
      value: 10,
      typeNumber: NodeKind.Clone, // the stub's type wins over the solid node's
    });
  });

  it("uses the first node when ids are duplicated (same as Array.find)", () => {
    const tree = {
      id: 1,
      typeNumber: NodeKind.Collection,
      children: [{ id: 10, typeNumber: NodeKind.Item, value: 1 }],
    } as never;
    const out = replaceNodeIdWithSolidData(tree, [
      item(10, { abstract: "first" }),
      item(10, { abstract: "second" }),
    ]) as any;
    expect(out.children[0].abstract).toBe("first");
  });

  it("drops a stub whose node is missing and reports it", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const tree = {
      id: 1,
      typeNumber: NodeKind.Collection,
      children: [{ id: 99, typeNumber: NodeKind.Item, value: 1 }],
    } as never;
    const out = replaceNodeIdWithSolidData(tree, []) as any;
    expect(out.children).toEqual([]);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it("returns undefined for an undefined tree", () => {
    expect(replaceNodeIdWithSolidData(undefined, [])).toBeUndefined();
  });
});
