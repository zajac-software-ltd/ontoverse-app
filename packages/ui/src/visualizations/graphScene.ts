import { hierarchy, pack } from "d3";

/** The SVG graph's pack size (HierarchyGraph), so both views lay out identically. */
export const GRAPH_SIZE: [number, number] = [3840, 2160];

/** The parts of a graph tree node the canvas view reads. */
export interface SceneNode {
  id?: number;
  props?: unknown;
  value?: number;
  title?: string;
  label?: string;
  titleInLines?: string[];
  color?: string;
  graphLevel?: number;
  typeNumber?: number;
  collectionLeaf?: boolean;
  children?: SceneNode[];
}

export interface SceneCircle {
  /** Unique within the scene (an item cloned into two collections has two). */
  id: number;
  /** Id of the graph node; -1 for generated data. */
  nodeId: number;
  /** Id the app selects items by: shared by all copies of one item. */
  itemId: number;
  x: number;
  y: number;
  r: number;
  /** Collection depth used for label styling; 0 for items. */
  level: number;
  label: string;
  color?: string;
}

export interface Scene {
  bounds: { x: number; y: number; width: number; height: number };
  /** Collections, outermost first, without the root. */
  groups: SceneCircle[];
  items: SceneCircle[];
  /** Every node; `fill` marks the collections whose area counts towards density. */
  contourPoints: { x: number; y: number; r: number; fill: boolean }[];
}

type PackOptions = { size?: [number, number]; padding?: number };

/** The packed hierarchy, with the same weighting and (lack of) sorting as HierarchyGraph. */
export function packTree(tree: SceneNode, { size = GRAPH_SIZE, padding = 0 }: PackOptions = {}) {
  const root = hierarchy<SceneNode>(tree).sum((node) => (node.value ?? 0) * 10);
  return pack<SceneNode>().size(size).padding(padding)(root);
}

export function createScene(tree: SceneNode, options: PackOptions = {}): Scene {
  const size = options.size ?? GRAPH_SIZE;
  const packed = packTree(tree, options);

  const scene: Scene = {
    bounds: { x: 0, y: 0, width: size[0], height: size[1] },
    groups: [],
    items: [],
    contourPoints: [],
  };
  let id = 0;
  packed.each(({ x, y, r, depth, data }) => {
    // Items are the leaves without a collection type; an empty collection is not one.
    const isItem = data.typeNumber === undefined ? !data.children : data.typeNumber > 1;
    scene.contourPoints.push({ x, y, r, fill: Boolean(data.collectionLeaf) });
    if (depth === 0) return;
    const nodeId = data.id ?? -1;
    const { itemID } = (data.props ?? {}) as { itemID?: number };
    const circle = { id: id++, nodeId, itemId: itemID || nodeId, x, y, r, color: data.color };
    if (isItem) {
      scene.items.push({ ...circle, level: 0, label: data.label || data.titleInLines?.[0] || "" });
    } else {
      scene.groups.push({ ...circle, level: data.graphLevel ?? depth, label: data.title ?? "" });
    }
  });
  return scene;
}
