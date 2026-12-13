import type { ZoomTransform } from "d3";
import {
  CONNECTION_SELECTED_COLOR,
  EdgeKind,
  GRAPH_BACKGROUND_COLOR,
  GRAPH_CONFIG,
  getConnectionEdgeWidthPx,
  getLinkColour,
  getLinkOpacity,
} from "@ontoverse/core";
import { asEdge, isSelectedConnection, lineEnds, type CanvasEdge } from "./canvasConnections";
import { ITEM_SCREEN_RADIUS_SCALE, type CanvasSelection, type Mark } from "./canvasSelection";
import type { createContourLayer } from "./contourLayer";
import type { Scene, SceneCircle } from "./graphScene";
import { createOccupancy, placeLabels, type LabelCandidate, type LabelMemory } from "./labelPlacement";

export interface View {
  width: number;
  height: number;
  transform: ZoomTransform;
  /** Screen pixels per world unit that counts as "zoom 1" for visibility ranges. */
  zoomUnit: number;
}

// Level of detail, by on-screen radius: raise a value to hide that thing sooner.
export const ITEM_MIN_RADIUS_PX = 2;
const ITEM_LABEL_MIN_RADIUS_PX = 6;
const GROUP_LABEL_MIN_RADIUS_PX = 30;

/** As in the SVG graph, custom connections are never thinner than this on screen. */
const CONNECTION_MIN_WIDTH_PX = 7.5;

/** Very long single paths rasterise badly, so fill in slices. */
const PATH_BATCH = 2000;
/** At most one new item label candidate per square of this size. */
const CANDIDATE_CELL_PX = 8;
/** Screen area covered by the controls overlay, kept free of labels. */
const CONTROLS_AREA = { width: 520, height: 160 };

// Mirrors the SVG graph's styling; see HierarchyRenders and HierarchyUtils in core.
const FONT_FAMILY = "Roboto, 'Open Sans', 'Helvetica Neue', sans-serif";
const GROUP_HALO_WIDTHS = [0, 6, 4, 2, 1];

function styleFor(level: number) {
  if (level <= 0) {
    return {
      size: 18,
      weight: 400,
      halo: GRAPH_CONFIG.itemLabelStroke,
      haloWidth: GRAPH_CONFIG.itemLabelStrokeWidth ?? 0.3,
      join: "round" as const,
    };
  }
  return {
    size: level === 1 ? 32 : 22,
    weight: 600,
    halo: "#f3dfec",
    haloWidth: GROUP_HALO_WIDTHS[level] ?? 0.5,
    join: "miter" as const,
  };
}

const labelFont = (level: number) => {
  const { weight, size } = styleFor(level);
  return `${weight} ${size}px ${FONT_FAMILY}`;
};

const inRange = (value: number, range: { min: number; max: number } | null | undefined) =>
  Boolean(range && value >= range.min && value <= range.max);

export function drawBackground(ctx: CanvasRenderingContext2D, view: View, ratio: number) {
  const { x, y, k } = view.transform;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.fillStyle = GRAPH_BACKGROUND_COLOR;
  ctx.fillRect(0, 0, view.width, view.height);
  ctx.setTransform(ratio * k, 0, 0, ratio * k, ratio * x, ratio * y);
}

/** Draws the circles that intersect the viewport; returns how many items that was. */
export function drawCircles(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  view: View,
  ratio: number,
  contours: ReturnType<typeof createContourLayer> | null,
  /** Draws what goes above the collections but below the items. */
  drawBetween?: () => void,
) {
  const { width, height, transform } = view;
  const { k } = transform;
  drawBackground(ctx, view, ratio);
  contours?.draw(ctx, ratio);

  const [left, top] = transform.invert([0, 0]);
  const [right, bottom] = transform.invert([width, height]);
  const visible = (c: SceneCircle) =>
    c.x + c.r >= left && c.x - c.r <= right && c.y + c.r >= top && c.y - c.r <= bottom;

  ctx.strokeStyle = "#000";
  ctx.lineWidth = 0.5 / k;
  if (GRAPH_CONFIG.showTopicCircles) {
    // Each collection is filled on its own so nested translucency accumulates.
    ctx.fillStyle = "rgba(255,255,255,.1)";
    for (const group of scene.groups) {
      if (group.r <= 2 || !visible(group)) continue;
      ctx.beginPath();
      ctx.arc(group.x, group.y, group.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  drawBetween?.();
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 0.5 / k;

  let drawn = 0;
  let batch = 0;
  let fill = "#fff";
  const flush = () => {
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    batch = 0;
  };
  ctx.beginPath();
  for (const item of scene.items) {
    if (item.r * k < ITEM_MIN_RADIUS_PX || !visible(item)) continue;
    const color = (GRAPH_CONFIG.fillItemsWithNodeColor && item.color) || "#fff";
    if (color !== fill || batch === PATH_BATCH) {
      flush();
      fill = color;
    }
    // Divided by k to cancel the context's zoom scale.
    const r = (item.r * ITEM_SCREEN_RADIUS_SCALE) / k;
    ctx.moveTo(item.x + r, item.y);
    ctx.arc(item.x, item.y, r, 0, Math.PI * 2);
    drawn++;
    batch++;
  }
  flush();
  return drawn;
}

/** Connection, hover and copy lines. */
export function drawEdges(
  ctx: CanvasRenderingContext2D,
  edges: CanvasEdge[],
  view: View,
  selected?: CanvasSelection["connection"],
) {
  const { k } = view.transform;
  ctx.save();
  ctx.lineCap = "round";
  for (const edge of edges) {
    const custom = edge.type === EdgeKind.CUSTOM_CONNECTION;
    const isSelected = custom && isSelectedConnection(edge, selected);
    const widthPx = custom
      ? Math.max(getConnectionEdgeWidthPx(asEdge(edge)), CONNECTION_MIN_WIDTH_PX) * (isSelected ? 1.35 : 1)
      : GRAPH_CONFIG.edgeStrokeWidth;
    ctx.lineWidth = widthPx / k;
    ctx.strokeStyle = isSelected ? CONNECTION_SELECTED_COLOR : getLinkColour(asEdge(edge));
    ctx.globalAlpha = isSelected ? 1 : getLinkOpacity(asEdge(edge));
    const { x1, y1, x2, y2 } = lineEnds(edge, k, GRAPH_CONFIG.showTopicCircles);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.restore();
}

/** Outlines the selection, in the SVG graph's colours. Call after drawCircles. */
export function drawSelection(ctx: CanvasRenderingContext2D, marks: Mark[], view: View) {
  const { k } = view.transform;
  const stroke = GRAPH_CONFIG.nodeStrokeWidth;
  ctx.lineWidth = stroke / k;
  for (const { circle, isItem, last, endpoint } of marks) {
    const r = isItem ? (circle.r * ITEM_SCREEN_RADIUS_SCALE + stroke / 2) / k : circle.r;
    ctx.strokeStyle = endpoint ? CONNECTION_SELECTED_COLOR : last ? "#8c0f61" : "#00f";
    ctx.beginPath();
    ctx.arc(circle.x, circle.y, r, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/** `measureText` is slow, so each text is measured once per label style. */
export function createTextMeasurer(ctx: CanvasRenderingContext2D) {
  const cache = new Map<string, number>();
  return (text: string, level: number) => {
    const key = `${level}:${text}`;
    let width = cache.get(key);
    if (width === undefined) {
      ctx.font = labelFont(level);
      width = ctx.measureText(text).width;
      cache.set(key, width);
    }
    return width;
  };
}

/** Places and draws the labels for the current view; returns how many. */
export function drawLabels(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  view: View,
  ratio: number,
  memory: LabelMemory,
  measure: ReturnType<typeof createTextMeasurer>,
  /** Which kinds of node the app's label toggle allows. */
  kinds = { items: true, groups: true },
) {
  const { width, height, transform } = view;
  const { x, y, k } = transform;
  const zoomLevel = k / view.zoomUnit;
  const candidates: LabelCandidate[] = [];
  const levels = new Map<number, number>();

  /** `r` is the circle's radius on screen. */
  const add = (circle: SceneCircle, sx: number, sy: number, r: number) => {
    if (!circle.label) return;
    const { size } = styleFor(circle.level);
    levels.set(circle.id, circle.level);
    candidates.push({
      id: circle.id,
      text: circle.label,
      x: sx,
      y: sy,
      r,
      fontSize: size,
      width: measure(circle.label, circle.level),
      height: size * 1.17,
      group: circle.level > 0,
    });
  };
  const onScreen = (sx: number, sy: number) => sx >= 0 && sx <= width && sy >= 0 && sy <= height;

  // Groups come outermost first, which is also their priority.
  for (const circle of kinds.groups ? scene.groups : []) {
    if (!inRange(zoomLevel, GRAPH_CONFIG.collectionZoom[circle.level])) continue;
    if (circle.r * k < GROUP_LABEL_MIN_RADIUS_PX) continue;
    const sx = circle.x * k + x;
    const sy = circle.y * k + y;
    if (onScreen(sx, sy)) add(circle, sx, sy, circle.r * k);
  }
  if (kinds.items && inRange(zoomLevel, GRAPH_CONFIG.showItemNodeLabelAtZoomLevel)) {
    // Dots packed closer than a few pixels cannot all be labelled, so thin them
    // before the (much costlier) placement. Labels already shown always stay in.
    const columns = Math.ceil(width / CANDIDATE_CELL_PX) + 1;
    const taken = new Uint8Array(columns * (Math.ceil(height / CANDIDATE_CELL_PX) + 1));
    for (const circle of scene.items) {
      const sx = circle.x * k + x;
      const sy = circle.y * k + y;
      if (circle.r * k < ITEM_LABEL_MIN_RADIUS_PX || !onScreen(sx, sy)) continue;
      const cell = Math.floor(sy / CANDIDATE_CELL_PX) * columns + Math.floor(sx / CANDIDATE_CELL_PX);
      if (taken[cell] && !memory.has(circle.id)) continue;
      taken[cell] = 1;
      add(circle, sx, sy, circle.r * ITEM_SCREEN_RADIUS_SCALE);
    }
  }

  const tryAdd = createOccupancy(width, height);
  tryAdd(0, 0, CONTROLS_AREA.width, CONTROLS_AREA.height);
  const placed = placeLabels(candidates, memory, tryAdd);

  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.miterLimit = 4; // SVG's default; canvas's larger one spikes on thick halos.
  ctx.fillStyle = "#000";
  let current: number | undefined;
  let halo = false;
  for (const label of placed) {
    const level = levels.get(label.id)!;
    if (level !== current) {
      current = level;
      const style = styleFor(level);
      ctx.font = labelFont(level);
      halo = Boolean(style.halo) && style.halo !== "none";
      if (halo) ctx.strokeStyle = style.halo!;
      ctx.lineWidth = style.haloWidth;
      ctx.lineJoin = style.join;
    }
    const baseline = label.top + label.height * 0.8;
    // Halo first, text over it: what SVG's `paint-order: stroke` does.
    if (halo) ctx.strokeText(label.text, label.left, baseline);
    ctx.fillText(label.text, label.left, baseline);
  }
  return placed.length;
}
