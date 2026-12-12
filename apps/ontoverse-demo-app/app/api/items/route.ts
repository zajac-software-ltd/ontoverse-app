import { NextRequest, NextResponse } from "next/server";
import { readCypher } from "@/lib/neo4j/neo4j-driver";
import { CYPHER_GRAPH_DATA, CYPHER_GRAPH_DATA_LEGACY } from "@/lib/items/model/cypherQuery";
import dataAdapter, { GraphData } from "@/lib/items/model/dataAdapter";
import { createHierarchyData, TreeNode } from "@/lib/items/model/HierarchyPositioning";
import { Stats } from "@/lib/items/model/Stats";
import { createTimer } from "@/lib/items/model/ServerTimer";
import { NodeKind } from "@ontoverse/core/model";
import { CollectionProps, ItemProps } from "@/lib/items/model/domain-types";

export const dynamic = "force-dynamic";

type ItemsPayload = {
  body: string;
  nodes: number;
  edges: number;
  /** `Server-Timing` header value describing how this payload was produced. */
  serverTiming: string;
};

/** The serialised response is cached (not the object), so cache hits skip JSON.stringify too. */
let itemsCache: ItemsPayload | null = null;
/**
 * The computation currently running, shared by every request that arrives while it
 * is in flight. Without it, concurrent requests on a cold cache (React StrictMode
 * double-fetch in dev, or several users right after a restart) each ran the whole
 * query + tree build.
 */
let inflight: Promise<ItemsPayload> | null = null;

const JSON_HEADERS = { "Content-Type": "application/json" };

async function buildItemsPayload(): Promise<ItemsPayload> {
  Stats.init(Stats.GET_ITEMS);
  console.log("Cached data not found! \nCalculates GraphData ... >>>");
  const timer = createTimer();

  // GRAPH_QUERY=legacy switches back to the original O(N^2) query.
  const useLegacyQuery = process.env.GRAPH_QUERY === "legacy";
  timer.note("query", useLegacyQuery ? "legacy" : "optimised");
  const rawResult = await timer.time("1 neo4j query + fetch records", () =>
    readCypher(useLegacyQuery ? CYPHER_GRAPH_DATA_LEGACY : CYPHER_GRAPH_DATA, {}),
  );
  timer.note("neo4j records", rawResult.records.length);

  const graphDataResult: GraphData<ItemProps, CollectionProps> = timer.timeSync(
    "2 dataAdapter (records -> nodes/edges)",
    () => dataAdapter(rawResult.records),
  );
  const treeData: TreeNode | undefined = timer.timeSync("3 createHierarchyData (tree)", () =>
    createHierarchyData(rawResult.records, graphDataResult, timer),
  );
  graphDataResult.treeNode = treeData;

  // Compact wire shape: each node/edge once. The client rebuilds
  // itemNodes/cloneNodes/collectionNodes/edgesToSend with expandGraphPayload().
  // Collections also carry `children` (item stubs) in `nodes`, but the same
  // children are already in `treeNode`, so they are dropped from `nodes`.
  const compact = {
    treeNode: graphDataResult.treeNode,
    nodes: graphDataResult.nodes.map((n) =>
      n.typeNumber === NodeKind.Collection ? { ...n, children: undefined } : n,
    ),
    edges: graphDataResult.edges,
  };
  const body = timer.timeSync("4 JSON.stringify (compact)", () =>
    JSON.stringify({ graphDataResult: compact }),
  );
  timer.note("payload MB", (Buffer.byteLength(body) / 1048576).toFixed(2));
  timer.note("nodes", graphDataResult.nodes.length);
  timer.note("edges", graphDataResult.edges.length);

  Stats.track(Stats.GET_ITEMS, "Calculation has been completed and cached");
  Stats.raport(Stats.GET_ITEMS);
  timer.log("GET /api/items (uncached)");

  return {
    body,
    nodes: graphDataResult.nodes.length,
    edges: graphDataResult.edges.length,
    serverTiming: timer.header(),
  };
}

export async function GET(request: NextRequest) {
  try {
    const useCache = request.nextUrl.searchParams.get("useCache") !== "false";

    if (useCache && itemsCache) {
      return new NextResponse(itemsCache.body, {
        headers: {
          ...JSON_HEADERS,
          "Server-Timing": `cache;desc="hit", nodes;desc="${itemsCache.nodes}", edges;desc="${itemsCache.edges}"`,
        },
      });
    }

    // Join a computation already in progress, or start one.
    const joined = inflight !== null;
    if (!inflight) {
      inflight = buildItemsPayload()
        .then((payload) => {
          itemsCache = payload;
          return payload;
        })
        .finally(() => {
          inflight = null;
        });
    }
    const payload = await inflight;

    return new NextResponse(payload.body, {
      headers: {
        ...JSON_HEADERS,
        "Server-Timing": joined
          ? `coalesced;desc="joined in-flight build", ${payload.serverTiming}`
          : payload.serverTiming,
      },
    });
  } catch (error: unknown) {
    console.error("Error in /api/items:", error);
    const err = error as { message?: string; stack?: string };
    const errorMessage = err?.message || "Internal server error";
    const errorDetails =
      process.env.NODE_ENV === "development"
        ? { message: errorMessage, stack: err?.stack }
        : { message: errorMessage };

    return NextResponse.json(
      {
        error: "Internal server error",
        details: errorDetails,
      },
      { status: 500 },
    );
  }
}
