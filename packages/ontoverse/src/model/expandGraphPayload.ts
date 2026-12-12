import { NodeKind, type EdgeFromServer, type GraphData } from "./GraphDataModel";

/**
 * The compact wire shape of a graph: every node and edge appears exactly once.
 * (The expanded {@link GraphData} repeats them in `itemNodes`, `cloneNodes`,
 * `collectionNodes` and `edgesToSend`, which tripled the JSON size.)
 */
export type CompactGraphData<TItemProps = unknown, TCollectionProps = unknown> =
  Pick<GraphData<TItemProps, TCollectionProps>, "treeNode" | "nodes" | "edges"> &
    Partial<GraphData<TItemProps, TCollectionProps>>;

/**
 * Rebuild the derived arrays the engine and UI read from a compact payload.
 * Any array the server did send is kept as is, so full payloads (older servers,
 * static fixtures) pass through unchanged.
 *
 * Order matches what the demo adapter produced: `nodes` is collections, then
 * items, then clones, so filtering by type reproduces each array exactly.
 */
export function expandGraphPayload<TItemProps = unknown, TCollectionProps = unknown>(
  raw: CompactGraphData<TItemProps, TCollectionProps>,
): GraphData<TItemProps, TCollectionProps> {
  const nodes = raw.nodes ?? [];
  const ofKind = (kind: NodeKind) => nodes.filter((n) => n.typeNumber === kind);
  const edges = raw.edges ?? [];

  return {
    ...raw,
    nodes,
    edges,
    collectionNodes:
      raw.collectionNodes ??
      (ofKind(NodeKind.Collection) as GraphData<TItemProps, TCollectionProps>["collectionNodes"]),
    itemNodes:
      raw.itemNodes ??
      (ofKind(NodeKind.Item) as GraphData<TItemProps, TCollectionProps>["itemNodes"]),
    cloneNodes:
      raw.cloneNodes ??
      (ofKind(NodeKind.Clone) as GraphData<TItemProps, TCollectionProps>["cloneNodes"]),
    // A separate copy: the graph later replaces `edges` entries with node
    // references, while selection/connection code keeps reading the raw ids here.
    edgesToSend:
      raw.edgesToSend ??
      (edges.map((e) => ({ ...e })) as unknown as EdgeFromServer[]),
  };
}
