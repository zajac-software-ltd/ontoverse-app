import { Selection } from 'd3';
import { useSvgElemsStore } from '@/model/store/svgElemsStore';
import { perfTrace } from '../../../lib/perfTrace';

interface LabelBox {
  element: SVGTextElement;
  left: number;
  top: number;
  right: number;
  bottom: number;
  length: number;
}

/**
 * Read the screen rectangles of every visible, in-viewport `<text>` in ONE pass.
 * No style writes happen between the reads, so the browser lays out at most once
 * (the old implementation interleaved reads and writes → one forced layout per
 * label pair). Hidden (`display:none`) labels report an empty rect and are skipped.
 */
function readVisibleLabelBoxes(svgElement: SVGSVGElement): LabelBox[] {
  // The <svg> may be larger than the visible area (gestureZoom overscan). Labels
  // in that margin become visible while the bitmap is zoomed out/panned, so they
  // must be de-overlapped too: use the <svg>'s own rect, not its container's.
  const svgRect = svgElement.getBoundingClientRect();
  const boxes: LabelBox[] = [];

  svgElement.querySelectorAll<SVGTextElement>('text').forEach((element) => {
    const r = element.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return; // not rendered
    const inViewport = !(
      r.bottom < svgRect.top ||
      r.top > svgRect.bottom ||
      r.right < svgRect.left ||
      r.left > svgRect.right
    );
    if (!inViewport) return;
    boxes.push({
      element,
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      length: element.textContent?.length ?? 0,
    });
  });

  return boxes;
}

const overlaps = (a: LabelBox, b: LabelBox): boolean =>
  !(b.left > a.right || b.right < a.left || b.top > a.bottom || b.bottom < a.top);

/**
 * Hide the longer of every two overlapping labels.
 *
 * Same result as the previous pairwise loop (pairs are visited in the same
 * order, a label that has been hidden stops colliding, and on equal length the
 * later one is hidden), but candidates come from a uniform grid instead of an
 * all-pairs scan, and layout is read once up-front and written once at the end.
 */
export function hideLongerTextOnCollision(): void {
  const svg = useSvgElemsStore.getState().svg as Selection<SVGSVGElement, unknown, HTMLElement, any>;
  const svgElement = svg?.node();
  if (!svgElement) return;

  const lap = perfTrace.lapper();
  const boxes = readVisibleLabelBoxes(svgElement);
  const n = boxes.length;
  lap(`collisions: read ${n} label rects (first read forces style+layout)`);
  if (n < 2) return;

  // Grid cell size ≈ typical label size keeps each label in few cells.
  let sumW = 0;
  let sumH = 0;
  for (const b of boxes) {
    sumW += b.right - b.left;
    sumH += b.bottom - b.top;
  }
  const cellW = Math.max(sumW / n, 1) * 2;
  const cellH = Math.max(sumH / n, 1) * 2;

  const grid = new Map<number, number[]>();
  const cellKey = (cx: number, cy: number) => cx * 73856093 + cy * 19349663;
  const cellsOf = (b: LabelBox): number[] => {
    const keys: number[] = [];
    const x0 = Math.floor(b.left / cellW);
    const x1 = Math.floor(b.right / cellW);
    const y0 = Math.floor(b.top / cellH);
    const y1 = Math.floor(b.bottom / cellH);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) keys.push(cellKey(cx, cy));
    }
    return keys;
  };

  const boxCells: number[][] = new Array(n);
  for (let i = 0; i < n; i++) {
    const keys = cellsOf(boxes[i]);
    boxCells[i] = keys;
    for (const key of keys) {
      const cell = grid.get(key);
      if (cell) cell.push(i);
      else grid.set(key, [i]);
    }
  }

  const hidden = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (hidden[i]) continue;
    const candidates = new Set<number>();
    for (const key of boxCells[i]) {
      for (const j of grid.get(key)!) if (j > i) candidates.add(j);
    }
    for (const j of Array.from(candidates).sort((a, b) => a - b)) {
      if (hidden[j] || !overlaps(boxes[i], boxes[j])) continue;
      if (boxes[i].length > boxes[j].length) {
        hidden[i] = 1;
        break; // a hidden label no longer collides with anything
      }
      hidden[j] = 1;
    }
  }

  lap("collisions: overlap search (grid)");
  // Single write pass.
  for (let i = 0; i < n; i++) {
    if (hidden[i]) boxes[i].element.style.display = 'none';
  }
  lap("collisions: hide overlapping labels");
}
