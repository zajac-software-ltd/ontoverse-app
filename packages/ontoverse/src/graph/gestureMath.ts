/**
 * Pure maths for the bitmap-while-moving zoom (see gestureZoom.ts). Kept free of
 * DOM/d3 so it can be unit-tested.
 *
 * A "view" is a d3-zoom transform: screen = k * graph + (x, y).
 */
export interface View {
  x: number;
  y: number;
  k: number;
}

/**
 * Interpolate between two views at parameter t∈[0,1] so that the graph point
 * which is *fixed on screen* between `a` and `b` (the zoom anchor) stays fixed
 * for the whole animation. Zoom is interpolated in log space so it feels even.
 * With equal zoom (a pure pan) it is a plain linear blend.
 */
export function interpolateAnchored(a: View, b: View, t: number): View {
  if (t <= 0) return a;
  if (t >= 1) return b;
  if (Math.abs(Math.log(b.k / a.k)) < 1e-6) {
    return { k: a.k, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }
  // Graph point u* with a.k*u + a.x == b.k*u + b.x (same screen position s*).
  const ux = (b.x - a.x) / (a.k - b.k);
  const uy = (b.y - a.y) / (a.k - b.k);
  const sx = a.k * ux + a.x;
  const sy = a.k * uy + a.y;
  const k = a.k * Math.pow(b.k / a.k, t);
  return { k, x: sx - k * ux, y: sy - k * uy };
}

/** CSS transform (translate then scale, origin = graph-space origin) that turns a picture rendered at `rendered` into one showing `shown`. */
export interface CssDelta {
  tx: number;
  ty: number;
  s: number;
}

export function cssDelta(rendered: View, shown: View): CssDelta {
  const s = shown.k / rendered.k;
  return { s, tx: shown.x - s * rendered.x, ty: shown.y - s * rendered.y };
}

/**
 * True when the moved bitmap can no longer be trusted and the vector graph must
 * be re-rendered: either it is magnified past `maxScale` (too blurry), or the
 * viewport (0..w, 0..h) is no longer fully inside the rendered area, which spans
 * the viewport plus `margin` px on each side (the overscan).
 */
export function needsRebase(
  d: CssDelta,
  size: { w: number; h: number },
  margin: { x: number; y: number },
  maxScale: number,
): boolean {
  if (d.s > maxScale) return true;
  // Map the viewport corners back into the rendered picture's coordinates.
  const left = (0 - d.tx) / d.s;
  const right = (size.w - d.tx) / d.s;
  const top = (0 - d.ty) / d.s;
  const bottom = (size.h - d.ty) / d.s;
  return (
    left < -margin.x ||
    right > size.w + margin.x ||
    top < -margin.y ||
    bottom > size.h + margin.y
  );
}
