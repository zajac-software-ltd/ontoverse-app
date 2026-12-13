import { select, type Selection } from "d3";

/**
 * "Bitmap while moving" zoom/pan.
 *
 * While the user zooms or pans, NO vector work happens: the whole <svg> is moved
 * with a single CSS transform (GPU-composited, the browser scales its cached
 * raster). When the gesture ends the real transform is applied to the vector
 * graph and labels/collisions are recomputed once.
 *
 * To keep d3-zoom's pointer maths correct, the zoom behaviour is bound to the
 * <svg>'s CONTAINER (never the transformed element), and every programmatic zoom
 * (zoomToRectangle, zoom widget, ...) must target that same host: use
 * {@link getZoomHost}.
 *
 * Kill switch: set `gestureZoom.enabled = false`, or `runtime.bitmapZoom = false`
 * for a single graph (before it initialises), to restore the original behaviour
 * of binding zoom to the <svg> and updating the vector graph on every zoom event.
 */
export const gestureZoom = {
  enabled: true,
  /**
   * The <svg> is rendered this fraction of the viewport larger on EACH side
   * (0.5 → 2× width/height) so panning / zooming out has content to show.
   */
  overscan: 0.5,
  /**
   * Wheel zoom is eased toward its target over this many ms instead of jumping
   * per wheel tick (0 disables smoothing). Drags, touch and programmatic zooms
   * are never smoothed.
   */
  smoothMs: 220,
  /** Re-render the vector graph mid-gesture once the bitmap is magnified past this (too blurry). */
  maxBitmapScale: 4,
  /**
   * Blur applied to the moving bitmap, growing with how far it is stretched from
   * the rendered scale (so pure panning stays crisp): `perOctavePx` blur per
   * doubling/halving of scale, capped at `maxPx`. Set `maxPx` to 0 to disable.
   * On settle the blur eases to 0 over `settleMs` as the crisp vector appears.
   */
  blur: { maxPx: 1.5, perOctavePx: 0.75, settleMs: 180 },
};

/** The element d3-zoom is bound to for the graph whose <svg> selection is given. */
export function getZoomHost<S extends Selection<SVGSVGElement, unknown, HTMLElement, any>>(
  svg: S,
): S {
  const parent = svg.node()?.parentElement;
  // initGraph marks the <svg> of every graph that uses bitmap zoom.
  const bitmap = svg.node()?.dataset.bitmapZoom === "true";
  return (bitmap && parent ? select(parent) : svg) as unknown as S;
}
