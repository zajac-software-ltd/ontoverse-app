/**
 * Viewport culling: node and label groups that are outside the drawn area, or
 * that draw nothing at this zoom level or filter, are taken out of the <svg>, so
 * the browser skips them when it lays out and paints. A comment node holds each
 * one's place, to put it back in the same drawing order.
 *
 * d3 selections still hold the removed elements, so restyling reaches them and
 * they come back up to date. Hiding them with display="none" was tried: the
 * browser then spent as long hiding them as it saved.
 *
 * It is decided from the layout data and the elements' own display settings,
 * with no measuring. So it has to run after restyling: after each redraw, and
 * after anything else that shows or hides elements. The drawn area is the whole
 * <svg>, including its margin beyond the viewport, so the bitmap moved during a
 * pan is as complete as before.
 */

/** Kept around a circle's radius for its outline, in screen pixels. */
const CIRCLE_PAD_PX = 20;
/**
 * How far a label may reach from its node, in screen pixels. Text width is not
 * measured, so these are generous.
 */
const LABEL_REACH_X_PX = 400;
const LABEL_REACH_Y_PX = 100;

type CullNode = Pick<ChildNode, "replaceWith">;

export interface CullItem {
  element: CullNode;
  /** Position and radius of the node, in graph coordinates. */
  x: number;
  y: number;
  r: number;
  isLabel: boolean;
  /** True when the group has nothing to draw, wherever it is. */
  isBlank?: () => boolean;
}

/** The <svg> viewBox: the drawn area in screen pixels. */
export interface DrawnArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Returns a function that puts back the items that have something to draw in
 * view at a zoom transform, and removes the rest. Only items whose state changes
 * are touched.
 */
export function createViewportCuller(
  items: readonly CullItem[],
  area: DrawnArea,
  createPlaceholder: () => CullNode = () => document.createComment(""),
) {
  const placeholders: CullNode[] = [];
  const removed = new Array<boolean>(items.length).fill(false);

  return (transform: { x: number; y: number; k: number }) => {
    const { k } = transform;
    // The drawn area in graph coordinates.
    const left = (area.x - transform.x) / k;
    const top = (area.y - transform.y) / k;
    const right = left + area.width / k;
    const bottom = top + area.height / k;

    items.forEach((item, i) => {
      const reachX = item.isLabel
        ? LABEL_REACH_X_PX / k
        : item.r + CIRCLE_PAD_PX / k;
      const reachY = item.isLabel ? LABEL_REACH_Y_PX / k : reachX;
      const hide =
        item.x + reachX < left ||
        item.x - reachX > right ||
        item.y + reachY < top ||
        item.y - reachY > bottom ||
        !!item.isBlank?.();

      if (hide === removed[i]) return;
      removed[i] = hide;
      const placeholder = (placeholders[i] ??= createPlaceholder());
      if (hide) item.element.replaceWith(placeholder as ChildNode);
      else placeholder.replaceWith(item.element as ChildNode);
    });
  };
}
