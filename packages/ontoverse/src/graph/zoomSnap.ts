/**
 * Discrete zoom levels: the wheel and double-click jump from one level to the
 * next instead of zooming continuously. The levels follow the structure of the
 * data (see getZoomSnapLevels). Panning, pinching on a touch screen and zooms
 * made in code (zoom widget, zoom to selection) are not snapped.
 *
 * A jump is animated by moving the bitmap, and the graph is redrawn when it
 * arrives.
 */

/** How long the animation of a jump takes. */
export const JUMP_DURATION_MS = 1000;

/** A level is at least this many times closer than the one before it. */
const MIN_STEP = 1.5;
/** A wider step than this is split. */
const MAX_STEP = 4;
/** Screen distance between item centres that leaves room for their labels. */
const ITEM_SPACING_PX = 100;

/** What the levels are worked out from: a node of the packed hierarchy. */
export type ZoomNode = {
  /** 0 is the root, which is not drawn. */
  depth: number;
  /** Radius in graph units. */
  r: number;
  isCollection: boolean;
  hasChildren: boolean;
  /** How much data the node holds. */
  weight: number;
};

type Circle = Pick<ZoomNode, "r" | "weight">;

/**
 * The radius with half of the weight in smaller circles. Weighted so that many
 * nearly empty collections do not stand in for the ones that hold the data.
 */
function typicalRadius(circles: Circle[]): number {
  const sorted = [...circles].sort((a, b) => a.r - b.r);
  let rest = sorted.reduce((sum, { weight }) => sum + weight, 0) / 2;
  const middle = sorted.find(({ weight }) => (rest -= weight) <= 0);
  return (middle ?? sorted[sorted.length - 1]).r;
}

/**
 * One level per depth of collections, at which a typical collection
 * of that depth fills the view, then one at which items have room for their
 * labels. Ordered by depth, not yet by scale.
 */
function levelsOfStructure(
  nodes: Iterable<ZoomNode>,
  fitRadius: (radius: number) => number,
): number[] {
  const byDepth: Circle[][] = [];
  const items: Circle[] = [];
  for (const { depth, r, isCollection, hasChildren, weight } of nodes) {
    if (!isCollection) items.push({ r, weight: 1 });
    else if (depth > 0 && hasChildren) (byDepth[depth] ??= []).push({ r, weight });
  }

  const levels: number[] = [];
  // forEach skips depths with no collections.
  byDepth.forEach((circles) => {
    levels.push(fitRadius(typicalRadius(circles)));
  });
  if (items.length) {
    levels.push(ITEM_SPACING_PX / (2 * typicalRadius(items)));
  }
  return levels;
}

/**
 * Keep the candidates that are clearly closer than the level before. Of two
 * that are close together, the deeper one wins, unless that would move the
 * first level.
 */
function spaceOut(first: number, candidates: number[]): number[] {
  const levels = [first];
  for (const candidate of candidates) {
    const last = levels[levels.length - 1];
    if (candidate >= last * MIN_STEP) levels.push(candidate);
    else if (candidate > last && levels.length > 1) {
      levels[levels.length - 1] = candidate;
    }
  }
  return levels;
}

/** Split each step wider than MAX_STEP into equal ones. */
function fillGaps(levels: number[]): number[] {
  return levels.flatMap((level, i) => {
    const next = levels[i + 1];
    if (!next) return [level];
    const ratio = next / level;
    // Less a little, so that a step of exactly MAX_STEP stays whole.
    const parts = Math.ceil(Math.log(ratio) / Math.log(MAX_STEP) - 1e-9);
    const between = Array.from(
      { length: parts - 1 },
      (_, n) => level * ratio ** ((n + 1) / parts),
    );
    return [level, ...between];
  });
}

/**
 * The levels to snap between, lowest first, kept within the zoom limits: the
 * whole graph, then as many as the structure of the data calls for.
 * `fitScale` is the scale at which the whole graph is in view, and `fitRadius`
 * gives the scale at which a circle of that radius fills the view.
 */
export function getZoomSnapLevels(
  nodes: Iterable<ZoomNode>,
  fitScale: number,
  fitRadius: (radius: number) => number,
  [min, max]: readonly [number, number],
): number[] {
  const clamp = (scale: number) => Math.min(max, Math.max(min, scale));

  const whole = clamp(fitScale);
  const levels = spaceOut(whole, levelsOfStructure(nodes, fitRadius).map(clamp));
  // With only one level the wheel would do nothing.
  if (levels.length === 1 && clamp(whole * 3) > whole) {
    levels.push(clamp(whole * 3));
  }
  return fillGaps(levels);
}

export type ZoomDirection = 1 | -1;

/** Scales this close to a level count as that level: the URL rounds them. */
const TOLERANCE = 0.01;

/**
 * The nearest level beyond `k` in `direction`, or undefined if there is none.
 * `k` need not be a level: other ways of zooming leave it anywhere.
 */
export function nextZoomLevel(
  levels: readonly number[],
  k: number,
  direction: ZoomDirection,
): number | undefined {
  const beyond = levels.filter((level) =>
    direction > 0 ? level > k * (1 + TOLERANCE) : level < k * (1 - TOLERANCE),
  );
  if (!beyond.length) return undefined;
  return direction > 0 ? Math.min(...beyond) : Math.max(...beyond);
}

/**
 * One scroll movement sends a stream of wheel events, on a trackpad for a
 * second or more. Returns true for the first one only; a pause or a change of
 * direction starts a new movement.
 */
export function createWheelGate(quietMs = 200) {
  let lastAt = -Infinity;
  let lastDirection: ZoomDirection | undefined;

  return (direction: ZoomDirection, timeStamp: number): boolean => {
    const first = direction !== lastDirection || timeStamp - lastAt > quietMs;
    lastAt = timeStamp;
    lastDirection = direction;
    return first;
  };
}
