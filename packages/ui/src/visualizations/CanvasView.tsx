"use client";

import { useEffect, useRef, useState } from "react";
import { Box, ToggleButton, ToggleButtonGroup } from "@mui/material";
import { pointer, select, zoom, zoomIdentity, type ZoomTransform } from "d3";
import {
  GRAPH_CONFIG,
  collectConnectedNodeIds,
  collectVisibleCollectionIds,
  labelKindVisible,
  syncMultiSelectFromModifierEvent,
  useConnectionFilterStore,
  useLabelVisibilityStore,
  useRichDataStore,
  type AppBranchNode,
  type GraphData,
} from "@ontoverse/core";
import { usePendingConnectionsStore } from "../details/pendingConnections";
import {
  cloneLinks,
  hoverConnections,
  resolveEdges,
  visibleConnections,
  type CanvasEdge,
  type SourceEdge,
} from "./canvasConnections";
import { useOntoverseContext } from "../context/OntoverseContext";
import {
  ITEM_MIN_RADIUS_PX,
  createTextMeasurer,
  drawBackground,
  drawCircles,
  drawEdges,
  drawLabels,
  drawSelection,
  type View,
} from "./canvasDraw";
import {
  fitTransform,
  focusBox,
  hitTest,
  selectionMarks,
  type Mark,
} from "./canvasSelection";
import { createContourLayer } from "./contourLayer";
import { computeContours } from "./contours";
import { createFakeScene } from "./fakeCircles";
import { createScene, packTree, type Scene, type SceneNode } from "./graphScene";
import type { LabelMemory } from "./labelPlacement";
import type { VisualizationChildProps } from "./types";

export type CanvasViewProps = VisualizationChildProps;

/** "data" is the loaded graph; numbers are that many generated items. */
type Source = "data" | 25_000 | 50_000 | 100_000;
const SOURCES: { value: Source; label: string }[] = [
  { value: "data", label: "Data" },
  { value: 25_000, label: "25K" },
  { value: 50_000, label: "50K" },
  { value: 100_000, label: "100K" },
];
/** A longer pause than this between frames is a new gesture, not a slow frame. */
const IDLE_GAP_MS = 500;
/** Quiet time after the last zoom event before contours are sharpened. */
const SETTLE_MS = 200;
/** Length of the camera move to a selection, as in the SVG graph. */
const FOCUS_MS = 750;

const toggleSx = {
  px: 1.5,
  bgcolor: "rgba(0,0,0,.6)",
  color: "rgba(255,255,255,.6)",
  "&.Mui-selected, &.Mui-selected:hover": { color: "#fff", bgcolor: "rgba(255,255,255,.2)" },
};

/**
 * Experimental canvas renderer of the pack graph. Shows the loaded graph with
 * the same layout as the SVG view, or generated data to test larger sizes.
 */
export function CanvasView(_props: Readonly<CanvasViewProps>) {
  const { graphData, selection, onNodeIdSelect } = useOntoverseContext();
  const tree = graphData?.treeNode as SceneNode | undefined;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const statsRef = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState<Source>("data");
  const [showLabels, setShowLabels] = useState(true);
  const [showContours, setShowContours] = useState(() => GRAPH_CONFIG.showContourLines);
  // Read by the render loop, so toggling doesn't rebuild the scene or reset zoom.
  const togglesRef = useRef({ labels: showLabels, contours: showContours });
  const redrawRef = useRef<() => void>(() => {});
  // Read by the canvas event handlers, so selecting doesn't rebuild the scene.
  const selectionRef = useRef(selection);
  const onNodeIdSelectRef = useRef(onNodeIdSelect);
  onNodeIdSelectRef.current = onNodeIdSelect;
  const showSelectionRef = useRef<(moveCamera: boolean) => void>(() => {});
  const graphDataRef = useRef(graphData);
  graphDataRef.current = graphData;
  /** Kept so that reloaded data doesn't throw away the user's zoom. */
  const viewRef = useRef<{ source: Source; transform: ZoomTransform } | null>(null);

  useEffect(() => {
    togglesRef.current = { labels: showLabels, contours: showContours };
    redrawRef.current();
  }, [showLabels, showContours]);

  useEffect(() => {
    selectionRef.current = selection;
    showSelectionRef.current(true);
  }, [selection]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stats = statsRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !stats || !ctx) return;

    let scene: Scene | null = null;
    let marks: Mark[] = [];
    /** The scene with the connection filter applied: what is drawn and clickable. */
    let shownScene: Scene | null = null;
    let edges: CanvasEdge[] = [];
    let connections: CanvasEdge[] = [];
    let copies: CanvasEdge[] = [];
    let hovered: Scene["items"][number] | undefined;
    let hoverLines: CanvasEdge[] = [];
    let treeNodes: AppBranchNode[] | null = null;
    let contours: ReturnType<typeof createContourLayer> | null = null;
    let layoutMs = 0;
    let contourMs: number | null = null;
    let ratio = 1;
    let frame = 0;
    let lastFrameAt = 0;
    let settleTimer = 0;
    let contourTimer = 0;
    const view: View = { width: 0, height: 0, transform: zoomIdentity, zoomUnit: 1 };
    const labelMemory: LabelMemory = new Map();
    const measure = createTextMeasurer(ctx);

    const buildContours = () => {
      contourTimer = 0;
      if (!scene) return;
      const started = performance.now();
      const computed = computeContours(scene.contourPoints, {
        bandwidth: GRAPH_CONFIG.contouringBandwidth,
        thresholds: GRAPH_CONFIG.contouringThresholds,
        step: GRAPH_CONFIG.populateNeighborsStep,
        keyColors: GRAPH_CONFIG.CONTOURS_KEY_GRADIENT_COLORS,
      });
      contours = computed && createContourLayer(computed);
      contourMs = performance.now() - started;
      contours?.refine(view.transform, view.width, view.height, ratio);
      schedule();
    };

    const render = (now: number) => {
      frame = 0;
      if (!shownScene) return;
      const { labels: withLabels, contours: withContours } = togglesRef.current;
      // Computed on first use, after a frame has painted: it blocks the thread.
      if (withContours && !contours && contourMs === null && !contourTimer) {
        contourTimer = window.setTimeout(buildContours, 50);
      }
      const gap = now - lastFrameAt;
      lastFrameAt = now;
      const started = performance.now();
      const drawn = drawCircles(ctx, shownScene, view, ratio, withContours ? contours : null, () => {
        drawEdges(ctx, hoverLines, view);
        drawEdges(ctx, copies, view);
        drawEdges(ctx, connections, view, selectionRef.current.connection);
      });
      drawSelection(ctx, marks, view);
      const circlesDone = performance.now();
      const mode = useLabelVisibilityStore.getState().mode;
      const labels = withLabels
        ? drawLabels(ctx, shownScene, view, ratio, labelMemory, measure, {
            items: labelKindVisible(true, mode),
            groups: labelKindVisible(false, mode),
          })
        : 0;
      const done = performance.now();
      // Written straight to the DOM so the readout doesn't re-render React per frame.
      stats.textContent =
        `${drawn.toLocaleString()} of ${shownScene.items.length.toLocaleString()} items drawn, ` +
        `${labels.toLocaleString()} labels\n` +
        `zoom ${(view.transform.k / view.zoomUnit).toFixed(2)}x\n` +
        `circles ${(circlesDone - started).toFixed(1)} ms, labels ${(done - circlesDone).toFixed(1)} ms` +
        (gap < IDLE_GAP_MS ? `, frame ${gap.toFixed(0)} ms (${Math.round(1000 / gap)} fps)` : "") +
        `\nlayout ${layoutMs.toFixed(0)} ms` +
        (withContours
          ? contourMs === null
            ? ", computing contours..."
            : `, contours ${contourMs.toFixed(0)} ms`
          : "");
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(render);
    };
    redrawRef.current = schedule;

    const behavior = zoom<HTMLCanvasElement, unknown>().on("zoom", (event) => {
      view.transform = event.transform;
      viewRef.current = { source, transform: event.transform };
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        if (!togglesRef.current.contours) return;
        contours?.refine(view.transform, view.width, view.height, ratio);
        schedule();
      }, SETTLE_MS);
      schedule();
    });
    const surface = select(canvas).call(behavior);

    /** The packed tree as graph nodes, for the helpers that need them. */
    const nodesOfTree = () =>
      (treeNodes ??= packTree(tree!).descendants() as unknown as AppBranchNode[]);

    /** Recomputes what the filter leaves on screen, and the lines and outlines over it. */
    const update = () => {
      if (!scene) return;
      const data = graphDataRef.current;
      const selected = selectionRef.current;
      shownScene = scene;
      edges = [];
      connections = [];
      if (source === "data" && data) {
        const { showAll, connectionTypes, edgePredicate } = useConnectionFilterStore.getState();
        const all = [
          ...((data.edges ?? data.edgesToSend ?? []) as unknown as SourceEdge[]),
          ...usePendingConnectionsStore.getState().edges,
        ];
        const connected = collectConnectedNodeIds(
          { ...data, edges: all, edgesToSend: [] } as unknown as GraphData,
          connectionTypes,
          edgePredicate,
        );
        if (!showAll) {
          const groups = collectVisibleCollectionIds(nodesOfTree(), connected);
          shownScene = {
            ...scene,
            groups: scene.groups.filter((c) => groups.has(c.nodeId)),
            items: scene.items.filter((c) => connected.has(c.nodeId)),
          };
        }
        edges = resolveEdges(shownScene, all);
        connections = visibleConnections(edges, {
          showAll,
          connectedNodeIds: connected,
          connectionTypes,
          edgePredicate,
        });
      }
      marks = selectionMarks(shownScene, selected);
      copies = cloneLinks(shownScene, selected);
      hovered = undefined;
      hoverLines = [];
      schedule();
    };
    const unsubscribe = [
      useConnectionFilterStore.subscribe(update),
      usePendingConnectionsStore.subscribe(update),
      useLabelVisibilityStore.subscribe(schedule),
    ];

    showSelectionRef.current = (moveCamera) => {
      if (!scene) return;
      update();
      const box = moveCamera ? focusBox(scene, selectionRef.current) : null;
      if (box) {
        const { x, y, k } = fitTransform(box, view.width, view.height);
        surface
          .transition()
          .duration(FOCUS_MS)
          .call(behavior.transform, zoomIdentity.translate(x, y).scale(k));
      }
    };

    const circleAt = (event: MouseEvent) => {
      if (!shownScene) return undefined;
      const [x, y] = view.transform.invert(pointer(event, canvas));
      const hit = hitTest(shownScene, x, y, view.transform.k, {
        minItemRadiusPx: ITEM_MIN_RADIUS_PX,
        groups: GRAPH_CONFIG.showTopicCircles,
      });
      return hit && hit.nodeId >= 0 ? hit : undefined;
    };
    // d3-zoom swallows the click that ends a drag, so panning selects nothing.
    surface.on("click.select", (event: MouseEvent) => {
      const hit = circleAt(event);
      if (!hit) return;
      syncMultiSelectFromModifierEvent(event);
      onNodeIdSelectRef.current(hit.nodeId);
    });
    const hover = (circle: typeof hovered) => {
      if (circle === hovered) return;
      hovered = circle;
      const lines = circle ? hoverConnections(edges, circle) : [];
      if (!lines.length && !hoverLines.length) return;
      hoverLines = lines;
      schedule();
    };
    surface.on("mousemove.cursor", (event: MouseEvent) => {
      const hit = circleAt(event);
      canvas.style.cursor = hit ? "pointer" : "grab";
      hover(hit?.level === 0 ? hit : undefined);
    });
    surface.on("mouseleave.cursor", () => hover(undefined));

    const resize = () => {
      const { width, height } = canvas.getBoundingClientRect();
      ratio = window.devicePixelRatio || 1;
      view.width = width;
      view.height = height;
      // Assigning width/height also clears the canvas and resets the context.
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      if (scene) {
        contours?.refine(view.transform, width, height, ratio);
        schedule();
      } else {
        drawBackground(ctx, view, ratio);
      }
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const itemCount = source === "data" ? null : source;
    if (source === "data" && !tree) {
      stats.textContent = "Waiting for graph data...";
    } else {
      stats.textContent = "Building layout...";
    }
    // Deferred so that message paints before the layout blocks the thread.
    const build = window.setTimeout(() => {
      if (itemCount === null && !tree) return;
      const started = performance.now();
      scene = itemCount === null ? createScene(tree!) : createFakeScene(itemCount);
      layoutMs = performance.now() - started;
      // The sidebar looks selected nodes up in this store. The SVG graph fills it,
      // but it may not have been shown for this data.
      if (itemCount === null && useRichDataStore.getState().nodes[0]?.data !== (tree as unknown)) {
        useRichDataStore.getState().setRichData(nodesOfTree());
      }

      const { x, y, width, height } = scene.bounds;
      const fit = Math.min(view.width / width, view.height / height) * 0.95;
      // Real data uses the SVG graph's absolute zoom ranges; generated data is
      // measured relative to the fitted view, as it has no configured scale.
      view.zoomUnit = itemCount === null ? 1 : fit;
      behavior.scaleExtent([
        Math.min(fit, GRAPH_CONFIG.minZoom * view.zoomUnit),
        GRAPH_CONFIG.maxZoom * view.zoomUnit,
      ]);
      const saved = viewRef.current?.source === source ? viewRef.current.transform : null;
      surface.call(
        behavior.transform,
        saved ??
          zoomIdentity
            .translate((view.width - width * fit) / 2 - x * fit, (view.height - height * fit) / 2 - y * fit)
            .scale(fit),
      );
      showSelectionRef.current(!saved);
    }, 50);

    return () => {
      window.clearTimeout(build);
      window.clearTimeout(settleTimer);
      window.clearTimeout(contourTimer);
      cancelAnimationFrame(frame);
      observer.disconnect();
      showSelectionRef.current = () => {};
      unsubscribe.forEach((stop) => stop());
      surface.interrupt().on(".zoom", null).on(".select", null).on(".cursor", null);
    };
  }, [source, tree]);

  return (
    <Box sx={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
      <canvas
        ref={canvasRef}
        style={{ display: "block", width: "100%", height: "100%", cursor: "grab", touchAction: "none" }}
      />
      <Box sx={{ position: "absolute", top: 12, left: 12, color: "#fff" }}>
        <ToggleButtonGroup
          exclusive
          size="small"
          value={source}
          onChange={(_, value: Source | null) => {
            if (value) setSource(value);
          }}
          aria-label="Data shown"
        >
          {SOURCES.map(({ value, label }) => (
            <ToggleButton key={label} value={value} sx={toggleSx}>
              {label}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <ToggleButton
          value="labels"
          size="small"
          selected={showLabels}
          onChange={() => setShowLabels((on) => !on)}
          sx={{ ...toggleSx, ml: 1 }}
        >
          Labels
        </ToggleButton>
        <ToggleButton
          value="contours"
          size="small"
          selected={showContours}
          onChange={() => setShowContours((on) => !on)}
          sx={{ ...toggleSx, ml: 1 }}
        >
          Contours
        </ToggleButton>
        <Box
          ref={statsRef}
          sx={{
            mt: 1,
            p: 1,
            width: "fit-content",
            borderRadius: 1,
            bgcolor: "rgba(0,0,0,.6)",
            font: "12px monospace",
            whiteSpace: "pre",
            pointerEvents: "none",
          }}
        />
      </Box>
    </Box>
  );
}
