import { buildGraphDataQuery, buildOptimisedGraphDataQuery } from "../cypher";
import type { ItemsRouteDeps } from "../deps";
import { errorMessage, json, resolveDriver, runReadQuery } from "../neo4j";

/**
 * Build a generic items (graph-data) route. Returns `{ GET }`.
 *
 * Set the `GRAPH_QUERY=optimised` environment variable to use the faster query
 * for large graphs. Uncached responses report the query and its duration in the
 * `Server-Timing` header.
 *
 * GET runs the schema-safe graph-data query in a read transaction, hands the
 * raw records to `deps.transform` (which adapts them to the app's payload), and
 * optionally reads/writes a cache. `?useCache=false` bypasses a cached read.
 */
export function createItemsRoute(deps: ItemsRouteDeps) {
  return {
    async GET(request: Request): Promise<Response> {
      try {
        if (deps.authorize && !(await deps.authorize(request, "read-items"))) {
          return json({ error: "Unauthorized" }, 403);
        }

        const url = new URL(request.url);
        const useCache = url.searchParams.get("useCache") !== "false";
        if (useCache && deps.cache?.get) {
          const cached = await deps.cache.get();
          if (cached) return json(cached);
        }

        const optimised = process.env.GRAPH_QUERY === "optimised";
        const build = optimised ? buildOptimisedGraphDataQuery : buildGraphDataQuery;
        const query = deps.query ?? build(deps.schema);
        const name = deps.query ? "custom" : optimised ? "optimised" : "original";
        const driver = await resolveDriver(deps.driverFactory);
        const started = performance.now();
        const records = await runReadQuery(driver, query, {});
        const queryMs = performance.now() - started;
        const payload = await deps.transform(records);

        await deps.cache?.set?.(payload);
        const response = json(payload);
        response.headers.set("Server-Timing", `query;desc="${name}";dur=${queryMs.toFixed(0)}`);
        return response;
      } catch (error) {
        deps.logger?.error?.("GET items failed", error);
        return json({ error: errorMessage(error) }, 500);
      }
    },
  };
}
