import {
  BranchNodeByD3,
  Edge,
  EdgeFromServer,
  GraphNodeType,
  NodeKind,
  TreeNode,
} from "./GraphDataModel";

export const replaceNodeIdWithSolidData = <
  TItemProps,
  TCollectionProps,
>(
  treeNode: TreeNode<TItemProps, TCollectionProps> | undefined,
  solidNodes: GraphNodeType<TItemProps | TCollectionProps>[],
  /** Internal: id -> node lookup shared by the recursion (built on the first call). */
  solidById?: Map<number, GraphNodeType<TItemProps | TCollectionProps>>,
): TreeNode<TItemProps, TCollectionProps> | undefined => {
  if (!treeNode) return;
  // O(1) lookups: the previous per-item `solidNodes.find` made this O(N^2).
  // First node wins on duplicate ids, exactly like `find` did.
  if (!solidById) {
    solidById = new Map();
    for (const node of solidNodes) {
      if (!solidById.has(node.id)) solidById.set(node.id, node);
    }
  }
  const updatedChildren: (
    | TreeNode<TItemProps, TCollectionProps>
    | GraphNodeType<TItemProps>
  )[] = [];

  treeNode.children?.forEach((child) => {
    if (child.typeNumber > NodeKind.Collection) {
      const solidNode = solidById.get(child.id);
      if (solidNode) {
        updatedChildren.push({
          ...solidNode,
          value: child.value,
          typeNumber: child.typeNumber,
        } as TreeNode<TItemProps, TCollectionProps>);
      } else {
        console.error(`Item node ${child.id} not found in all items array`);
      }
    } else if (child.typeNumber === NodeKind.Collection) {
      updatedChildren.push(
        replaceNodeIdWithSolidData(
          child as TreeNode<TItemProps, TCollectionProps>,
          solidNodes,
          solidById,
        ) as TreeNode<TItemProps, TCollectionProps>,
      );
    } else {
      console.error(
        "Error >> unknown child.typeNumber:",
        child.typeNumber,
        "child",
        child,
      );
    }
  });

  return { ...treeNode, children: updatedChildren as TreeNode<TItemProps, TCollectionProps>['children'] };
};

export const replaceEdgeIdWithSolidData = (
  edgesFromServer: EdgeFromServer[],
  solidNodes: BranchNodeByD3<unknown, unknown>[],
) => {
  const throwError = (msg: string) => {
    throw new Error(msg);
  };
  const solidNodesRefsByIndex = solidNodes.reduce(
    (acc: Record<number, BranchNodeByD3<unknown, unknown>>, solidNode) => {
      acc[solidNode.data.id] = solidNode;
      return acc;
    },
    {},
  );

  // An end is an id on fresh data, or a node object once a graph has resolved it:
  // the caller keeps the result, so rebuilding a graph passes it back in.
  const idOf = (end: number | BranchNodeByD3<unknown, unknown>) =>
    typeof end === "number" ? end : end.data.id;

  const edges: Edge[] = [];
  try {
    edgesFromServer.forEach((edgeFromServer) => {
      edges.push({
        id: edgeFromServer.id,
        type: edgeFromServer.type,
        connectionType: edgeFromServer.connectionType,
        source:
          solidNodesRefsByIndex[idOf(edgeFromServer.source)] ||
          throwError("Error: no solid node ID matching edge.source!"),
        target:
          solidNodesRefsByIndex[idOf(edgeFromServer.target)] ||
          throwError("Error: no solid node ID matching edge.target!"),
        value: edgeFromServer.value,
        weight: edgeFromServer.weight,
        // App-defined props (e.g. createdBy) — needed by edge predicates that
        // decide whether this drawn line is visible.
        ...(edgeFromServer.properties && { properties: edgeFromServer.properties }),
      });
    });
  } catch (e) {
    console.error(e);
  }

  return edges;
};
