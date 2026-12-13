import {
  EdgeKind,
  collapseBidirectionalConnections,
  isCustomConnectionEdgeVisible,
  type ConnectionEdgePredicate,
  type Edge,
} from "@ontoverse/core";
import { ITEM_SCREEN_RADIUS_SCALE, type CanvasSelection } from "./canvasSelection";
import type { Scene, SceneCircle } from "./graphScene";

/** An edge as graph data holds it: ids, or (once the SVG graph ran) node objects. */
export interface SourceEdge {
  type: EdgeKind;
  connectionType?: string;
  source: number | { data: { id: number } };
  target: number | { data: { id: number } };
  properties?: Record<string, unknown>;
  pending?: boolean;
}

export interface CanvasEdge {
  type: EdgeKind;
  connectionType?: string;
  source: { data: { id: number }; circle: SceneCircle };
  target: { data: { id: number }; circle: SceneCircle };
  properties?: Record<string, unknown>;
  pending?: boolean;
  bidirectional?: boolean;
}

/** core's edge helpers only read the fields CanvasEdge has. */
export const asEdge = (edge: CanvasEdge) => edge as unknown as Edge;

const idOf = (end: SourceEdge["source"]) => (typeof end === "number" ? end : end.data.id);

/** Attaches each edge to its two circles; edges with a missing end are dropped. */
export function resolveEdges(scene: Scene, edges: readonly SourceEdge[]): CanvasEdge[] {
  const circles = new Map<number, SceneCircle>();
  for (const circle of [...scene.groups, ...scene.items]) circles.set(circle.nodeId, circle);
  const end = (value: SourceEdge["source"]) => {
    const id = idOf(value);
    const circle = circles.get(id);
    return circle && { data: { id }, circle };
  };
  return edges.flatMap(({ type, connectionType, properties, pending, ...ends }) => {
    const source = end(ends.source);
    const target = end(ends.target);
    return source && target ? [{ type, connectionType, properties, pending, source, target }] : [];
  });
}

export interface ConnectionFilter {
  showAll: boolean;
  connectedNodeIds: Set<number>;
  connectionTypes: string[];
  edgePredicate: ConnectionEdgePredicate | null;
}

/** The always-drawn custom connections that pass the filter, one per line. */
export function visibleConnections(edges: CanvasEdge[], filter: ConnectionFilter): CanvasEdge[] {
  const shown = edges.filter(
    (e) =>
      e.type === EdgeKind.CUSTOM_CONNECTION &&
      isCustomConnectionEdgeVisible(
        e.connectionType,
        e.source.data.id,
        e.target.data.id,
        filter.showAll,
        filter.connectedNodeIds,
        filter.connectionTypes,
        filter.edgePredicate,
        e,
      ),
  );
  return collapseBidirectionalConnections(shown.map(asEdge)) as unknown as CanvasEdge[];
}

export function isSelectedConnection(edge: CanvasEdge, selected: CanvasSelection["connection"]) {
  if (!selected) return false;
  const { source, target } = edge;
  const matches = (from: number, to: number) =>
    source.data.id === from && target.data.id === to;
  if (
    !matches(selected.sourceId, selected.targetId) &&
    !(edge.bidirectional && matches(selected.targetId, selected.sourceId))
  ) {
    return false;
  }
  return !selected.connectionType || !edge.connectionType || edge.connectionType === selected.connectionType;
}

/** Non-custom links (similarity and the like), shown only while hovering an item. */
export function hoverConnections(edges: CanvasEdge[], hovered: SceneCircle): CanvasEdge[] {
  return edges.filter(
    (e) =>
      e.type !== EdgeKind.CUSTOM_CONNECTION &&
      (e.source.circle === hovered || e.target.circle === hovered),
  );
}

/**
 * Links between the copies of the last selected item: from the clicked copy, or
 * between every pair when the item was picked from a list.
 */
export function cloneLinks(scene: Scene, selection: CanvasSelection): CanvasEdge[] {
  const last = selection.lastSelected;
  if (last?.kind !== "item") return [];
  const clones = scene.items.filter((c) => c.itemId === last.itemId);
  const clicked = clones.find((c) => c.nodeId === last.originNodeId) ?? clones[0];
  const link = (a: SceneCircle, b: SceneCircle): CanvasEdge => ({
    type: EdgeKind.CLONE_LINK,
    source: { data: { id: a.nodeId }, circle: a },
    target: { data: { id: b.nodeId }, circle: b },
  });
  if (selection.selectionSource === "filter") {
    return clones.flatMap((a, i) => clones.slice(i + 1).map((b) => link(a, b)));
  }
  return clones.filter((c) => c !== clicked).map((c) => link(c, clicked!));
}

/**
 * Where a connection line starts and ends, in graph coordinates: on the outline
 * of each circle, as connectionLineGeometry does for the SVG graph.
 */
export function lineEnds(edge: CanvasEdge, k: number, showTopicCircles: boolean) {
  const from = edge.source.circle;
  const to = edge.target.circle;
  const inset = (circle: SceneCircle) => {
    // Level 0 marks an item; its drawn size does not follow the zoom.
    if (circle.level === 0) return (circle.r * ITEM_SCREEN_RADIUS_SCALE) / k;
    return showTopicCircles ? circle.r : 0;
  };
  const centres = { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  const start = inset(from);
  const end = inset(to);
  // Nested ends leave no gap between outlines; trimming would reverse the line.
  if (distance === 0 || start + end > distance * 0.9) return centres;
  const ux = (to.x - from.x) / distance;
  const uy = (to.y - from.y) / distance;
  return {
    x1: from.x + ux * start,
    y1: from.y + uy * start,
    x2: to.x - ux * end,
    y2: to.y - uy * end,
  };
}
