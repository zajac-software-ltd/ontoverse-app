import {
  Selection,
  ZoomBehavior,
  ZoomTransform,
  drag,
  select,
  zoom,
  easeCubicInOut,
  easeCubicOut,
  zoomIdentity,
  zoomTransform,
} from "d3";
import { GRAPH_CONFIG } from "./GraphConfig";
import { gestureZoom, getZoomHost } from "./gestureZoom";
import { perfTrace } from "../lib/perfTrace";
import {
  cssDelta,
  interpolateAnchored,
  needsRebase,
  type View,
} from "./gestureMath";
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
import { hideLongerTextOnCollision } from "./hierarchy/utils/LabelsUtils";
import { debounce } from "@/lib/utils/debounce";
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
// import { debounce } from "@/lib/utils/miscUtils";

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

/** Per-graph teardown of gesture animation state, keyed by container id. */
const gestureCleanups = new Map<string, () => void>();

export const initGraph = (
  runtime: GraphRuntime,
  graphData: GraphData | null,
  onNodeClick: (targetNode: BranchNodeByD3) => void,
  onConnectionClick: (edge: Edge) => void,
  debouncedUrlQueryUpdate: (event: any) => void
) => {
  perfTrace.since("react: setGraphData → initGraph start", "graphData:set");
  const lap = perfTrace.lapper();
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
    containerDiv.querySelectorAll("svg").forEach((el) => el.remove());

    const viewportWidth = containerDiv.clientWidth;
    const viewportHeight = containerDiv.clientHeight;

    // Overscan: with gestureZoom the <svg> is drawn larger than the visible
    // area (extra margin on every side) so a moving bitmap has content around the
    // viewport. The user-space origin stays at the container's top-left corner,
    // so all zoom maths is unchanged; the width/height ATTRIBUTES stay the visible
    // size (zoomToRectangle reads them), only CSS enlarges the element.
    const overscanX = gestureZoom.enabled
      ? Math.round(viewportWidth * gestureZoom.overscan)
      : 0;
    const overscanY = gestureZoom.enabled
      ? Math.round(viewportHeight * gestureZoom.overscan)
      : 0;

    /** Creates the <svg> element where this graph is drawn. */
    const svg = select("#" + runtime.containerId)
      .append("svg")
      .attr("width", viewportWidth)
      .attr("height", viewportHeight)
      .attr("viewBox", [
        -overscanX,
        -overscanY,
        viewportWidth + 2 * overscanX,
        viewportHeight + 2 * overscanY,
      ])
      .attr("preserveAspectRatio", "xMinYMin meet")
      .style("background", GRAPH_BACKGROUND_COLOR) as Selection<
      SVGSVGElement,
      unknown,
      HTMLElement,
      any
    >;
    if (gestureZoom.enabled) {
      svg
        .style("display", "block")
        .style("width", `${viewportWidth + 2 * overscanX}px`)
        .style("height", `${viewportHeight + 2 * overscanY}px`)
        .style("margin", `${-overscanY}px 0 0 ${-overscanX}px`)
        // The CSS transform pivots on the graph-space origin (= container corner).
        .style("transform-origin", `${overscanX}px ${overscanY}px`);
    }

    useSvgElemsStore.setState({ svg });

    /**
     * Per-graph zoom & panning behavior. Created up front (before the initial
     * zoom-to-fit) so zoomToRectangle/zoomWithTransform below can use it.
     */
    const d3ZoomBehavior = zoom<SVGSVGElement, unknown>();
    useZoomStore.setState({ d3ZoomBehavior });
    // With gestureZoom the zoom host is the container, so the <svg> can be moved
    // by CSS during a gesture without disturbing d3-zoom's pointer coordinates.
    const zoomHost = getZoomHost(svg);
    if (gestureZoom.enabled) {
      containerDiv.style.overflow = "hidden";
      // Area revealed while the bitmap is moved/scaled matches the graph.
      containerDiv.style.background = GRAPH_BACKGROUND_COLOR;
    }
    zoomHost.call(d3ZoomBehavior);
    // The container outlives the <svg> across re-inits: start from identity so
    // d3's stored transform matches the fresh root group.
    zoomHost.call(d3ZoomBehavior.transform, zoomIdentity);

    /** The root group encompassing the graph, to which zoom is applied. */
    const rootSVGGroup = svg.append("g").attr("class", "root-chart");
    useSvgElemsStore.setState({
      graphBgSVGGroup: rootSVGGroup
        .append("g")
        .attr("class", "contour-lines")
        .style("display", GRAPH_CONFIG.showContourLines ? null : "none"),
    });

    lap("init: svg, zoom & container setup");
    const hierarchyGraph = new HierarchyGraph(
      graphData,
      onNodeClick,
      rootSVGGroup
    );
    runtime.hierarchy = hierarchyGraph;
    lap("init: HierarchyGraph total (details above)");

    const rootNode = hierarchyGraph.getRootNode();
    const allNodeList = rootNode.descendants() as unknown as BranchNodeByD3[];

    lap("init: descendants()");
    useConnectionFilterStore
      .getState()
      .updateFromPackGraph(graphData, allNodeList);
    lap("init: connection filter store");

    useRichDataStore.getState().setRichData(allNodeList as AppBranchNode[]);
    lap("init: rich data store");

    // Build this graph's id-based selection resolver from the packed data.
    runtime.rebuildSelectionIndex(graphData);
    lap("init: selection index");

    const positionsBBox: BBox = getPositionsBoundingBox(
      allNodeList.map(({ x, y }) => ({ x, y }))
    );
    const { x, y, k } = useZoomStore.getState();

    if (isNaN(x) || isNaN(y) || isNaN(k) || (x === 0 && y === 0 && k === 0)) {
      zoomToRectangle(positionsBBox);
    } else {
      zoomWithTransform(x, y, k);
    }
    lap("init: start initial zoom animation");

    /** Render contours. */
    if (GRAPH_CONFIG.showContourLines) {
      setTimeout(() => {
        runInGraphRuntime(runtime, () => {
          const points: Point[] = allNodeList.map((node) => ({
            x: Math.round(node.x - positionsBBox.x0),
            y: Math.round(node.y - positionsBBox.y0),
            z: (node.data.graphLevel || 0.5) * 10,
            r: node.r,
            isTopic: node.data.collectionLeaf,
          }));
          renderContoursByDencity(
            points,
            useSvgElemsStore.getState()
              .graphBgSVGGroup as SVGGraphBGGroupSelection,
            positionsBBox.x0,
            positionsBBox.y0,
          );
        });
      }, 5000);
    }

    // Captured per graph via the closures below (was module-level state).
    let currentZoomTransform: { k?: number } = {};
    let startZoomTransform: { x?: number; y?: number; k?: number } = {};

    // Zoom-dependent restyling touches every node/label, so it is (a) skipped
    // when the zoom level hasn't changed (pure panning) and (b) coalesced to at
    // most one run per animation frame (legacy per-event path only).
    let lastAppliedK: number | undefined;
    let pendingK = 0;
    let zoomRaf = 0;
    const applyZoomLevel = (k: number) => {
      lastAppliedK = k;
      runInGraphRuntime(runtime, () => {
        runtime.hierarchy?.updateOnZoomChange(k, { collisions: false });
      });
    };
    const scheduleZoomLevelUpdate = (k: number) => {
      pendingK = k;
      if (zoomRaf) return;
      zoomRaf = requestAnimationFrame(() => {
        zoomRaf = 0;
        if (pendingK !== lastAppliedK) applyZoomLevel(pendingK);
      });
    };

    // Legacy path (gestureZoom.enabled === false): collisions after the gesture idles.
    const debouncedCollisionCheck = debounce(() => {
      runInGraphRuntime(runtime, () => {
        hideLongerTextOnCollision();
      });
    }, 300);

    // ---- Gesture ("bitmap while moving") mode -------------------------------
    // Three views are tracked (see gestureMath.ts):
    //   rendered - what the vector graph is currently drawn at (root <g> transform)
    //   target   - where d3-zoom says we are going (updates instantly per event)
    //   shown    - what the user currently sees = rendered + one CSS transform;
    //              for wheel zoom it EASES toward target, otherwise it follows 1:1
    const svgNode = svg.node() as SVGSVGElement;
    let rendered: View = { x: 0, y: 0, k: 1 };
    let target: View = rendered;
    let shown: View = rendered;
    let gestureMoved = false;
    let gestureEnded = true;
    let anim: { from: View; to: View; t0: number; dur: number; ease: (t: number) => number } | null = null;
    let animRaf = 0;
    const viewSize = { w: viewportWidth, h: viewportHeight };
    const overscan = { x: overscanX, y: overscanY };

    const toView = (t: ZoomTransform): View => ({ x: t.x, y: t.y, k: t.k });

    /** Draw the vector graph at `v` and recompute labels/collisions, once. */
    const rerenderVector = (v: View) => {
      rendered = v;
      runInGraphRuntime(runtime, () => {
        rootSVGGroup.attr("transform", `translate(${v.x},${v.y}) scale(${v.k})`);
        useZoomStore.setState({ zoomLevel: v.k });
        if (v.k !== lastAppliedK) applyZoomLevel(v.k);
        // Same task (= same paint) as the restyle, so overlapping labels never show.
        hideLongerTextOnCollision();
      });
    };

    // Blur grows with how stretched the bitmap is (hides pixelation); quantised to
    // 0.5px steps so the browser isn't asked for a new filter on every frame.
    let bitmapBlur = 0;
    let blurResetTimer: ReturnType<typeof setTimeout> | undefined;
    const setBitmapBlur = (scale: number) => {
      const { maxPx, perOctavePx } = gestureZoom.blur;
      if (maxPx <= 0) return;
      const px = Math.min(maxPx, Math.abs(Math.log2(scale)) * perOctavePx);
      const q = Math.round(px * 2) / 2;
      if (q === bitmapBlur) return;
      bitmapBlur = q;
      svgNode.style.filter = q > 0 ? `blur(${q}px)` : "";
    };
    /** Ease the blur out while the freshly rendered vector is revealed. */
    const releaseBitmapBlur = () => {
      if (bitmapBlur <= 0) return;
      const ms = gestureZoom.blur.settleMs;
      bitmapBlur = 0;
      svgNode.style.transition = `filter ${ms}ms ease-out`;
      svgNode.style.filter = "blur(0px)";
      blurResetTimer = setTimeout(() => {
        svgNode.style.transition = "";
        svgNode.style.filter = "";
      }, ms + 40);
    };

    /** Show `shown` by moving the bitmap; re-render first if it can no longer cover the view. */
    const showBitmap = () => {
      let d = cssDelta(rendered, shown);
      if (needsRebase(d, viewSize, overscan, gestureZoom.maxBitmapScale)) {
        svgNode.style.transform = "";
        rerenderVector(shown);
        d = cssDelta(rendered, shown);
      }
      svgNode.style.transform = `translate(${d.tx}px, ${d.ty}px) scale(${d.s})`;
      setBitmapBlur(d.s);
    };

    const finishGesture = () => {
      svgNode.style.transform = "";
      svgNode.style.willChange = "";
      shown = target;
      gestureMoved = false;
      rerenderVector(target);
      releaseBitmapBlur();
    };

    const stopAnim = () => {
      anim = null;
      if (animRaf) cancelAnimationFrame(animRaf);
      animRaf = 0;
    };

    const tick = (now: number) => {
      animRaf = 0;
      if (!anim) return;
      const tau = Math.min(1, (now - anim.t0) / anim.dur);
      shown = interpolateAnchored(anim.from, anim.to, anim.ease(tau));
      if (tau >= 1) anim = null;
      showBitmap();
      if (anim) animRaf = requestAnimationFrame(tick);
      else if (gestureEnded) finishGesture();
    };

    gestureCleanups.set(runtime.containerId, () => {
      stopAnim();
      if (blurResetTimer) clearTimeout(blurResetTimer);
      if (zoomRaf) cancelAnimationFrame(zoomRaf);
    });

    function handleZoomUpdate(e: any) {
      if (gestureZoom.enabled) {
        currentZoomTransform = e.transform;
        target = toView(e.transform as ZoomTransform);
        gestureMoved = true;
        const smooth =
          gestureZoom.smoothMs > 0 && e.sourceEvent?.type === "wheel";
        if (smooth) {
          // First impulse eases in and out; retargeting while moving only eases
          // out (a fresh ease-in on every wheel tick would feel sluggish).
          anim = {
            from: shown,
            to: target,
            t0: performance.now(),
            dur: gestureZoom.smoothMs,
            ease: anim ? easeCubicOut : easeCubicInOut,
          };
          if (!animRaf) animRaf = requestAnimationFrame(tick);
        } else {
          // Drag / touch / programmatic transitions follow the input 1:1.
          stopAnim();
          shown = target;
          showBitmap();
        }
        debouncedUrlQueryUpdate(e);
        return;
      }
      runInGraphRuntime(runtime, () => {
        currentZoomTransform = e.transform;
        const { k } = currentZoomTransform;
        if (k !== undefined) {
          rootSVGGroup.attr(
            "transform",
            (currentZoomTransform as ZoomTransform).toString()
          );
          if (useZoomStore.getState().zoomLevel !== k) {
            useZoomStore.setState({ zoomLevel: k });
          }
          if (k !== lastAppliedK) scheduleZoomLevelUpdate(k);
        }
        debouncedCollisionCheck();
      });
      debouncedUrlQueryUpdate(e);
    }

    function handleZoomStart(e: any) {
      const { x, y, k } = e.transform as ZoomTransform;
      startZoomTransform = { x, y, k };
      if (gestureZoom.enabled) {
        gestureEnded = false;
        // A new gesture cancels a still-running blur fade-out.
        if (blurResetTimer) clearTimeout(blurResetTimer);
        svgNode.style.transition = "";
        // Lets the browser promote the <svg> to its own compositor layer.
        svgNode.style.willChange = "transform";
      }
    }

    function handleZoomEnd(e: any) {
      if (gestureZoom.enabled) {
        gestureEnded = true;
        target = toView(e.transform as ZoomTransform);
        if (!gestureMoved) {
          // A bare click fires start/end without a zoom event: nothing to redo.
          svgNode.style.willChange = "";
        } else if (!anim) {
          // Otherwise the easing animation settles the gesture when it completes.
          finishGesture();
        }
        debouncedUrlQueryUpdate(e);
        return;
      }
      runInGraphRuntime(runtime, () => {
        const currentZoomLevel = e.transform.k;
        if (startZoomTransform.k !== currentZoomLevel) {
          useZoomStore.setState({ zoomLevel: currentZoomLevel });
          rootSVGGroup.attr("transform", e.transform.toString());
          // Flush any pending frame-coalesced update so the end state is exact.
          if (currentZoomLevel !== lastAppliedK) applyZoomLevel(currentZoomLevel);
        }
        debouncedCollisionCheck();
      });
      debouncedUrlQueryUpdate(e);
    }

    (d3ZoomBehavior as unknown as ZoomBehavior<Element, unknown>)
      .scaleExtent([GRAPH_CONFIG.minZoom, GRAPH_CONFIG.maxZoom])
      .on("zoom", handleZoomUpdate)
      .on("start", handleZoomStart)
      .on("end", handleZoomEnd);

    lap("init: zoom behaviour + handlers setup");
    applyGraphRuntimeSettings(useGraphRuntimeSettingsStore.getState().settings);
    lap("init: applyGraphRuntimeSettings TOTAL (details: zoomUpdate/collisions)");
  });
  lap("init: remaining");
  // What the browser does with all the elements we just created.
  perfTrace.afterPaint("browser: style + layout + paint after init", () => {
    perfTrace.note(
      "SVG elements created",
      containerDiv.querySelectorAll("svg *").length,
    );
    perfTrace.note("graph nodes", graphData.nodes?.length ?? 0);
    perfTrace.note("graph edges", graphData.edges?.length ?? 0);
    perfTrace.autoReport();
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
  setPersistentEdgeClickHandler(undefined);
  // Remove this graph's svg from the DOM (via the snapshot ref, plus any orphan
  // svg left in the container after an interleaved multi-graph race).
  runtime.svgElems.svg?.remove();
  const container = document.getElementById(runtime.containerId);
  container?.querySelectorAll("svg").forEach((el) => el.remove());
  gestureCleanups.get(runtime.containerId)?.();
  gestureCleanups.delete(runtime.containerId);
  // The zoom behaviour lives on the container (gestureZoom): detach it so a stale
  // handler can't fire against a removed graph.
  if (container) select(container).on(".zoom", null);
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
