import type { Scene, SceneCircle } from "./graphScene";

/** Items keep one on-screen size at every zoom, as in the SVG graph's getCloneRadius. */
export const ITEM_SCREEN_RADIUS_SCALE = 0.25;
/** Extra clickable rim around an item, in screen pixels: the dots are small. */
const ITEM_HIT_SLOP_PX = 3;
// Framing values of the SVG graph; see zoomUtils in core.
const BOX_MARGIN = 64;
const DRAWER_WIDTH = 440;
const APP_BAR_HEIGHT = 64;

/** The parts of the app-wide selection the canvas view reacts to. */
export interface CanvasSelection {
  itemIds: number[];
  collectionIds: number[];
  connection?: { sourceId: number; targetId: number; connectionType?: string };
  lastSelected?: { kind: string; itemId?: number; collectionId?: number; originNodeId?: number };
  selectionSource: string;
}

/**
 * The circle under a point in graph coordinates: the nearest item, otherwise the
 * smallest collection containing the point.
 */
export function hitTest(
  scene: Scene,
  x: number,
  y: number,
  k: number,
  { minItemRadiusPx = 0, groups = true } = {},
): SceneCircle | undefined {
  let hit: SceneCircle | undefined;
  let nearest = Infinity;
  for (const item of scene.items) {
    if (item.r * k < minItemRadiusPx) continue;
    const reach = (item.r * ITEM_SCREEN_RADIUS_SCALE + ITEM_HIT_SLOP_PX) / k;
    const distance = Math.hypot(item.x - x, item.y - y);
    if (distance <= reach && distance < nearest) {
      hit = item;
      nearest = distance;
    }
  }
  if (hit || !groups) return hit;
  for (const group of scene.groups) {
    if (Math.hypot(group.x - x, group.y - y) <= group.r && (!hit || group.r < hit.r)) hit = group;
  }
  return hit;
}

export interface Mark {
  circle: SceneCircle;
  isItem: boolean;
  last: boolean;
  /** An end of the selected connection, drawn in the connection's highlight colour. */
  endpoint: boolean;
}

/** The circles to outline: every copy of a selected item, and selected collections. */
export function selectionMarks(scene: Scene, selection: CanvasSelection): Mark[] {
  const itemIds = new Set(selection.itemIds);
  const collectionIds = new Set(selection.collectionIds);
  const ends = new Set(
    selection.connection ? [selection.connection.sourceId, selection.connection.targetId] : [],
  );
  const last = selection.lastSelected;
  const marks: Mark[] = [];
  for (const circle of scene.groups) {
    if (collectionIds.has(circle.nodeId) || ends.has(circle.nodeId)) {
      const isLast = last?.kind === "collection" && last.collectionId === circle.nodeId;
      marks.push({ circle, isItem: false, last: isLast, endpoint: ends.has(circle.nodeId) });
    }
  }
  for (const circle of scene.items) {
    if (itemIds.has(circle.itemId) || ends.has(circle.nodeId)) {
      const isLast = last?.kind === "item" && last.itemId === circle.itemId;
      marks.push({ circle, isItem: true, last: isLast, endpoint: ends.has(circle.nodeId) });
    }
  }
  return marks;
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const boxAround = (points: { x: number; y: number }[], margin: number): Box => {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const { x, y } of points) {
    box.x0 = Math.min(box.x0, x - margin);
    box.y0 = Math.min(box.y0, y - margin);
    box.x1 = Math.max(box.x1, x + margin);
    box.y1 = Math.max(box.y1, y + margin);
  }
  return box;
};

const corners = ({ x, y, r }: SceneCircle) => [
  { x: x - r, y: y - r },
  { x: x + r, y: y + r },
];

/**
 * The area the camera should move to, or null to stay put. Same rules as the SVG
 * graph: connections and collections are framed, items only when picked from a list.
 */
export function focusBox(scene: Scene, selection: CanvasSelection): Box | null {
  const all = () => [...scene.groups, ...scene.items];
  const { connection, lastSelected } = selection;
  if (connection) {
    const ends = all().filter((c) => c.nodeId === connection.sourceId || c.nodeId === connection.targetId);
    if (ends.length === 1) return boxAround(corners(ends[0]!), 0);
    if (ends.length > 1) return boxAround(ends.flatMap(corners), BOX_MARGIN);
  }
  if (lastSelected?.kind === "collection") {
    const group = scene.groups.find((c) => c.nodeId === lastSelected.collectionId);
    return group ? boxAround(corners(group), 0) : null;
  }
  if (selection.selectionSource !== "filter" || connection) return null;
  const itemIds = new Set(selection.itemIds);
  const picked = scene.items.filter((c) => itemIds.has(c.itemId));
  return picked.length ? boxAround(picked, BOX_MARGIN) : null;
}

/** Transform that fits `box` into the part of the viewport the sidebar leaves free. */
export function fitTransform(box: Box, viewWidth: number, viewHeight: number) {
  const width = viewWidth > DRAWER_WIDTH * 1.5 ? viewWidth - DRAWER_WIDTH : viewWidth;
  const height = Math.max(viewHeight - APP_BAR_HEIGHT, 1);
  const k = Math.min(width / (box.x1 - box.x0), height / (box.y1 - box.y0));
  return {
    k,
    x: width / 2 - (k * (box.x0 + box.x1)) / 2,
    y: height / 2 - (k * (box.y0 + box.y1)) / 2,
  };
}
