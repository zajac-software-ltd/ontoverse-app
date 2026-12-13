import { contourDensity, geoPath, interpolate, range, rgb, scaleLinear } from "d3";
import type { Scene } from "./graphScene";

export interface ContourSettings {
  bandwidth: number;
  thresholds: number;
  /** Grid spacing used to fill collection areas with density points. */
  step: number;
  keyColors: string[];
}

export interface Contours {
  /** World position of the paths' origin. */
  x: number;
  y: number;
  width: number;
  height: number;
  bands: { path: string; fill: string; strokeWidth: number }[];
}

/** Real nodes count this much more than a collection's area points. */
const NODE_WEIGHT = 5;

/** Same colour ramp as core's `createGradientColorArray`. */
function gradient(keyColors: string[], steps: number): string[] {
  const segments = keyColors.slice(0, -1).map((color, i) => interpolate(color, keyColors[i + 1]!));
  const toSegment = scaleLinear().domain([0, steps - 1]).range([0, segments.length - 1]).nice();
  const all = range(steps);
  const span = segments.map((_, segment) => {
    const members = all.filter((step) => Math.round(toSegment(step)) === segment);
    return { first: members[0] ?? 0, length: members.length - 1 };
  });
  return all.map((step) => {
    const segment = Math.round(toSegment(step));
    const { first, length } = span[segment]!;
    return rgb(segments[segment]!((step - first) / length)).formatHex();
  });
}

/**
 * The density "terrain" of the SVG graph (core's `contourLines`), as path data.
 * Differs only in cost: each collection scans its own area rather than the
 * area of all of them, and node points are weighted instead of copied.
 */
export function computeContours(
  points: Scene["contourPoints"],
  { bandwidth, thresholds, step, keyColors }: ContourSettings,
): Contours | null {
  if (!points.length) return null;
  const all = points.map(({ x, y }) => ({ x, y, weight: NODE_WEIGHT }));

  const filled = points.filter((p) => p.fill);
  // One shared grid origin, so neighbouring collections sample the same lattice.
  const left = Math.min(...filled.map((c) => c.x - c.r));
  const top = Math.min(...filled.map((c) => c.y - c.r));
  const firstOnGrid = (origin: number, value: number) => origin + Math.ceil((value - origin) / step) * step;
  for (const c of filled) {
    for (let y = firstOnGrid(top, c.y - c.r); y <= c.y + c.r; y += step) {
      for (let x = firstOnGrid(left, c.x - c.r); x <= c.x + c.r; x += step) {
        if ((x - c.x) ** 2 + (y - c.y) ** 2 <= c.r ** 2) all.push({ x, y, weight: 1 });
      }
    }
  }

  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y } of all) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  const contours = contourDensity<(typeof all)[number]>()
    .x((p) => p.x - minX)
    .y((p) => p.y - minY)
    .weight((p) => p.weight)
    .size([Math.max(1, maxX - minX), Math.max(1, maxY - minY)])
    .bandwidth(bandwidth)
    .thresholds(thresholds)(all);

  const colors = ["#4c796e", "#365828", ...gradient(keyColors, thresholds)];
  // One decimal is well below a pixel and cuts the path data considerably.
  const toPath = geoPath().digits(1);
  const bands = contours.flatMap((contour, i) => {
    // Like the SVG graph, only every other band is shown.
    if (i % 2 !== 0) return [];
    const path = toPath(contour);
    const fill = colors[i] ?? colors[colors.length - 1]!;
    return path ? [{ path, fill, strokeWidth: i % 5 === 0 ? 0.1 : 0 }] : [];
  });

  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY, bands };
}
