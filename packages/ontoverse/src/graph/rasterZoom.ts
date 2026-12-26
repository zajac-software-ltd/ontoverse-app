/**
 * Raster zoom and pan.
 *
 * While a gesture runs, the SVG content is left untouched and the whole <svg>
 * is moved and scaled with a CSS transform, so the browser can reuse the bitmap
 * it already painted. The vector graph is redrawn once, when the gesture ends.
 *
 * The <svg> sits in a host <div> that owns the d3 zoom behaviour: pointer
 * positions must be measured on an element that is not being transformed. It is
 * drawn larger than the viewport, so there is something to show at the edges
 * when zooming out or panning.
 */
import { select, type Selection, type ZoomTransform } from "d3";

export const ZOOM_HOST_CLASS = "ontoverse-zoom-host";

/** On the <svg> from the first movement of a gesture until it is redrawn. */
export const GESTURE_CLASS = "ontoverse-gesture";

/**
 * Extra area drawn on EACH side, as a fraction of the viewport. The cost grows
 * with the square: 0.75 is 6.25 times the pixels of the viewport. With the
 * pointer in the middle, it leaves no blank edge on a zoom out of up to 2.5
 * times.
 */
export const RASTER_MARGIN = 0.75;

/** The element d3 zoom is attached to: the host if there is one, else the svg. */
export function getZoomTarget(
  svg: Selection<SVGSVGElement, unknown, HTMLElement, any>,
): Selection<SVGSVGElement, unknown, HTMLElement, any> {
  const parent = svg.node()?.parentElement;
  return parent?.classList.contains(ZOOM_HOST_CLASS)
    ? (select(parent) as unknown as typeof svg)
    : svg;
}

/**
 * CSS transform (origin 0 0) that makes a bitmap painted at `drawn` look as if
 * it had been painted at `live`.
 */
export function previewCssTransform(
  drawn: Pick<ZoomTransform, "x" | "y" | "k">,
  live: Pick<ZoomTransform, "x" | "y" | "k">,
): string {
  const scale = live.k / drawn.k;
  const x = live.x - scale * drawn.x;
  const y = live.y - scale * drawn.y;
  return `translate(${x}px, ${y}px) scale(${scale})`;
}
