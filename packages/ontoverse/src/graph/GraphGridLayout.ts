import {
  Selection,
  ZoomBehavior,
  ZoomTransform,
  drag,
  select,
  zoom,
  zoomIdentity,
  zoomTransform,
} from "d3";
import { GRAPH_CONFIG } from "./GraphConfig";
import {
  BranchNodeByD3,
  GraphData,
  NodeKind,
  RichGraphData,
  TreeNode,
} from "@/model/GraphDataModel";
import { HierarchyGraph } from "./hierarchy/HierarchyGraph";
import { Point, renderContoursByDencity } from "./contourLines/contourLines";
import { SelectionSource as RenderSelectionSource } from "./hierarchy/renderSelection";
import { SelectionSource, type SharedSelection } from "@/lib/state/sharedSelection";
import { setCurrentSharedSelection } from "@/lib/state/appSelection";
import { getItemId } from "@/model/nodeIdentity";
import { ZoomStore, useZoomStore } from "@/model/store/zoomStore";
import { AppBranchNode, useRichDataStore } from "@/lib/items/app-types";
import {
  SVGGraphBGGroupSelection,
  useSvgElemsStore,
} from "@/model/store/svgElemsStore";
import {
  BBox,
  getPositionsBoundingBox,
  zoomToRectangle,
  zoomToTopic,
  zoomToTopics,
  zoomWithTransform,
} from "./hierarchy/utils/zoomUtils";
import { setPersistentEdgeClickHandler } from "./hierarchy/utils/persistentEdgeInteraction";
import type { Edge } from "@/model/GraphDataModel";
import { applyGraphRuntimeSettings } from "./graphRuntimeSettings";
import { useGraphRuntimeSettingsStore } from "@/model/store/graphRuntimeSettingsStore";
import { useConnectionFilterStore } from "@/model/store/connectionFilterStore";
import { useLabelVisibilityStore } from "@/model/store/labelVisibilityStore";
import type { LabelVisibilityMode } from "./labelVisibility";
import type { ConnectionEdgePredicate } from "./connectionVisibility";
import {
  GraphRuntime,
  forEachGraphRuntime,
  registerGraphRuntime,
} from "./GraphRuntime";
import {
  clearPrimaryGraphRuntime,
  getActiveRuntime,
  runInGraphRuntime,
  setPrimaryGraphRuntime,
} from "./runtimeBridge";
import { createEmptySvgElemsSnapshot } from "./runtimeState";
import { cancelDeferredRender, scheduleDeferredRender } from "./deferredRender";
import {
  GESTURE_CLASS,
  ZOOM_HOST_CLASS,
  getRasterMargin,
  getZoomTarget,
  isRasterZoomEnabled,
  previewCssTransform,
} from "./rasterZoom";
import { createInputLock } from "./inputLock";
import { debounce } from "@/lib/utils/debounce";
// import { debounce } from "@/lib/utils/miscUtils";

/**
 * How long the view must be still after a gesture before the vectors are
 * redrawn. d3 already waits 150ms after the last wheel step; this adds to it, so
 * that a pause between two wheel clicks does not start a redraw.
 */
const REDRAW_DELAY_MS = 500;

/** Background behind the graph. */
export const GRAPH_BACKGROUND_COLOR = "rgb(0,56,101)";

type SVGCallFunction = (
  selection: Selection<SVGSVGElement, unknown, HTMLElement, any>,
  ...args: any[]
) => void;

export type NodeClickEvent = (
  lastSelectedNodeData: any,
  nodesSelectionIds: []
) => void;

/**
 * Per-graph D3 engine state (svg / root group / zoom behavior / hierarchy /
 * zoom transforms) now lives on the {@link GraphRuntime} instance and is reached
 * through the active-runtime bridge (see runtimeBridge.ts). Every engine pass and
 * D3 event handler runs inside `runInGraphRuntime(runtime, ...)`.
 */

const getAllNodesList = (tree: BranchNodeByD3): BranchNodeByD3[] => {
  if (tree === null) {
    return [];
  }

  const { children, ...node } = tree;
  const flattenNodes: BranchNodeByD3[] = [node as BranchNodeByD3];

  children?.forEach((treeBranch) => {
    if ((treeBranch as unknown as TreeNode).collectionLeaf) {
      flattenNodes.push(treeBranch as BranchNodeByD3);
    } else {
      flattenNodes.push(...getAllNodesList(treeBranch));
    }
  });
  return flattenNodes;
};

export const initGraph = (
  runtime: GraphRuntime,
  graphData: GraphData | null,
  onNodeClick: (targetNode: BranchNodeByD3) => void,
  onConnectionClick: (edge: Edge) => void,
  debouncedUrlQueryUpdate: (event: any) => void
) => {
  setPersistentEdgeClickHandler(onConnectionClick);
  const containerDiv = document.getElementById(runtime.containerId);

  if (!graphData || !graphData.nodes?.length || !containerDiv) {
    if (!containerDiv) return console.error("containerDiv should be existant!");
    return;
  }

  // Keep the registry pointing at the live instance (a memoized runtime may have
  // been evicted by a prior remount cleanup) and mark it the interactive/visible
  // graph for decoupled UI (zoom widget, filter toggles).
  registerGraphRuntime(runtime);
  setPrimaryGraphRuntime(runtime);

  runInGraphRuntime(runtime, () => {
    // Idempotent (re)build: drop any svg still in this container so a re-init
    // (StrictMode remount, graphData change) never stacks a second graph even if
    // the snapshot ref desynced from the DOM during interleaved multi-graph passes.
    containerDiv
      .querySelectorAll(`svg, .${ZOOM_HOST_CLASS}`)
      .forEach((el) => el.remove());

    const viewportWidth = containerDiv.clientWidth;
    const viewportHeight = containerDiv.clientHeight;

    const rasterZoom = isRasterZoomEnabled();
    const container = select("#" + runtime.containerId);
    /* Holds the zoom behaviour and clips the <svg> while it is transformed. */
    const parent = rasterZoom
      ? container
          .append("div")
          .attr("class", ZOOM_HOST_CLASS)
          .style("width", "100%")
          .style("height", "100%")
          .style("position", "relative")
          .style("overflow", "hidden")
          .style("background", GRAPH_BACKGROUND_COLOR)
      : container;

    // Raster mode draws beyond the viewport on every side.
    const margin = rasterZoom ? getRasterMargin() : 0;
    const marginX = Math.round(viewportWidth * margin);
    const marginY = Math.round(viewportHeight * margin);
    const svgWidth = viewportWidth + 2 * marginX;
    const svgHeight = viewportHeight + 2 * marginY;

    /** Creates the <svg> element where this graph is drawn. */
    const svg = parent
      .append("svg")
      .attr("width", svgWidth)
      .attr("height", svgHeight)
      // Starts at minus the margin, so graph coordinates stay viewport ones.
      .attr("viewBox", [-marginX, -marginY, svgWidth, svgHeight])
      .attr("data-view-width", viewportWidth)
      .attr("data-view-height", viewportHeight)
      .attr("preserveAspectRatio", "xMinYMin meet")
      .style("background", GRAPH_BACKGROUND_COLOR) as Selection<
      SVGSVGElement,
      unknown,
      HTMLElement,
      any
    >;

    if (rasterZoom) {
      svg
        .style("position", "absolute")
        .style("left", `${-marginX}px`)
        .style("top", `${-marginY}px`)
        .style("max-width", "none")
        // Permanent: creating the bitmap when a gesture starts would stall it.
        .style("will-change", "transform");
    }

    useSvgElemsStore.setState({ svg });

    /**
     * Per-graph zoom & panning behavior. Created up front (before the initial
     * zoom-to-fit) so zoomToRectangle/zoomWithTransform below can use it.
     */
    const d3ZoomBehavior = zoom<SVGSVGElement, unknown>();
    useZoomStore.setState({ d3ZoomBehavior });
    getZoomTarget(svg).call(d3ZoomBehavior);

    /** The root group encompassing the graph, to which zoom is applied. */
    const rootSVGGroup = svg.append("g").attr("class", "root-chart");
    useSvgElemsStore.setState({
      graphBgSVGGroup: rootSVGGroup
        .append("g")
        .attr("class", "contour-lines")
        .style("display", GRAPH_CONFIG.showContourLines ? null : "none"),
    });

    const hierarchyGraph = new HierarchyGraph(
      graphData,
      onNodeClick,
      rootSVGGroup
    );
    runtime.hierarchy = hierarchyGraph;

    const rootNode = hierarchyGraph.getRootNode();
    const allNodeList = rootNode.descendants() as unknown as BranchNodeByD3[];

    useConnectionFilterStore
      .getState()
      .updateFromPackGraph(graphData, allNodeList);

    useRichDataStore.getState().setRichData(allNodeList as AppBranchNode[]);

    // Build this graph's id-based selection resolver from the packed data.
    runtime.rebuildSelectionIndex(graphData);

    const positionsBBox: BBox = getPositionsBoundingBox(
      allNodeList.map(({ x, y }) => ({ x, y }))
    );
    const { x, y, k } = useZoomStore.getState();

    if (isNaN(x) || isNaN(y) || isNaN(k) || (x === 0 && y === 0 && k === 0)) {
      zoomToRectangle(positionsBBox);
    } else {
      zoomWithTransform(x, y, k);
    }

    /** Render contours. */
    if (GRAPH_CONFIG.showContourLines) {
      scheduleDeferredRender(runtime.containerId, () => {
        runInGraphRuntime(runtime, () => {
          // The graph may have been torn down meanwhile: nothing to draw into.
          const bgGroup = useSvgElemsStore.getState().graphBgSVGGroup;
          if (!bgGroup || !bgGroup.node()?.isConnected) return;
          const points: Point[] = allNodeList.map((node) => ({
            x: Math.round(node.x - positionsBBox.x0),
            y: Math.round(node.y - positionsBBox.y0),
            z: (node.data.graphLevel || 0.5) * 10,
            r: node.r,
            isTopic: node.data.collectionLeaf,
          }));
          renderContoursByDencity(
            points,
            bgGroup as SVGGraphBGGroupSelection,
            positionsBBox.x0,
            positionsBBox.y0,
          );
        });
      }, 5000);
    }

    // Captured per graph via the closures below (was module-level state).
    // The transform the SVG content is currently drawn at (differs from the
    // view only in raster mode), and the zoom level it was last styled for.
    let drawnTransform: ZoomTransform = zoomIdentity;
    let styledZoomLevel: number | undefined;
    // Whether the current gesture has changed the view.
    let viewMoved = false;
    const inputLock = createInputLock();

    function previewZoom(transform: ZoomTransform) {
      svg
        // The viewport's top-left corner, which the margin puts inside the svg.
        .style("transform-origin", `${marginX}px ${marginY}px`)
        .style("transform", previewCssTransform(drawnTransform, transform));
    }

    /**
     * Redraw the graph at `transform`: restyle and hide colliding labels. It is
     * all one synchronous step, so the browser paints only the finished result;
     * in raster mode the bitmap stays on screen until then.
     */
    function commitZoom(transform: ZoomTransform) {
      // Restyling and collisions are expensive: take no input until painted.
      inputLock.lockUntilPainted();
      drawnTransform = transform;
      rootSVGGroup.attr("transform", transform.toString());
      // Must be gone before labels are measured for collisions.
      svg.style("transform", null).classed(GESTURE_CLASS, false);
      // Hover changes were ignored during the gesture.
      hierarchyGraph.clearHover();
      // Saved here rather than on every gesture event, which would re-render
      // its subscribers each time. Before restyling: sizes are read from it.
      useZoomStore.setState({ zoomLevel: transform.k });
      if (transform.k !== styledZoomLevel) {
        styledZoomLevel = transform.k;
        hierarchyGraph.updateOnZoomChange(transform.k);
      }
      // Also after a pan, which brings unchecked labels into view.
      hierarchyGraph.runCollisionCheck();
    }

    const debouncedCommit = debounce((transform: ZoomTransform) => {
      if (runtime.hierarchy !== hierarchyGraph) return;
      viewMoved = false;
      runInGraphRuntime(runtime, () => commitZoom(transform));
    }, REDRAW_DELAY_MS);

    /* A new gesture puts off a redraw that is still waiting. */
    function handleZoomStart() {
      debouncedCommit.clear();
    }

    function handleZoomUpdate(e: any) {
      if (runtime.hierarchy !== hierarchyGraph) return;
      viewMoved = true;
      debouncedCommit.clear();
      svg.classed(GESTURE_CLASS, true);
      hierarchyGraph.cancelCollisionCheck();
      runInGraphRuntime(runtime, () => {
        const transform = e.transform as ZoomTransform;
        // Only the view follows the gesture; redrawing waits for its end.
        if (rasterZoom) previewZoom(transform);
        else rootSVGGroup.attr("transform", transform.toString());
      });
      debouncedUrlQueryUpdate(e);
    }

    function handleZoomEnd(e: any) {
      // A click without movement also ends a gesture: nothing to redraw then.
      if (viewMoved) debouncedCommit(e.transform);
      debouncedUrlQueryUpdate(e);
    }

    /* d3's default filter, plus the lock. */
    d3ZoomBehavior.filter(
      (event: any) =>
        !inputLock.blocks(event) &&
        (!event.ctrlKey || event.type === "wheel") &&
        !event.button,
    );
    // A wheel event d3 ignores would otherwise scroll or zoom the whole page.
    getZoomTarget(svg).on(
      "wheel.lock",
      (event: WheelEvent) => {
        if (inputLock.blocks(event)) event.preventDefault();
      },
      { passive: false },
    );

    (d3ZoomBehavior as unknown as ZoomBehavior<Element, unknown>)
      .scaleExtent([GRAPH_CONFIG.minZoom, GRAPH_CONFIG.maxZoom])
      .on("start", handleZoomStart)
      .on("zoom", handleZoomUpdate)
      .on("end", handleZoomEnd);

    applyGraphRuntimeSettings(useGraphRuntimeSettingsStore.getState().settings);
  });
};

/**
 * Apply an app-global selection to every live graph. Each graph renders it in
 * its own runtime context, which is what reflects a selection made in one graph
 * across all other graphs/views.
 */
/**
 * Apply the app-global {@link SharedSelection} to every mounted graph.
 *
 * Each graph resolves the id-based selection to ITS OWN local D3 nodes/edges
 * (via canonical item ids / node ids), so selecting in one graph highlights the
 * same entities in every other graph (cross-graph shared selection). Selection
 * is app-global; only zoom/render is per-graph.
 */
export const markSelectionOnAllGraphs = (shared: SharedSelection) => {
  setCurrentSharedSelection(shared);
  forEachGraphRuntime((runtime) => {
    runInGraphRuntime(runtime, () => {
      const hierarchy = runtime.hierarchy;
      if (!hierarchy) return;
      const descendants = hierarchy
        .getRootNode()
        .descendants() as unknown as BranchNodeByD3[];

      const selectedItemIds = new Set(shared.itemIds);
      const clonesSelection = descendants.filter(
        (d) =>
          d.data.typeNumber !== NodeKind.Collection &&
          selectedItemIds.has(getItemId(d)),
      );

      let lastSelectedNodeData: BranchNodeByD3 | undefined;
      let lastSelectedNodeClones: BranchNodeByD3[] = [];
      const last = shared.lastSelected;
      if (last?.kind === "item") {
        lastSelectedNodeClones = descendants.filter(
          (d) =>
            d.data.typeNumber !== NodeKind.Collection &&
            getItemId(d) === last.itemId,
        );
        // Prefer the exact clone the user clicked (origin graph) for focus.
        const originClone =
          last.originGraphId === runtime.graphId && last.originNodeId != null
            ? descendants.find((d) => d.data.id === last.originNodeId)
            : undefined;
        lastSelectedNodeData = originClone ?? lastSelectedNodeClones[0];
      }

      const selectedConnection = shared.connection
        ? {
            edgeId: -1,
            connectionType: shared.connection.connectionType,
            sourceId: shared.connection.sourceId,
            targetId: shared.connection.targetId,
          }
        : undefined;

      // List rows and connection-detail chips dispatch FILTER so the camera
      // moves to the selection. Graph clicks stay GRAPH (already in view).
      const fromFilter = shared.selectionSource === SelectionSource.FILTER;

      hierarchy.setSelection({
        lastSelectedNodeData,
        lastSelectedNodeClones,
        clonesSelection,
        selectedConnection,
        selectionSource: fromFilter
          ? RenderSelectionSource.FILTER_PANEL
          : RenderSelectionSource.GRAPH,
      });

      // Connection zoom wins over item zoom: selecting a link from the details
      // list should frame both endpoints, not stay on the current item.
      if (fromFilter && clonesSelection.length > 0 && !shared.connection) {
        zoomToRectangle(
          getPositionsBoundingBox(clonesSelection.map(({ x, y }) => ({ x, y }))),
        );
      }

      if (last?.kind === "collection") {
        const collNode = descendants.find((d) => d.data.id === last.collectionId);
        if (collNode) zoomToTopic(collNode);
      }

      const connection = shared.connection;
      if (connection) {
        const endpoints = descendants.filter(
          (d) =>
            d.data.id === connection.sourceId ||
            d.data.id === connection.targetId,
        );
        if (endpoints.length === 1) zoomToTopic(endpoints[0]);
        else if (endpoints.length > 1) zoomToTopics(endpoints);
      }
    });
  });
};

export const navigateToNodes = (nodes: BranchNodeByD3[]) => {
  if (nodes.length === 0) return;
  const runtime = getActiveRuntime();
  const run = () =>
    zoomToRectangle(
      getPositionsBoundingBox(nodes.map(({ x, y }) => ({ x, y })))
    );
  if (runtime) runInGraphRuntime(runtime, run);
  else run();
};

/**
 * Toggle "show all" (vs "show connected only") across every graph.
 *
 * `showAll` lives both in the global store (read by React components like the
 * filter panel/toggle) and in each graph runtime's connectionFilter snapshot
 * (hydrated into the global store during every engine pass). Updating only the
 * global store is lost the moment the next `runInGraphRuntime` pass re-hydrates
 * from the stale runtime snapshot, so we must write the runtime snapshots too
 * before rendering.
 */
export function setShowAllOnAllGraphs(next: boolean): void {
  useConnectionFilterStore.getState().setShowAll(next);
  forEachGraphRuntime((runtime) => {
    runtime.connectionFilter = { ...runtime.connectionFilter, showAll: next };
  });
  refreshHierarchyZoomDependantRendering();
}

/**
 * Restrict pack-graph labels to items, collections, or both. The mode lives in
 * a global store (not a per-graph snapshot), so writing it once and refreshing
 * every graph is enough.
 */
export function setLabelVisibilityOnAllGraphs(mode: LabelVisibilityMode): void {
  useLabelVisibilityStore.getState().setMode(mode);
  refreshHierarchyZoomDependantRendering();
}

/**
 * Recompute "connected only" visibility for a set of configured custom edge
 * types. An empty list means every type counts towards being connected.
 */
export function setConnectionFilterTypesOnAllGraphs(
  connectionTypes: string[],
): void {
  forEachGraphRuntime((runtime) => {
    runInGraphRuntime(runtime, () => {
      const descendants =
        (runtime.hierarchy
          ?.getRootNode()
          .descendants() as unknown as BranchNodeByD3[] | undefined) ?? [];
      useConnectionFilterStore
        .getState()
        .updateFromPackGraph(runtime.graphData, descendants, connectionTypes);
    });
  });
  // Also update the global snapshot when no graph is mounted yet.
  if (!getActiveRuntime()) {
    useConnectionFilterStore.setState({ connectionTypes });
  }
  refreshHierarchyZoomDependantRendering();
}

/**
 * Set (or clear with `null`) an app-supplied extra filter on custom
 * connections, e.g. "created by one of these users", on every graph. Combines
 * with the type filter: an edge must pass both to count as a connection.
 * Written into each runtime's snapshot (like `showAll`) so the next engine pass
 * does not re-hydrate the old predicate.
 */
export function setConnectionEdgePredicateOnAllGraphs(
  edgePredicate: ConnectionEdgePredicate | null,
): void {
  forEachGraphRuntime((runtime) => {
    runInGraphRuntime(runtime, () => {
      const store = useConnectionFilterStore.getState();
      useConnectionFilterStore.setState({ edgePredicate });
      const descendants =
        (runtime.hierarchy
          ?.getRootNode()
          .descendants() as unknown as BranchNodeByD3[] | undefined) ?? [];
      store.updateFromPackGraph(runtime.graphData, descendants);
    });
  });
  if (!getActiveRuntime()) {
    useConnectionFilterStore.setState({ edgePredicate });
  }
  refreshHierarchyZoomDependantRendering();
}

/** Re-apply zoom-dependent rendering (edge stroke width, labels, etc.) on every graph. */
export function refreshHierarchyZoomDependantRendering(): void {
  forEachGraphRuntime((runtime) => {
    runInGraphRuntime(runtime, () => {
      const k = useZoomStore.getState().zoomLevel;
      runtime.hierarchy?.updateOnZoomChange(k);
    });
  });
}

/** Re-apply collection filter outline on the topic circle across every graph. */
export function refreshCollectionFilterHighlight(): void {
  forEachGraphRuntime((runtime) => {
    runInGraphRuntime(runtime, () => {
      runtime.hierarchy?.refreshCollectionFilterHighlight();
    });
  });
}

/** Remove a single graph's SVG and reset its engine state (keeps the runtime registered). */
export const destroyGraph = (runtime: GraphRuntime) => {
  cancelDeferredRender(runtime.containerId);
  runtime.hierarchy?.cancelCollisionCheck();
  setPersistentEdgeClickHandler(undefined);
  // Remove this graph's svg from the DOM (via the snapshot ref, plus any orphan
  // svg left in the container after an interleaved multi-graph race).
  runtime.svgElems.svg?.remove();
  const container = document.getElementById(runtime.containerId);
  container
    ?.querySelectorAll(`svg, .${ZOOM_HOST_CLASS}`)
    .forEach((el) => el.remove());
  // Reset per-graph state directly. We intentionally do NOT round-trip through the
  // global capture path: captureIntoGraphRuntime now refuses to clobber a live
  // runtime with an empty global, so an explicit reset is the correct way to clear.
  runtime.svgElems = createEmptySvgElemsSnapshot();
  runtime.hierarchy = null;
  // If the globals currently mirror this (now torn-down) runtime, blank them so a
  // decoupled read (zoom widget, etc.) can't touch removed selections.
  if (getActiveRuntime() === runtime) {
    useSvgElemsStore.setState(createEmptySvgElemsSnapshot(), true);
  }
  clearPrimaryGraphRuntime(runtime);
};
