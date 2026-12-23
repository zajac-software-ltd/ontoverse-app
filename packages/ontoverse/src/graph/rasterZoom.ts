/**
 * PROTOTYPE: raster zoom and pan.
 *
 * While a gesture runs, the SVG content is left untouched and the whole <svg>
 * is moved and scaled with a CSS transform, so the browser can reuse the bitmap
 * it already painted. The vector graph is redrawn once, when the gesture ends.
 *
 * The <svg> sits in a host <div> that owns the d3 zoom behaviour: pointer
 * positions must be measured on an element that is not being transformed.
 *
 * Switch off in the browser console, then reload:
 *   localStorage.ontoverseRasterZoom = "off"
 *
 * The <svg> is drawn larger than the viewport, so there is something to show at
 * the edges when zooming out or panning. Change the margin the same way:
 *   localStorage.ontoverseRasterMargin = "0.5"
 */
import { select, type Selection, type ZoomTransform } from "d3";

export const ZOOM_HOST_CLASS = "ontoverse-zoom-host";

/** On the <svg> from the first movement of a gesture until it is redrawn. */
export const GESTURE_CLASS = "ontoverse-gesture";

export function isRasterZoomEnabled(): boolean {
  try {
    return globalThis.localStorage?.getItem("ontoverseRasterZoom") !== "off";
  } catch {
    return true; // storage can be blocked
  }
}

const DEFAULT_MARGIN = 0.35;

/**
 * Extra area drawn on EACH side, as a fraction of the viewport. The cost grows
 * with the square: 0.35 is 2.9 times the pixels, 0.5 is 4 times.
 */
export function getRasterMargin(): number {
  try {
    const value = globalThis.localStorage?.getItem("ontoverseRasterMargin");
    const margin = value ? Number(value) : DEFAULT_MARGIN;
    return margin >= 0 && margin <= 1 ? margin : DEFAULT_MARGIN;
  } catch {
    return DEFAULT_MARGIN; // storage can be blocked
  }
}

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
