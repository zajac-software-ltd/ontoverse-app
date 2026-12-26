import {
  BranchNodeByD3,
  Edge,
  EdgeFromServer,
  GraphNodeType,
  NodeKind,
  TreeNode,
} from "./GraphDataModel";

const fillTreeNode = <
  TItemProps,
  TCollectionProps,
>(
  treeNode: TreeNode<TItemProps, TCollectionProps>,
  solidNodesById: Map<number, GraphNodeType<TItemProps | TCollectionProps>>,
): TreeNode<TItemProps, TCollectionProps> => {
  const updatedChildren: (
    | TreeNode<TItemProps, TCollectionProps>
    | GraphNodeType<TItemProps>
  )[] = [];

  treeNode.children?.forEach((child) => {
    if (child.typeNumber > NodeKind.Collection) {
      const solidNode = solidNodesById.get(child.id);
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
        fillTreeNode(
          child as TreeNode<TItemProps, TCollectionProps>,
          solidNodesById,
        ),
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

export const replaceNodeIdWithSolidData = <
  TItemProps,
  TCollectionProps,
>(
  treeNode: TreeNode<TItemProps, TCollectionProps> | undefined,
  solidNodes: GraphNodeType<TItemProps | TCollectionProps>[],
): TreeNode<TItemProps, TCollectionProps> | undefined => {
  if (!treeNode) return;
  // Looked up by id: searching the array for each item is far too slow for a
  // large graph. The first node wins where an id repeats.
  const solidNodesById = new Map<number, GraphNodeType<TItemProps | TCollectionProps>>();
  for (const node of solidNodes) {
    if (!solidNodesById.has(node.id)) solidNodesById.set(node.id, node);
  }
  return fillTreeNode(treeNode, solidNodesById);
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

  const edges: Edge[] = [];
  try {
    edgesFromServer.forEach((edgeFromServer) => {
      edges.push({
        id: edgeFromServer.id,
        type: edgeFromServer.type,
        connectionType: edgeFromServer.connectionType,
        source:
          solidNodesRefsByIndex[edgeFromServer.source as number] ||
          throwError("Error: no solid node ID matching edge.source!"),
        target:
          solidNodesRefsByIndex[edgeFromServer.target as number] ||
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
