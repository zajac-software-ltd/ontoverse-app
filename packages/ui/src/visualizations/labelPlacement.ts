export interface LabelCandidate {
  id: number;
  text: string;
  /** Circle centre and radius in screen pixels. */
  x: number;
  y: number;
  r: number;
  width: number;
  height: number;
  fontSize: number;
  /** Groups may move within their outline, items around their dot. */
  group: boolean;
}

export interface PlacedLabel extends LabelCandidate {
  left: number;
  top: number;
}

/** Slot chosen for each label id, fed back into the next frame. */
export type LabelMemory = Map<number, number>;

const CELL = 64;
const GAP = 2;

/** Uniform grid over the viewport, so a box is only tested against its neighbours. */
export function createOccupancy(width: number, height: number) {
  const columns = Math.max(1, Math.ceil(width / CELL));
  const rows = Math.max(1, Math.ceil(height / CELL));
  const cells: number[][] = Array.from({ length: columns * rows }, () => []);
  /** left, top, right, bottom per box. */
  const boxes: number[] = [];
  const clamp = (value: number, max: number) => (value < 0 ? 0 : value > max ? max : value);

  /** Reserves the box and returns true, unless it overlaps an earlier one. */
  return function tryAdd(left: number, top: number, w: number, h: number): boolean {
    const right = left + w;
    const bottom = top + h;
    const c0 = clamp(Math.floor(left / CELL), columns - 1);
    const c1 = clamp(Math.floor(right / CELL), columns - 1);
    const r0 = clamp(Math.floor(top / CELL), rows - 1);
    const r1 = clamp(Math.floor(bottom / CELL), rows - 1);
    for (let row = r0; row <= r1; row++) {
      for (let column = c0; column <= c1; column++) {
        for (const i of cells[row * columns + column]!) {
          if (left < boxes[i + 2]! && right > boxes[i]! && top < boxes[i + 3]! && bottom > boxes[i + 1]!) {
            return false;
          }
        }
      }
    }
    const index = boxes.length;
    boxes.push(left, top, right, bottom);
    for (let row = r0; row <= r1; row++) {
      for (let column = c0; column <= c1; column++) cells[row * columns + column]!.push(index);
    }
    return true;
  };
}

const SLOT_COUNT = { group: 3, item: 4 };

function slotPosition(c: LabelCandidate, slot: number): [number, number] {
  const centred = c.x - c.width / 2;
  // Slot 0 matches the SVG graph: centred, baseline just above the node centre.
  const home = c.y - 1 - c.height * 0.8;
  if (slot === 0) return [centred, home];
  if (c.group) return [centred, home + (slot === 1 ? -c.r / 2 : c.r / 2)];
  if (slot === 1) return [centred, c.y + c.r + GAP]; // below
  const middle = c.y - c.height / 2;
  if (slot === 2) return [c.x + c.r + GAP, middle]; // right
  return [c.x - c.r - GAP - c.width, middle]; // left
}

/**
 * Greedy placement: earlier candidates win. Labels shown in the previous frame
 * go first, in their previous slot, so they don't jump or flicker while zooming.
 * Groups always outrank items. `memory` is rewritten with this frame's slots.
 */
export function placeLabels(
  candidates: LabelCandidate[],
  memory: LabelMemory,
  tryAdd: ReturnType<typeof createOccupancy>,
): PlacedLabel[] {
  const placed: PlacedLabel[] = [];
  const next: LabelMemory = new Map();
  const place = (c: LabelCandidate, slot: number) => {
    const [left, top] = slotPosition(c, slot);
    if (!tryAdd(left, top, c.width, c.height)) return false;
    placed.push({ ...c, left, top });
    next.set(c.id, slot);
    return true;
  };

  for (const group of [true, false]) {
    for (const c of candidates) {
      const slot = memory.get(c.id);
      if (c.group === group && slot !== undefined) place(c, slot);
    }
    for (const c of candidates) {
      if (c.group !== group || next.has(c.id)) continue;
      const count = group ? SLOT_COUNT.group : SLOT_COUNT.item;
      for (let slot = 0; slot < count; slot++) if (place(c, slot)) break;
    }
  }

  memory.clear();
  for (const [id, slot] of next) memory.set(id, slot);
  return placed;
}
