import { describe, expect, it } from "vitest";
import { cssDelta, interpolateAnchored, needsRebase, type View } from "./gestureMath";

const screenOf = (v: View, u: { x: number; y: number }) => ({
  x: v.k * u.x + v.x,
  y: v.k * u.y + v.y,
});

describe("interpolateAnchored", () => {
  it("returns the endpoints at t=0 and t=1", () => {
    const a = { x: 10, y: -5, k: 1 };
    const b = { x: -40, y: 22, k: 3 };
    expect(interpolateAnchored(a, b, 0)).toEqual(a);
    expect(interpolateAnchored(a, b, 1)).toEqual(b);
  });

  it("keeps the zoom anchor fixed on screen for the whole animation", () => {
    // d3-style wheel zoom about screen point p: graph point under p stays put.
    const a = { x: 30, y: 50, k: 1.5 };
    const p = { x: 400, y: 300 };
    const u = { x: (p.x - a.x) / a.k, y: (p.y - a.y) / a.k };
    const k1 = 4.2;
    const b = { k: k1, x: p.x - k1 * u.x, y: p.y - k1 * u.y };
    for (const t of [0.1, 0.33, 0.5, 0.8]) {
      const v = interpolateAnchored(a, b, t);
      const s = screenOf(v, u);
      expect(s.x).toBeCloseTo(p.x, 6);
      expect(s.y).toBeCloseTo(p.y, 6);
    }
  });

  it("interpolates zoom geometrically", () => {
    const v = interpolateAnchored({ x: 0, y: 0, k: 1 }, { x: 0, y: 0, k: 4 }, 0.5);
    expect(v.k).toBeCloseTo(2, 9);
  });

  it("blends a pure pan linearly", () => {
    const v = interpolateAnchored({ x: 0, y: 0, k: 2 }, { x: 100, y: -50, k: 2 }, 0.25);
    expect(v).toEqual({ k: 2, x: 25, y: -12.5 });
  });
});

describe("cssDelta", () => {
  it("is the identity when nothing moved", () => {
    const v = { x: 12, y: 7, k: 2 };
    expect(cssDelta(v, v)).toEqual({ s: 1, tx: 0, ty: 0 });
  });

  it("maps rendered screen positions to shown screen positions", () => {
    const rendered = { x: 20, y: 10, k: 2 };
    const shown = { x: -30, y: 45, k: 5 };
    const d = cssDelta(rendered, shown);
    const u = { x: 17, y: -3 };
    const before = screenOf(rendered, u);
    const after = screenOf(shown, u);
    expect(d.s * before.x + d.tx).toBeCloseTo(after.x, 9);
    expect(d.s * before.y + d.ty).toBeCloseTo(after.y, 9);
  });
});

describe("needsRebase", () => {
  const size = { w: 1000, h: 600 };
  const margin = { x: 500, y: 300 };

  it("does not rebase while the viewport is covered", () => {
    expect(needsRebase({ s: 1, tx: 0, ty: 0 }, size, margin, 4)).toBe(false);
    expect(needsRebase({ s: 1, tx: 400, ty: -200 }, size, margin, 4)).toBe(false);
    expect(needsRebase({ s: 0.5, tx: 250, ty: 150 }, size, margin, 4)).toBe(false); // exactly covered
  });

  it("rebases when zooming out reveals uncovered area", () => {
    expect(needsRebase({ s: 0.4, tx: 300, ty: 180 }, size, margin, 4)).toBe(true);
  });

  it("rebases when panning past the margin", () => {
    expect(needsRebase({ s: 1, tx: 600, ty: 0 }, size, margin, 4)).toBe(true);
  });

  it("rebases when magnified past the blur limit", () => {
    expect(needsRebase({ s: 4.5, tx: -2000, ty: -1000 }, size, margin, 4)).toBe(true);
  });
});
