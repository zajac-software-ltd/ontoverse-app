import { describe, expect, it } from "vitest";
import { type CullItem, createViewportCuller } from "./viewportCulling";

const area = { x: 0, y: 0, width: 1000, height: 800 };

/** Stands in for the DOM: what each slot in the parent currently holds. */
function createDom() {
  const slots: object[] = [];
  let swaps = 0;
  const createNode = () => {
    const node = {
      replaceWith(other: unknown) {
        swaps++;
        slots[slots.indexOf(node)] = other as object;
      },
    };
    return node;
  };

  function item(x: number, y: number, r = 5, isLabel = false) {
    const element = createNode();
    slots.push(element);
    return { element, x, y, r, isLabel, hidden: () => !slots.includes(element) };
  }

  const culler = (items: CullItem[]) =>
    createViewportCuller(items, area, createNode);

  return { slots, item, culler, swaps: () => swaps };
}

describe("createViewportCuller", () => {
  it("removes what is outside the view", () => {
    const { item, culler } = createDom();
    const inside = item(500, 400);
    const outside = item(3000, 400);
    const cull = culler([inside, outside]);

    cull({ x: 0, y: 0, k: 1 });
    expect(inside.hidden()).toBe(false);
    expect(outside.hidden()).toBe(true);
  });

  it("follows pan and zoom", () => {
    const { item, culler } = createDom();
    const node = item(3000, 400);
    const cull = culler([node]);

    cull({ x: 0, y: 0, k: 1 });
    expect(node.hidden()).toBe(true);
    cull({ x: -2500, y: 0, k: 1 });
    expect(node.hidden()).toBe(false);
    cull({ x: 0, y: 0, k: 0.25 });
    expect(node.hidden()).toBe(false);
  });

  it("puts elements back in the same order", () => {
    const { slots, item, culler } = createDom();
    const items = [item(3000, 400), item(500, 400), item(3100, 400)];
    const cull = culler(items);

    cull({ x: 0, y: 0, k: 1 });
    cull({ x: 0, y: 0, k: 0.25 });
    expect(slots).toEqual(items.map(({ element }) => element));
  });

  it("keeps a large circle whose centre is outside", () => {
    const { item, culler } = createDom();
    const circle = item(1500, 400, 600);
    culler([circle])({ x: 0, y: 0, k: 1 });
    expect(circle.hidden()).toBe(false);
  });

  it("keeps a label that may reach into view", () => {
    const { item, culler } = createDom();
    const near = item(1300, 400, 5, true);
    const far = item(1500, 400, 5, true);
    culler([near, far])({ x: 0, y: 0, k: 1 });
    expect(near.hidden()).toBe(false);
    expect(far.hidden()).toBe(true);
  });

  it("removes what draws nothing, until it has something again", () => {
    const { item, culler } = createDom();
    let blank = true;
    const node = item(500, 400);
    const cull = culler([{ ...node, isBlank: () => blank }]);

    cull({ x: 0, y: 0, k: 1 });
    expect(node.hidden()).toBe(true);
    blank = false;
    cull({ x: 0, y: 0, k: 1 });
    expect(node.hidden()).toBe(false);
  });

  it("touches an element only when its visibility changes", () => {
    const { item, culler, swaps } = createDom();
    const cull = culler([item(3000, 400)]);
    cull({ x: 0, y: 0, k: 1 });
    cull({ x: 1, y: 0, k: 1 });
    expect(swaps()).toBe(1);
  });
});
