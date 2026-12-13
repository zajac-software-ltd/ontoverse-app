import { fakeLabel } from "./fakeLabels";
import { createScene, type Scene, type SceneNode } from "./graphScene";

/** Side of the square world the fake circles are packed into. */
export const WORLD_SIZE = 4000;

const GROUP_COUNT = 40;
const ITEMS_PER_SUBGROUP = 60;

/** Deterministic PRNG (mulberry32), so every run draws the same scene. */
function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A scene of exactly `itemCount` items in two levels of nested collections. */
export function createFakeScene(itemCount: number): Scene {
  const next = random(1);
  const groups: SceneNode[] = Array.from({ length: GROUP_COUNT }, (_, i) => ({
    graphLevel: 1,
    title: fakeLabel(i),
    children: [],
  }));
  let remaining = itemCount;
  let id = 0;
  while (remaining > 0) {
    const size = Math.min(remaining, 1 + Math.floor(next() * ITEMS_PER_SUBGROUP * 2));
    groups[Math.floor(next() * GROUP_COUNT)]!.children!.push({
      graphLevel: 2,
      title: fakeLabel(id),
      collectionLeaf: true,
      children: Array.from({ length: size }, () => ({ value: 1, label: fakeLabel(id++) })),
    });
    remaining -= size;
  }
  return createScene(
    { children: groups.filter((group) => group.children!.length) },
    { size: [WORLD_SIZE, WORLD_SIZE], padding: 1 },
  );
}
