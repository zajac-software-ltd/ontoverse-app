import type { ZoomTransform } from "d3";
import type { Contours } from "./contours";

/** Longest side of the whole-world bitmap; covers areas the sharp one doesn't. */
const BASE_SIZE_PX = 2048;
/** `contourDensity` pads its grid by about this many world units around the points. */
const PADDING = 100;

/**
 * Contours are far too detailed to fill on every frame, so they are stamped
 * from two bitmaps: a coarse one of the whole world, and a sharp one of the
 * viewport, redrawn once a zoom settles.
 */
export function createContourLayer(contours: Contours) {
  const bands = contours.bands.map((band) => ({ ...band, shape: new Path2D(band.path) }));
  const world = {
    x: contours.x - PADDING,
    y: contours.y - PADDING,
    width: contours.width + PADDING * 2,
    height: contours.height + PADDING * 2,
  };

  const paint = (ctx: CanvasRenderingContext2D) => {
    ctx.translate(contours.x, contours.y);
    ctx.lineJoin = "round";
    ctx.strokeStyle = "grey";
    for (const band of bands) {
      ctx.fillStyle = band.fill;
      ctx.fill(band.shape);
      if (band.strokeWidth) {
        ctx.lineWidth = band.strokeWidth;
        ctx.stroke(band.shape);
      }
    }
  };

  const baseScale = BASE_SIZE_PX / Math.max(world.width, world.height);
  const base = document.createElement("canvas");
  base.width = Math.ceil(world.width * baseScale);
  base.height = Math.ceil(world.height * baseScale);
  const baseCtx = base.getContext("2d")!;
  baseCtx.setTransform(baseScale, 0, 0, baseScale, -world.x * baseScale, -world.y * baseScale);
  paint(baseCtx);

  const sharp = document.createElement("canvas");
  let sharpAt: ZoomTransform | null = null;

  return {
    /** Re-renders the sharp bitmap for the current view. */
    refine(transform: ZoomTransform, width: number, height: number, ratio: number) {
      sharp.width = Math.round(width * ratio);
      sharp.height = Math.round(height * ratio);
      const ctx = sharp.getContext("2d")!;
      const { x, y, k } = transform;
      ctx.setTransform(ratio * k, 0, 0, ratio * k, ratio * x, ratio * y);
      paint(ctx);
      sharpAt = transform;
    },
    /** Draws with the context already in world coordinates. */
    draw(ctx: CanvasRenderingContext2D, ratio: number) {
      ctx.drawImage(base, world.x, world.y, world.width, world.height);
      if (!sharpAt) return;
      const { x, y, k } = sharpAt;
      ctx.drawImage(sharp, -x / k, -y / k, sharp.width / ratio / k, sharp.height / ratio / k);
    },
  };
}
