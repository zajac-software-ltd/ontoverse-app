import type { Selection } from 'd3';

export interface LabelBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Length of the label text: shorter labels win. */
  length: number;
}

/** Grid cell size in screen pixels, roughly a short label. */
const CELL_WIDTH = 100;
const CELL_HEIGHT = 25;

const overlaps = (a: LabelBox, b: LabelBox): boolean =>
  !(b.left > a.right || b.right < a.left || b.top > a.bottom || b.bottom < a.top);

/**
 * Indexes of the labels to hide so that none of the rest overlap.
 *
 * Labels are placed shortest first (earlier wins a tie) and one is hidden if it
 * overlaps a label already placed. Placed labels are kept in a grid, so each
 * label is compared only with its neighbours rather than with every other one.
 */
export function findCollidingLabels(boxes: readonly LabelBox[]): number[] {
  const order = boxes.map((_, i) => i).sort((a, b) => boxes[a].length - boxes[b].length || a - b);
  const grid = new Map<string, LabelBox[]>();
  const hidden: number[] = [];

  for (const index of order) {
    const box = boxes[index];
    const cells: string[] = [];
    for (let col = Math.floor(box.left / CELL_WIDTH); col <= Math.floor(box.right / CELL_WIDTH); col++) {
      for (let row = Math.floor(box.top / CELL_HEIGHT); row <= Math.floor(box.bottom / CELL_HEIGHT); row++) {
        cells.push(`${col}:${row}`);
      }
    }

    if (cells.some(cell => grid.get(cell)?.some(placed => overlaps(box, placed)))) {
      hidden.push(index);
      continue;
    }
    for (const cell of cells) {
      const placed = grid.get(cell);
      if (placed) placed.push(box);
      else grid.set(cell, [box]);
    }
  }

  return hidden;
}

/**
 * Hide overlapping labels within the SVG viewport.
 *
 * Every label is measured before any is hidden: writing styles between reads
 * would make the browser lay the whole SVG out again each time.
 */
export function hideLongerTextOnCollision(svg: Selection<SVGSVGElement, unknown, HTMLElement, any>): void {
  const svgElement = svg.node();
  if (!svgElement) return;

  const view = svgElement.getBoundingClientRect();
  const elements: SVGTextElement[] = [];
  const boxes: LabelBox[] = [];

  for (const element of svgElement.querySelectorAll('text')) {
    const { left, right, top, bottom, width } = element.getBoundingClientRect();
    // No width: already hidden. Otherwise skip labels fully outside the viewport.
    if (!width || bottom < view.top || top > view.bottom || right < view.left || left > view.right) continue;
    elements.push(element);
    boxes.push({ left, right, top, bottom, length: element.textContent?.length ?? 0 });
  }

  for (const index of findCollidingLabels(boxes)) {
    elements[index].style.display = 'none';
  }
}
